type Bucket = { count: number; expiresAt: number };

const buckets = new Map<string, Bucket>();
const maxBuckets = 10_000;
let nextCleanupAt = 0;

export function allowRequest(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (now >= nextCleanupAt) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.expiresAt <= now) buckets.delete(bucketKey);
    }
    nextCleanupAt = now + 60_000;
  }

  const bucket = buckets.get(key);
  if (bucket && bucket.expiresAt > now) {
    if (bucket.count >= limit) return false;
    bucket.count++;
    return true;
  }

  if (!bucket && buckets.size >= maxBuckets) return false;
  buckets.set(key, { count: 1, expiresAt: now + windowMs });
  return true;
}

export function rateLimitResponse() {
  return Response.json({ error: 'Too many requests. Try again shortly.' }, { status: 429 });
}

const activeRequests = new Map<string, number>();

export function reserveRequest(key: string, limit: number): (() => void) | undefined {
  const active = activeRequests.get(key) ?? 0;
  if (active >= limit) return undefined;
  activeRequests.set(key, active + 1);

  return () => {
    const count = activeRequests.get(key) ?? 0;
    if (count <= 1) activeRequests.delete(key);
    else activeRequests.set(key, count - 1);
  };
}
