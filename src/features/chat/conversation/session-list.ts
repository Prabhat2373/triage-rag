import { and, desc, eq, exists, sql } from 'drizzle-orm';
import { db } from '@/db';
import { chatMessages, chatSessions } from '@/db/schema';
import type { AuthContext } from '@/features/accounts/session';
import { sanitizeText } from '@/features/privacy/redact';

export async function listChatSessions(auth: AuthContext, before?: { id: number; updatedAt: string }) {
  const rows = await db.select({
    id: chatSessions.id,
    title: chatSessions.title,
    model: chatSessions.model,
    updatedAt: sql<string>`to_char(${chatSessions.updatedAt}, 'YYYY-MM-DD"T"HH24:MI:SS.US')`,
  }).from(chatSessions)
    .where(and(
      eq(chatSessions.orgId, auth.org.id),
      eq(chatSessions.userId, auth.user.id),
      exists(db.select({ id: chatMessages.id }).from(chatMessages).where(eq(chatMessages.sessionId, chatSessions.id))),
      before ? sql`(${chatSessions.updatedAt}, ${chatSessions.id}) < (${before.updatedAt}::timestamp, ${before.id}::integer)` : undefined,
    ))
    .orderBy(desc(chatSessions.updatedAt), desc(chatSessions.id)).limit(31);

  const page = rows.slice(0, 30);
  const last = page.at(-1);
  return {
    sessions: page.map(({ id, title, model }) => ({ id, title: sanitizeText(title).sanitized, model })),
    nextCursor: rows.length > 30 && last ? { id: last.id, updatedAt: last.updatedAt } : null,
  };
}
