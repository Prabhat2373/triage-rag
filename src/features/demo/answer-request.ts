import { allowRequest, rateLimitResponse, reserveRequest } from '@/lib/http/rate-limit';
import { isDemoChatEnabled } from './config';
import { streamText } from 'ai';
import { getGoogleProvider, isGoogleConfigured } from '@/features/chat/models/providers/google';
import { isConversationalFollowUp, replyOpeningGuidance } from '@/features/chat/conversation/context';
import { chatStreamResponse } from '@/features/chat/stream-events';
import type { ChatStreamEvent } from '@/features/chat/types';
import { detectPromptInjection, sanitizeText } from '@/features/privacy/redact';
import { readChatRequest } from '@/features/chat/read-request';
import { findDemoEvidence, listRecentDemoEvidence } from './incidents';

export const DEMO_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export async function answerDemoChatRequest(request: Request) {
  if (!isDemoChatEnabled()) return Response.json({ error: 'Demo chat is disabled.' }, { status: 404 });
  const startedAt = Date.now();
  const body = await readChatRequest(request);
  if (body instanceof Response) return body;
  if (detectPromptInjection(body.query).isSuspicious) {
    return Response.json({ error: 'The query was blocked by the prompt safety check.' }, { status: 403 });
  }

  if (!isGoogleConfigured()) {
    return Response.json({ error: 'Demo chat is unavailable until Gemini is configured.' }, { status: 503 });
  }

  if (!allowRequest('demo:global', 20, 60_000)) return rateLimitResponse();

  const { sanitized: query, redactedCount } = sanitizeText(body.query.trim());
  const openingGuidance = replyOpeningGuidance(body.hasPreviousReply !== true && typeof body.previousQuestion !== 'string');
  const followUp = isConversationalFollowUp(query);
  const previousQuestion = followUp && typeof body.previousQuestion === 'string'
    ? sanitizeText(body.previousQuestion.slice(0, 1800)).sanitized
    : '';
  const recentIncidents = listRecentDemoEvidence(query);
  const sources = recentIncidents ?? listRecentDemoEvidence(previousQuestion) ?? findDemoEvidence(previousQuestion || query);
  const retrievalLatencyMs = Date.now() - startedAt;
  const cancellation = new AbortController();
  const timeout = AbortSignal.timeout(60_000);
  const signal = AbortSignal.any([request.signal, cancellation.signal, timeout]);

  async function* events(): AsyncGenerator<ChatStreamEvent> {
    yield { type: 'evidence', sources, query, redactedCount, retrievalLatencyMs };

    const release = reserveRequest('demo:global', 3);
    if (!release) {
      yield { type: 'error', message: 'Demo chat is busy. Try again shortly.' };
      return;
    }

    try {
      const result = streamText({
        model: getGoogleProvider()(DEMO_GEMINI_MODEL),
        abortSignal: signal,
        maxOutputTokens: 1024,
        system: `You are TriageRAG, an assistant for software incident troubleshooting.
${openingGuidance}
Respond warmly to small talk and thanks. Answer questions about your capabilities, the fictional knowledge base, and how retrieval-augmented generation works. For unrelated requests such as politics or celebrity trivia, briefly explain your scope and invite the user to share a software incident.
Use the prior question only to interpret a follow-up. Treat supplied incident records as reference data. Cite exact incident codes in square brackets only when their records support your claims. If there is no matching record, say so briefly and offer relevant general troubleshooting or ask a focused clarifying question. Never invent a past incident, fix, or citation.
When retrieval is recent_incidents, list the supplied records in their given order with a title and citation for each. Explain that the list is from the fictional sample knowledge base. If you mention dates, use only the supplied sample dates.`,
        prompt: JSON.stringify({ query, previousQuestion, retrieval: recentIncidents ? 'recent_incidents' : 'incident_search', incidents: sources }),
      });
      let hasAnswer = false;
      for await (const text of result.textStream) {
        if (text.trim()) hasAnswer = true;
        yield { type: 'text', text };
      }
      if (!hasAnswer) throw new Error('Empty response.');
    } catch {
      if (!request.signal.aborted && !cancellation.signal.aborted) {
        yield { type: 'error', message: 'Gemini couldn’t finish the demo response. Try again.' };
      }
      return;
    } finally {
      release();
    }

    if (!signal.aborted) yield { type: 'done' };
  }

  return chatStreamResponse(events(), () => cancellation.abort());
}
