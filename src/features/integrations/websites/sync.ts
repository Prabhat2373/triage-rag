import { sanitizeText } from '@/features/privacy/redact';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { websiteSections, websiteSources } from '@/db/schema';
import { crawlWebsite } from './crawl';
import { canEmbedWebsite, embedWebsiteSections, websiteEmbeddingFailure, websiteEmbeddingProvider } from './embeddings';

export async function syncWebsite(source: typeof websiteSources.$inferSelect) {
  const owned = and(eq(websiteSources.id, source.id), eq(websiteSources.orgId, source.orgId));
  const [started] = await db.update(websiteSources).set({ status: 'syncing', updatedAt: new Date() })
    .where(and(owned, eq(websiteSources.status, 'queued'), eq(websiteSources.updatedAt, source.updatedAt))).returning();
  if (!started) return;
  const syncing = and(owned, eq(websiteSources.status, 'syncing'), eq(websiteSources.updatedAt, started.updatedAt));
  const cancellation = new AbortController();
  let checking = false;
  const monitor = setInterval(async () => {
    if (checking || cancellation.signal.aborted) return;
    checking = true;
    try {
      const [active] = await db.select({ id: websiteSources.id }).from(websiteSources).where(syncing).limit(1);
      if (!active) cancellation.abort();
    } catch {
      // Retry the check on the next tick. The publish transaction also checks ownership.
    } finally {
      checking = false;
    }
  }, 2000);
  try {
    const signal = AbortSignal.any([cancellation.signal, AbortSignal.timeout(275_000)]);
    const { pages, sections: crawledSections, failures, failedPaths, limited } = await crawlWebsite(new URL(source.url), signal, async (pages) => {
      await db.update(websiteSources).set({ pages }).where(syncing);
    }, undefined, started.excludedPaths, started.includedPaths);
    const sections = crawledSections.map(({ title, heading, body, ...section }) => ({
      ...section, title: sanitizeText(title).sanitized, heading: sanitizeText(heading).sanitized,
      body: sanitizeText(body).sanitized,
    }));
    if (limited) throw new Error('The website exceeded the crawl size limit. Try a smaller sitemap.');
    const unreadable = failures ? `Could not read ${failures} page${failures === 1 ? '' : 's'}: ${failedPaths.join(', ')}${failures > failedPaths.length ? ', …' : ''}.` : '';
    if (!sections.length && unreadable) throw new Error(unreadable);
    if (!sections.length) throw new Error('No readable HTML content was found. Try a docs page or sitemap with server-rendered content.');
    const warnings = unreadable ? [unreadable] : [];
    let embeddings: number[][] = [];
    const provider = websiteEmbeddingProvider();
    if (canEmbedWebsite(provider)) {
      try {
        embeddings = await embedWebsiteSections(sections, signal, provider);
      } catch (error) {
        if (cancellation.signal.aborted) return;
        const reason = websiteEmbeddingFailure(error, signal, provider);
        console.warn('Website semantic indexing failed', { sourceId: source.id, reason });
        warnings.push(`${reason} Keyword search is available.`);
      }
    }
    await db.transaction(async (tx) => {
      const [active] = await tx.update(websiteSources).set({
        pages, sections: sections.length, status: 'ready', updatedAt: new Date(),
        error: warnings.join(' ') || null,
      }).where(syncing).returning({ id: websiteSources.id });
      if (!active) return;
      await tx.delete(websiteSections).where(eq(websiteSections.sourceId, source.id));
      for (let offset = 0; offset < sections.length; offset += 200) {
        await tx.insert(websiteSections).values(sections.slice(offset, offset + 200)
          .map((section, index) => ({ ...section, sourceId: source.id, embedding: embeddings[offset + index], embeddingProvider: embeddings[offset + index] ? provider : null })));
      }
    });
  } catch (error) {
    if (cancellation.signal.aborted) return;
    const message = error instanceof Error && error.name === 'TimeoutError'
      ? 'The sync ran out of time. Try again or use a more specific URL.'
      : error instanceof Error && /^(No readable|The website|A website page)/.test(error.message)
        ? error.message : 'The website could not be crawled. Check the URL and try again.';
    await db.update(websiteSources).set({ status: 'failed', error: message, updatedAt: new Date() }).where(syncing);
  } finally {
    clearInterval(monitor);
  }
}
