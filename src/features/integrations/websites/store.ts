import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { db } from '@/db';
import { websiteSources } from '@/db/schema';

export function listWebsiteSources(orgId: number) {
  return db.select().from(websiteSources).where(eq(websiteSources.orgId, orgId)).orderBy(asc(websiteSources.id));
}

export async function readyWebsiteOptions(orgId: number) {
  try {
    return await db.select({ id: websiteSources.id, name: websiteSources.name }).from(websiteSources)
      .where(and(eq(websiteSources.orgId, orgId), gt(websiteSources.sections, 0)))
      .orderBy(asc(websiteSources.name), asc(websiteSources.id));
  } catch (error) {
    // Existing installations can continue to use chat before the website migration runs.
    if ((error as { cause?: { code?: string } }).cause?.code === '42P01') return [];
    throw error;
  }
}

export const expiredWebsiteSync = sql`${websiteSources.updatedAt} < now() - interval '5 minutes'`;
