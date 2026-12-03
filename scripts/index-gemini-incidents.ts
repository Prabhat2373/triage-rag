import { embedMany } from 'ai';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { tickets } from '@/db/schema';
import { getGoogleProvider } from '@/features/chat/models/providers/google';
import { sanitizeText } from '@/features/privacy/redact';

async function run() {
  if (process.env.GEMINI_INDEX_INCIDENTS !== 'true') {
    throw new Error('Set GEMINI_INDEX_INCIDENTS=true to authorize sending incident text to Gemini.');
  }
  const model = getGoogleProvider().embedding('gemini-embedding-001');

  for (;;) {
    const pending = await db.select({
      id: tickets.id, title: tickets.title, symptom: tickets.symptom, resolution: tickets.resolution,
    }).from(tickets).where(isNull(tickets.geminiEmbedding)).orderBy(asc(tickets.id)).limit(12);
    if (!pending.length) return;

    const { embeddings } = await embedMany({
      model,
      values: pending.map(({ title, symptom, resolution }) =>
        sanitizeText(`Title: ${title}\nSymptom: ${symptom}\nResolution: ${resolution}`).sanitized),
      abortSignal: AbortSignal.timeout(30_000),
      maxRetries: 0,
      providerOptions: { google: { outputDimensionality: 768, taskType: 'RETRIEVAL_DOCUMENT' } },
    });

    await db.transaction(async (tx) => {
      for (const [index, incident] of pending.entries()) {
        await tx.update(tickets).set({ geminiEmbedding: embeddings[index] })
          .where(and(eq(tickets.id, incident.id), isNull(tickets.geminiEmbedding),
            eq(tickets.title, incident.title), eq(tickets.symptom, incident.symptom),
            eq(tickets.resolution, incident.resolution)));
      }
    });
  }
}

void run().catch((error: unknown) => {
  console.error('Gemini indexing failed', error instanceof Error ? error.name : 'Unknown');
  process.exitCode = 1;
}).finally(() => db.$client.end());
