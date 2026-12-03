import { setTimeout as delay } from 'node:timers/promises';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { websiteSources } from '@/db/schema';
import { expiredWebsiteSync } from '@/features/integrations/websites/store';
import { syncWebsite } from '@/features/integrations/websites/sync';

async function run() {
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => { stopping = true; });
  }

  while (!stopping) {
    try {
      await db.update(websiteSources).set({ status: 'queued', updatedAt: new Date() })
        .where(and(eq(websiteSources.status, 'syncing'), expiredWebsiteSync));
      const [source] = await db.select().from(websiteSources)
        .where(eq(websiteSources.status, 'queued'))
        .orderBy(asc(websiteSources.updatedAt), asc(websiteSources.id)).limit(1);
      if (source) await syncWebsite(source);
      else await delay(2_000);
    } catch (error) {
      console.error('Website sync worker iteration failed', error instanceof Error ? error.name : 'Unknown');
      await delay(5_000);
    }
  }
  await db.$client.end();
}

void run();
