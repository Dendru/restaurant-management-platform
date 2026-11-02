import { createHash } from "node:crypto";

const WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_LIMIT = 5;
const ADDRESS_LIMIT = 20;
const MAX_BUCKETS = 5_000;

interface AttemptBucket {
  count: number;
  resetAt: number;
}

interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const buckets = new Map<string, AttemptBucket>();

function hashIdentifier(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function bucketKeys(address: string, email: string): [string, string] {
  const addressHash = hashIdentifier(address || "unknown");
  const accountHash = hashIdentifier(`${addressHash}:${email.toLowerCase()}`);
  return [`address:${addressHash}`, `account:${accountHash}`];
}

function pruneExpired(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }

  if (buckets.size > MAX_BUCKETS) {
    const excess = buckets.size - MAX_BUCKETS;
    let removed = 0;
    for (const key of buckets.keys()) {
      buckets.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function checkLoginRateLimit(
  address: string,
  email: string,
  now = Date.now(),
): RateLimitResult {
  pruneExpired(now);
  const [addressKey, accountKey] = bucketKeys(address, email);
  const addressBucket = buckets.get(addressKey);
  const accountBucket = buckets.get(accountKey);
  const blocked =
    (addressBucket?.count ?? 0) >= ADDRESS_LIMIT ||
    (accountBucket?.count ?? 0) >= ACCOUNT_LIMIT;
  const retryAt = Math.max(
    addressBucket?.resetAt ?? now,
    accountBucket?.resetAt ?? now,
  );

  return {
    allowed: !blocked,
    retryAfterSeconds: blocked
      ? Math.max(1, Math.ceil((retryAt - now) / 1000))
      : 0,
  };
}

export function recordFailedLogin(
  address: string,
  email: string,
  now = Date.now(),
): void {
  pruneExpired(now);
  const [addressKey, accountKey] = bucketKeys(address, email);

  for (const [key, limit] of [
    [addressKey, ADDRESS_LIMIT],
    [accountKey, ACCOUNT_LIMIT],
  ] as const) {
    const current = buckets.get(key);
    buckets.set(key, {
      count: Math.min(limit, (current?.count ?? 0) + 1),
      resetAt: current?.resetAt ?? now + WINDOW_MS,
    });
  }
}

export function clearLoginRateLimitState(): void {
  buckets.clear();
}
