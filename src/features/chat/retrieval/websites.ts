import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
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

export async function retrieveDocumentation(query: string, website: { id: number; orgId: number }, signal: AbortSignal) {
  const startedAt = Date.now();
  const scope = and(eq(websiteSources.orgId, website.orgId), eq(websiteSources.id, website.id));
  const [source] = await db.select({ sections: websiteSources.sections }).from(websiteSources).where(scope).limit(1);
  if (!source?.sections) {
    return { indexEmpty: true, sources: [], embeddingLatencyMs: 0, searchLatencyMs: Date.now() - startedAt };
  }

  const sourceScope = eq(websiteSections.sourceId, website.id);
  const document = documentationSearchVector(websiteSections);
  const search = sql`(SELECT to_tsquery('simple', string_agg(quote_literal(term), ' | '))
    FROM unnest(tsvector_to_array(to_tsvector('english', ${query}))) AS words(term))`;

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

  const [keywordRows, semanticRows] = await Promise.all([
    db.select(fields).from(websiteSections).where(and(sourceScope, sql`${document} @@ ${search}`))
      .orderBy(desc(sql`ts_rank_cd(${document}, ${search}, 32)`), websiteSections.id).limit(8),
    semanticSearch(),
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

  return {
    indexEmpty: false,
    sources: ranked.slice(0, 4).map(({ row, matchKind, similarity }, index) => redactSource({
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
