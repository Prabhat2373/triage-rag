export async function readBoundedJson(request: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    throw new RangeError('Request body is too large.');
  }

  const reader = request.body?.getReader();
  if (!reader) return null;

  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new RangeError('Request body is too large.');
      }
      body += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(body + decoder.decode());
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : null;
  } catch (error) {
    if (error instanceof RangeError) throw error;
    return null;
  } finally {
    reader.releaseLock();
  }
}
