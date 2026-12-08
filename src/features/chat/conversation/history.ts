import { incidentsEnabled } from '@/features/incidents/config';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/db';
import { chatMessages, chatSessions } from '@/db/schema';
import type { AuthContext } from '@/features/accounts/session';
import { sanitizeText } from '@/features/privacy/redact';
import { redactSource } from '../retrieval/evidence';
import { selectRelevantEvidence } from '../retrieval/relevance';
import { isConversationalFollowUp, isGreetingOrAcknowledgment } from './context';
import type { ChatMessage, SourceItem } from '../types';

export function ownedSession(sessionId: number, auth: AuthContext) {
  return and(
    eq(chatSessions.id, sessionId),
    eq(chatSessions.orgId, auth.org.id),
    eq(chatSessions.userId, auth.user.id),
  );
}

export async function readChatHistory(sessionId: number, before?: number) {
  const rows = await db.select().from(chatMessages)
    .where(and(eq(chatMessages.sessionId, sessionId), before === undefined ? undefined : sql`
      (${chatMessages.createdAt}, ${chatMessages.id}) < (
        SELECT created_at, id FROM chat_messages WHERE session_id = ${sessionId} AND id = ${before}
      )
    `))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id)).limit(41);
  const page = rows.slice(0, 40).reverse();

  const includeIncidents = incidentsEnabled();
  let topic = '';
  const messages: ChatMessage[] = page.map((message) => {
    const content = sanitizeText(message.content).sanitized;
    if (message.role === 'user' && !isGreetingOrAcknowledgment(content) && (!topic || !isConversationalFollowUp(content))) topic = content;
    const sources = readSources(message.sources)?.filter((source) => includeIncidents || source.documentationUrl);
    return {
      id: `msg-${message.id}`,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content,
      model: message.model ?? undefined,
      sources: sources && topic && !sources.some((source) => source.documentationUrl) ? selectRelevantEvidence(topic, sources) : sources,
      retrievalLatencyMs: message.retrievalLatencyMs ?? undefined,
      redactedCount: message.redactedCount ?? 0,
    };
  });
  return { messages, nextCursor: rows.length > 40 ? page[0].id : null };
}

export async function readRecentChatContext(sessionId: number) {
  const rows = await db.select({ role: chatMessages.role, content: chatMessages.content, sources: chatMessages.sources })
    .from(chatMessages).where(eq(chatMessages.sessionId, sessionId))
    .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id)).limit(12);
  const questionIndex = rows.findIndex((row) => row.role === 'user' && !isGreetingOrAcknowledgment(row.content));
  if (questionIndex < 0) return { previousQuestion: undefined, previousAnswer: undefined, sources: [] };

  const reply = rows[questionIndex - 1];
  const topic = rows.slice(questionIndex).find((row) => row.role === 'user' && !isConversationalFollowUp(row.content) && !isGreetingOrAcknowledgment(row.content));
  const sources = reply?.role === 'assistant' ? readSources(reply.sources) ?? [] : [];
  return {
    previousQuestion: topic?.content ?? rows[questionIndex].content,
    previousAnswer: reply?.role === 'assistant' ? reply.content : undefined,
    sources: topic && !sources.some(({ documentationUrl }) => documentationUrl)
      ? selectRelevantEvidence(sanitizeText(topic.content).sanitized, sources) : sources,
  };
}

function readSources(savedSources: string | null): SourceItem[] | undefined {
  if (!savedSources) return undefined;

  try {
    const sources: SourceItem[] = JSON.parse(savedSources);
    return sources.map(redactSource);
  } catch {
    return undefined;
  }
}

export async function saveChatExchange(auth: AuthContext, exchange: {
  sessionId?: number | null;
  query: string;
  answer: string;
  model: string;
  sources: SourceItem[];
  retrievalLatencyMs: number;
  redactedCount: number;
}) {
  const { model, sources, retrievalLatencyMs, redactedCount } = exchange;
  const query = sanitizeText(exchange.query).sanitized;
  const answer = sanitizeText(exchange.answer).sanitized;

  return db.transaction(async (transaction) => {
    const firstTitle = query.length > 48 ? `${query.slice(0, 48)}…` : query;
    let sessionId = exchange.sessionId;
    let title = firstTitle;
    if (sessionId == null) {
      const [created] = await transaction.insert(chatSessions).values({
        orgId: auth.org.id, userId: auth.user.id, title, model,
      }).returning({ id: chatSessions.id });
      sessionId = created.id;
    } else {
      const [session] = await transaction.select({ title: chatSessions.title })
        .from(chatSessions).where(ownedSession(sessionId, auth)).for('update');
      if (!session) throw new Error('Chat session is no longer available.');
      title = session.title === 'New Triage Session' ? firstTitle : sanitizeText(session.title).sanitized;
      await transaction.update(chatSessions).set({ title, model, updatedAt: new Date() })
        .where(ownedSession(sessionId, auth));
    }

    await transaction.insert(chatMessages).values([
      { sessionId, role: 'user', content: query, model },
      {
        sessionId, role: 'assistant', content: answer, model,
        sources: JSON.stringify(sources.map(redactSource)), retrievalLatencyMs, redactedCount,
      },
    ]);
    return { id: sessionId, title, model };
  });
}
