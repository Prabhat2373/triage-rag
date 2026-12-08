import { readBoundedJson } from '@/lib/http/read-json';
import { MAX_CHAT_QUERY_LENGTH } from './types';

type ChatRequest = {
  query: string;
  model?: unknown;
  sessionId?: unknown;
  previousQuestion?: unknown;
  hasPreviousReply?: unknown;
  knowledgeSource?: unknown;
};

export async function readChatRequest(request: Request): Promise<ChatRequest | Response> {
  const mediaType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return Response.json({ error: 'Chat requests must use JSON.' }, { status: 415 });
  }

  const body = await readBoundedJson(request).catch(() =>
    Response.json({ error: 'Request body is too large.' }, { status: 413 }));
  if (body instanceof Response) return body;

  const query = body?.query;
  if (typeof query !== 'string' || !query.trim() || query.length > MAX_CHAT_QUERY_LENGTH) {
    return Response.json({ error: 'Enter a query of 1 to 8,000 characters.' }, { status: 400 });
  }

  return { ...body, query };
}
