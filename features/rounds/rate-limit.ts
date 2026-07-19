type Bucket = { count: number; startsAt: number };

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 15 * 60 * 1_000;
const MAX_REQUESTS = 10;

export function consumeRoundEvaluationAllowance(key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
  if (buckets.size > 1_000) pruneExpired(now);
  const current = buckets.get(key);
  if (!current || now - current.startsAt >= WINDOW_MS) {
    buckets.set(key, { count: 1, startsAt: now });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (current.count >= MAX_REQUESTS) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((WINDOW_MS - (now - current.startsAt)) / 1_000)) };
  }
  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetRoundRateLimitForTests(): void {
  buckets.clear();
}

function pruneExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (now - bucket.startsAt >= WINDOW_MS) buckets.delete(key);
  }
}
