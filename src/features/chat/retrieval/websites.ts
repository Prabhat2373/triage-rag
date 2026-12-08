import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/db';
import { documentationSearchVector, websiteSections, websiteSources } from '@/db/schema';
import { canEmbedWebsite, embedWebsiteQuery, websiteEmbeddingProvider } from '@/features/integrations/websites/embeddings';
import { redactSource } from './evidence';

const fields = {
  id: websiteSections.id,
  url: websiteSections.url,
  title: websiteSections.title,
  heading: websiteSections.heading,
  body: websiteSections.body,
};

export async function retrieveDocumentation(query: string, website: { id: number; orgId: number }, signal: AbortSignal, options?: {
  detailed: boolean;
  topic?: string;
  previousUrls: string[];
}) {
  const startedAt = Date.now();
  const scope = and(eq(websiteSources.orgId, website.orgId), eq(websiteSources.id, website.id));
  const [source] = await db.select({ sections: websiteSources.sections }).from(websiteSources).where(scope).limit(1);
  if (!source?.sections) {
    return { indexEmpty: true, sources: [], embeddingLatencyMs: 0, searchLatencyMs: Date.now() - startedAt };
  }

  const sourceScope = eq(websiteSections.sourceId, website.id);
  const document = documentationSearchVector(websiteSections);
  // Keep the indexed lookup for exact identifiers. Split separators in a second
  // vector so natural questions also match the individual words inside flags.
  const exactSearch = sql`(SELECT to_tsquery('simple', string_agg(quote_literal(term), ' | '))
    FROM unnest(tsvector_to_array(to_tsvector('english', ${query}))) AS words(term))`;
  const normalizedText = (value: unknown) => sql`regexp_replace(${value}, '[_-]+', ' ', 'g')`;
  const normalizedDocument = sql`to_tsvector('english',
    ${normalizedText(sql`concat_ws(' ', ${websiteSections.title}, ${websiteSections.heading}, ${websiteSections.body})`)})`;
  const searchTerms = (text: string) => sql`(SELECT array_agg(term) FROM
    unnest(tsvector_to_array(to_tsvector('english', ${normalizedText(text)}))) AS words(term)
    WHERE term NOT IN ('configur', 'enabl', 'disabl', 'set', 'flag', 'featur', 'follow', 'question', 'step', 'guid', 'complet', 'end', 'walkthrough'))`;
  const countMatchedTerms = (text: string) => sql`(SELECT count(*) FROM unnest(${searchTerms(text)}) AS words(term)
    WHERE term = ANY(tsvector_to_array(${normalizedDocument})))`;
  const matchedTerms = countMatchedTerms(query);
  const topicRank = options?.topic ? [desc(countMatchedTerms(options.topic))] : [];
  const exactRank = sql`ts_rank_cd(${document}, ${exactSearch}, 32)`;
  const identifierSearch = sql`(SELECT to_tsquery('simple', string_agg(quote_literal(match[1]), ' | '))
    FROM regexp_matches(lower(${query}), '([a-z0-9]+(?:_[a-z0-9]+)+)', 'g') AS match)`;

  let embeddingLatencyMs = 0;
  async function semanticSearch() {
    try {
      const provider = websiteEmbeddingProvider();
      if (!canEmbedWebsite(provider)) return [];
      const vectorScope = and(sourceScope, isNotNull(websiteSections.embedding), eq(websiteSections.embeddingProvider, provider));
      const [indexed] = await db.select({ id: websiteSections.id }).from(websiteSections).where(vectorScope).limit(1);
      if (!indexed) return [];

      const embeddingStartedAt = Date.now();
      const embedding = await embedWebsiteQuery(query, signal, provider);
      embeddingLatencyMs = Date.now() - embeddingStartedAt;
      const distance = sql<number>`${websiteSections.embedding} <=> ${JSON.stringify(embedding)}::vector`;
      return await db.select({ ...fields, similarity: sql<number>`1 - (${distance})` }).from(websiteSections)
        .where(vectorScope).orderBy(distance, websiteSections.id).limit(8);
    } catch (error) {
      signal.throwIfAborted();
      console.warn('Website semantic search unavailable; using keyword search', { errorType: error instanceof Error ? error.name : 'Unknown' });
      return [];
    }
  }

  const [keywordRows, semanticRows, previousRows] = await Promise.all([
    db.select(fields).from(websiteSections)
      .where(and(sourceScope, sql`(${document} @@ ${exactSearch} OR ${matchedTerms} >= 2)`))
      .orderBy(
        desc(sql`coalesce(${document} @@ ${identifierSearch}, false)`),
        ...topicRank,
        desc(matchedTerms),
        desc(exactRank),
        websiteSections.id,
      ).limit(8),
    semanticSearch(),
    options?.previousUrls.length
      ? db.selectDistinctOn([websiteSections.url], fields).from(websiteSections)
        .where(and(sourceScope, inArray(websiteSections.url, options.previousUrls)))
        .orderBy(websiteSections.url, websiteSections.id)
      : [],
  ]);
  signal.throwIfAborted();

  // Reward agreement between the rankings while reserving space for semantic-only matches.
  const scores = new Map(keywordRows.map((row, index) => [
    row.id, { row, score: 1 / (8 + index), matchKind: 'keyword' as const, similarity: 0 },
  ]));
  const ranked = [
    ...semanticRows.map((row, index) => {
      const keywordScore = scores.get(row.id)?.score ?? 0;
      scores.delete(row.id);
      return { row, score: 1.25 / (8 + index) + keywordScore, matchKind: undefined, similarity: row.similarity };
    }),
    ...scores.values(),
  ].sort((left, right) => right.score - left.score);

  // Keep a small amount of current evidence from the preceding reply and
  // leave the rest of the budget for newly retrieved sections.
  const retained = previousRows.slice(0, 2).map((row) => ({
    row, matchKind: 'keyword' as const, similarity: 0,
  }));
  const retainedIds = new Set(retained.map(({ row }) => row.id));
  const selected = [...retained, ...ranked.filter(({ row }) => !retainedIds.has(row.id))]
    .slice(0, options?.detailed ? 8 : 4);

  return {
    indexEmpty: false,
    sources: selected.map(({ row, matchKind, similarity }, index) => redactSource({
      ticketCode: `DOC-${index + 1}`,
      documentationUrl: row.url,
      websiteSourceId: website.id,
      title: row.title,
      category: row.heading,
      symptom: row.body,
      resolution: '',
      matchKind,
      similarity,
    })),
    embeddingLatencyMs,
    searchLatencyMs: Date.now() - startedAt - embeddingLatencyMs,
  };
}
