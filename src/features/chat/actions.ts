'use server';

import { and, eq } from 'drizzle-orm';

import { revalidatePath } from 'next/cache';
import { redirect, RedirectType } from 'next/navigation';
import { db } from '@/db';
import { readDatabaseFailure } from '@/db/error';
import { evaluations, chatSessions } from '@/db/schema';
import { getAuthContext } from '@/features/accounts/session';
import { sanitizeText } from '@/features/privacy/redact';
import { listChatSessions } from './conversation/session-list';
import { ownedSession, readChatHistory } from './conversation/history';
import { isChatModel } from './models/catalog';

/**
 * Record evaluation feedback (👍 / 👎)
 */
export async function submitEvaluation(data: {
  evaluationId?: number;
  query: string;
  modelUsed: string;
  similarityScore: string;
  rating: 'helpful' | 'unhelpful';
  feedback?: string;
  latencyMs?: number;
}) {
  const auth = await getAuthContext();
  if (!auth) return { success: false, error: 'Unauthorized' };

  if (!data || typeof data.query !== 'string' || data.query.length > 32000
    || !isChatModel(data.modelUsed) || typeof data.similarityScore !== 'string' || data.similarityScore.length > 20
    || (data.rating !== 'helpful' && data.rating !== 'unhelpful')
    || (data.feedback !== undefined && (typeof data.feedback !== 'string' || data.feedback.length > 8000))) {
    return { success: false, error: 'Invalid feedback.' };
  }

  if (data.evaluationId !== undefined
    && (!Number.isInteger(data.evaluationId) || data.evaluationId < 1 || data.evaluationId > 2_147_483_647)) {
    return { success: false, error: 'Invalid feedback ID.' };
  }

  const latencyMs = data.latencyMs ?? 0;

  try {
    const values = {
      orgId: auth.org.id,
      userId: auth.user.id,
      query: sanitizeText(data.query).sanitized,
      modelUsed: sanitizeText(data.modelUsed).sanitized,
      similarityScore: sanitizeText(data.similarityScore).sanitized,
      rating: data.rating,
      feedback: sanitizeText(data.feedback || '').sanitized,
      latencyMs: Number.isInteger(latencyMs) && latencyMs >= 0 && latencyMs <= 2_147_483_647 ? latencyMs : 0,
    };
    const [evaluation] = data.evaluationId === undefined
      ? await db.insert(evaluations).values(values).returning({ id: evaluations.id })
      : await db.update(evaluations).set({ rating: data.rating })
          .where(and(eq(evaluations.id, data.evaluationId), eq(evaluations.orgId, auth.org.id), eq(evaluations.userId, auth.user.id)))
          .returning({ id: evaluations.id });
    if (!evaluation) return { success: false, error: 'Feedback not found.' };

    revalidatePath('/observability');
    return { success: true, evaluationId: evaluation.id };
  } catch (err: unknown) {
    console.error('Unable to record feedback', err instanceof Error ? err.name : 'Unknown error');
    return { success: false, error: 'Failed to record feedback.' };
  }
}

export async function getOlderChatSessionsAction(before: { id: number; updatedAt: string }) {
  const auth = await getAuthContext();
  if (!auth) redirect('/login', RedirectType.replace);
  if (!before || !Number.isInteger(before.id) || before.id < 1 || before.id > 2_147_483_647
    || typeof before.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}$/.test(before.updatedAt)
    || !Number.isFinite(Date.parse(`${before.updatedAt}Z`))) {
    throw new Error('Invalid session cursor.');
  }
  return listChatSessions(auth, before);
}

/**
 * Fetch messages for a session - enforces strict per-user ownership!
 */
export async function getSessionMessagesAction(sessionId: number, before?: number) {
  if (!Number.isInteger(sessionId) || sessionId < 1 || sessionId > 2_147_483_647) {
    redirect('/login', RedirectType.replace);
  }

  const auth = await getAuthContext();
  if (!auth) redirect('/login', RedirectType.replace);

  if (before !== undefined && (!Number.isInteger(before) || before < 1 || before > 2_147_483_647)) {
    return { success: false as const, error: 'Invalid conversation cursor.' };
  }

  try {
    const [session] = await db.select().from(chatSessions)
      .where(ownedSession(sessionId, auth)).limit(1);

    if (!session) {
      return { success: false as const, unavailable: true, error: 'This conversation is unavailable.' };
    }

    return {
      success: true as const,
      session: { ...session, title: sanitizeText(session.title).sanitized },
      ...await readChatHistory(sessionId, before),
    };
  } catch (error) {
    const { code } = readDatabaseFailure(error);
    if (code === 'UNDEFINED_VALUE') redirect('/login', RedirectType.replace);
    console.error('Unable to load the conversation', { code });
    return { success: false as const, error: 'Unable to load this conversation.' };
  }
}

/**
 * Delete a chat session (user can only delete their own sessions)
 */
export async function deleteChatSessionAction(sessionId: number) {
  const auth = await getAuthContext();
  if (!auth) return { success: false, error: 'Unauthorized' };

  try {
    const [deleted] = await db.delete(chatSessions).where(ownedSession(sessionId, auth))
      .returning({ id: chatSessions.id });
    if (!deleted) return { success: false, error: 'Session not found or access denied.' };

    revalidatePath('/');
    return { success: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to delete session';
    return { success: false, error: msg };
  }
}
