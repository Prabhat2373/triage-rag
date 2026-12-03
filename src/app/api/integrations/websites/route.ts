import { syncWebsite } from '@/features/integrations/websites/sync';
import { readBoundedJson } from '@/lib/http/read-json';
import { and, eq, inArray, not, or } from 'drizzle-orm';
import { after } from 'next/server';
import { db } from '@/db';
import { websiteSources } from '@/db/schema';
import { getAuthContext } from '@/features/accounts/session';
import { publicWebsiteUrl } from '@/features/integrations/websites/destination';
import { expiredWebsiteSync, listWebsiteSources } from '@/features/integrations/websites/store';

export const maxDuration = 300;

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return Response.json({ error: 'Sign in to view data sources.' }, { status: 401 });
  try {
    if (process.env.WEBSITE_SYNC_WORKER !== 'true') {
      await db.update(websiteSources).set({ status: 'failed', error: 'The sync was interrupted. Start it again.' })
        .where(and(eq(websiteSources.orgId, auth.org.id), inArray(websiteSources.status, ['queued', 'syncing']), expiredWebsiteSync));
    }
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
  const body = await readBoundedJson(request).catch(() =>
    Response.json({ error: 'Request body is too large.' }, { status: 413 }));
  if (body instanceof Response) return body;
  const id = body?.id;
  const orgId = auth.org.id;
  try {
    let source;
    if (id !== undefined) {
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) {
        return Response.json({ error: 'Invalid website source.' }, { status: 400 });
      }
      const owned = and(eq(websiteSources.id, id), eq(websiteSources.orgId, orgId));
      if (body?.action === 'delete') {
        await db.delete(websiteSources).where(owned);
        return Response.json({ success: true });
      }
      if (body?.action === 'pause') {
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
    if (process.env.WEBSITE_SYNC_WORKER !== 'true') after(() => syncWebsite(source));
    return Response.json({ source }, { status: 202 });
  } catch {
    return Response.json({ error: 'Unable to save the website. Check that the website sources migration has been applied.' }, { status: 503 });
  }
}
