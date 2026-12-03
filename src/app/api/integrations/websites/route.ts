import { and, eq, inArray, not, or } from 'drizzle-orm';
import { after } from 'next/server';
import { db } from '@/db';
import { websiteSections, websiteSources } from '@/db/schema';
import { getAuthContext } from '@/features/accounts/session';
import { canEmbedWebsite, embedWebsiteSections, websiteEmbeddingFailure, websiteEmbeddingProvider } from '@/features/integrations/websites/embeddings';
import { crawlWebsite } from '@/features/integrations/websites/crawl';
import { publicWebsiteUrl } from '@/features/integrations/websites/destination';
import { expiredWebsiteSync, listWebsiteSources } from '@/features/integrations/websites/store';

export const maxDuration = 300;

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return Response.json({ error: 'Sign in to view data sources.' }, { status: 401 });
  try {
    await db.update(websiteSources).set({ status: 'failed', error: 'The sync was interrupted. Start it again.' })
      .where(and(eq(websiteSources.orgId, auth.org.id), inArray(websiteSources.status, ['queued', 'syncing']), expiredWebsiteSync));
    return Response.json({ sources: await listWebsiteSources(auth.org.id) });
  } catch {
    return Response.json({ error: 'Unable to load websites. Check that the website sources migration has been applied.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const auth = await getAuthContext();
  if (!auth?.canManageIntegrations) return Response.json({ error: 'Workspace admin access is required.' }, { status: 403 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    return Response.json({ error: 'Send a JSON request.' }, { status: 415 });
  }
  const body = await request.json().catch(() => null);
  const id = body?.id;
  const orgId = auth.org.id;
  try {
    let source;
    if (id !== undefined) {
      if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) {
        return Response.json({ error: 'Invalid website source.' }, { status: 400 });
      }
      const owned = and(eq(websiteSources.id, id), eq(websiteSources.orgId, orgId));
      if (body.action === 'delete') {
        await db.delete(websiteSources).where(owned);
        return Response.json({ success: true });
      }
      if (body.action === 'pause') {
        const [paused] = await db.update(websiteSources).set({ status: 'paused', updatedAt: new Date() })
          .where(and(owned, inArray(websiteSources.status, ['queued', 'syncing']))).returning();
        if (!paused) return Response.json({ error: 'This source is no longer syncing.' }, { status: 409 });
        return Response.json({ source: paused });
      }
      [source] = await db.update(websiteSources).set({
        status: 'queued', pages: 0, error: null, updatedAt: new Date(),
      }).where(and(owned, or(not(inArray(websiteSources.status, ['queued', 'syncing'])), expiredWebsiteSync))).returning();
      if (!source) return Response.json({ error: 'The source is unavailable or already syncing.' }, { status: 409 });
    } else {
      const url = publicWebsiteUrl(body?.url);
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!url || url.search || !name || name.length > 100) {
        return Response.json({ error: 'Enter a name and a public HTTPS website or sitemap URL without a query string.' }, { status: 400 });
      }
      url.hash = '';
      [source] = await db.insert(websiteSources).values({ orgId, name, url: url.href, updatedAt: new Date() }).returning();
    }
    after(() => syncWebsite(source));
    return Response.json({ source }, { status: 202 });
  } catch {
    return Response.json({ error: 'Unable to save the website. Check that the website sources migration has been applied.' }, { status: 503 });
  }
}

async function syncWebsite(source: typeof websiteSources.$inferSelect) {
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
    const { pages, sections, failures, limited } = await crawlWebsite(new URL(source.url), signal, async (pages) => {
      await db.update(websiteSources).set({ pages }).where(syncing);
    });
    if (limited) throw new Error('The website exceeded the crawl size limit. Try a smaller sitemap.');
    if (!sections.length) throw new Error('No readable HTML content was found. Try a docs page or sitemap with server-rendered content.');
    const warnings = failures ? [`${failures} linked pages could not be read.`] : [];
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
