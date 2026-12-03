import { APICallError, embed, embedMany, RetryError } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';
import { getLocalEmbeddingModel } from '@/features/chat/models/providers/ollama';
import { getGoogleProvider, isGoogleConfigured } from '@/features/chat/models/providers/google';

const dimensions = 768;

export function websiteEmbeddingProvider() {
  const provider = process.env.WEBSITE_EMBEDDING_PROVIDER?.trim() || 'gemini';
  if (provider !== 'ollama' && provider !== 'gemini') {
    throw new Error('Set WEBSITE_EMBEDDING_PROVIDER to ollama or gemini.');
  }
  return provider;
}

type Provider = ReturnType<typeof websiteEmbeddingProvider>;

export function canEmbedWebsite(provider: Provider) {
  return provider === 'ollama' || isGoogleConfigured();
}

function websiteEmbeddingModel(provider: Provider) {
  if (provider === 'gemini') return getGoogleProvider().embedding('gemini-embedding-001');
  const baseURL = process.env.WEBSITE_OLLAMA_BASE_URL?.trim();
  return baseURL
    ? createOllama({ baseURL }).textEmbeddingModel('nomic-embed-text', { maxEmbeddingsPerCall: 12 })
    : getLocalEmbeddingModel(12);
}

type WebsiteText = { title: string; heading: string; body: string };

export async function embedWebsiteSections(sections: WebsiteText[], signal: AbortSignal, provider: Provider) {
  const { embeddings } = await embedMany({
    model: websiteEmbeddingModel(provider),
    values: sections.map(({ title, heading, body }) => `${provider === 'ollama' ? 'search_document: ' : ''}${title}\n${heading}\n${body}`),
    abortSignal: signal,
    maxParallelCalls: 1,
    maxRetries: 3,
    providerOptions: provider === 'ollama' ? undefined : { google: { outputDimensionality: dimensions, taskType: 'RETRIEVAL_DOCUMENT' } },
  });
  return embeddings;
}

export async function embedWebsiteQuery(query: string, signal: AbortSignal, provider: Provider) {
  const { embedding } = await embed({
    model: websiteEmbeddingModel(provider),
    value: provider === 'ollama' ? `search_query: ${query}` : query,
    abortSignal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    maxRetries: 0,
    providerOptions: provider === 'ollama' ? undefined : { google: { outputDimensionality: dimensions, taskType: 'RETRIEVAL_QUERY' } },
  });
  return embedding;
}

export function websiteEmbeddingFailure(error: unknown, signal: AbortSignal, provider: Provider) {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  const status = APICallError.isInstance(cause) ? cause.statusCode : undefined;
  if (signal.aborted) return 'Semantic indexing ran out of time. Try syncing a smaller sitemap.';
  if (provider === 'ollama') {
    return 'Ollama embedding failed. Check that the app server can reach Ollama and that nomic-embed-text is installed.';
  }
  switch (status) {
    case 429:
      return 'Gemini rejected indexing because of a rate limit or quota (HTTP 429). Check the Gemini project’s embedding quota before retrying.';
    case 401:
    case 403:
      return `Gemini denied the embedding request (HTTP ${status}). Check the API key and project access.`;
    case 400:
      return 'Gemini rejected the embedding request (HTTP 400). Check the API key and embedding configuration.';
    case 404:
      return 'The Gemini embedding model is unavailable to this project (HTTP 404). Check model access.';
    default:
      return status
        ? `The Gemini embedding request failed (HTTP ${status}). Try syncing again.`
        : 'The Gemini embedding service could not be reached or returned an invalid response. Try syncing again.';
  }
}
