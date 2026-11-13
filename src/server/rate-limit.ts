import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { NextApiRequest } from "next";

/**
 * In-memory fixed-window limiter for the public booking endpoints.
 *
 * Why not reuse `server/auth/login-rate-limit.ts`: that limiter counts failed
 * login attempts per address AND per account, while public endpoints need to
 * count every request with independent limits per route. The storage model
 * (fixed window + bounded Map) is intentionally the same, but the semantics
 * are different enough that sharing it would make both harder to reason about.
 *
 * IMPORTANT: buckets live in process memory. With more than one Node process
 * (cluster, multiple containers, serverless) each process enforces its own
 * limit, so the effective limit is multiplied by the number of processes.
 * Redis or another shared store is required for a truly global limit.
 */

const MAX_BUCKETS = 10_000;

export const PUBLIC_RATE_LIMITS = {
  // Guests query availability while browsing dates/times; 60/min per address
  // is generous for normal use but stops scripted scraping of the schedule.
  availability: { limit: 60, windowMs: 60 * 1000 },
  // A real guest creates one, maybe a few bookings. 10 per 10 minutes leaves
  // room for corrections/retries while making spam expensive.
  reservations: { limit: 10, windowMs: 10 * 60 * 1000 },
} as const;

export type PublicRateLimitRoute = keyof typeof PUBLIC_RATE_LIMITS;

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  limit: number;
  remaining: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();

function hashAddress(address: string): string {
  return createHash("sha256").update(address).digest("hex");
}

/**
 * Number of trusted reverse proxies in front of the app.
 *
 * 0 (default) means X-Forwarded-For is ignored completely and only the TCP
 * peer address is used. Configure it explicitly when the app runs behind
 * nginx/a load balancer, otherwise every visitor would share the proxy's
 * address and therefore one bucket.
 */
function trustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS;
  if (!raw) return 0;

  const hops = Number.parseInt(raw, 10);
  return Number.isInteger(hops) && hops > 0 ? hops : 0;
}

function normalizeAddress(value: string): string | null {
  let candidate = value.trim().replace(/^"+|"+$/g, "");

  if (!candidate) return null;

  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(candidate);
  if (bracketed) {
    candidate = bracketed[1];
  } else {
    const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(candidate);
    if (withPort) candidate = withPort[1];
  }

  // Node reports IPv4 peers of dual-stack sockets as ::ffff:192.0.2.1.
  candidate = candidate.replace(/^::ffff:/i, "").replace(/%.*$/, "");

  if (!isIP(candidate)) return null;

  return candidate.toLowerCase();
}

/**
 * Resolves the address used for rate limiting.
 *
 * Returns null when the address cannot be determined reliably; callers must
 * fail open in that case. Using a shared "unknown" bucket would let one
 * misbehaving client lock out everyone.
 */
export function getClientAddress(
  request: Pick<NextApiRequest, "headers" | "socket">,
): string | null {
  const hops = trustedProxyHops();

  if (hops > 0) {
    const header = request.headers["x-forwarded-for"];
    const rawHeader = Array.isArray(header) ? header.join(",") : header;

    if (rawHeader) {
      const entries = rawHeader
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);

      // Not enough entries means the proxy chain does not match the
      // configuration. Do not guess and do not fall back to the proxy IP.
      if (entries.length >= hops) {
        const trustedEntries = entries.slice(-hops).map(normalizeAddress);

        // Every hop we claim to trust must carry a valid address. A malformed
        // rightmost entry means the header cannot be trusted at all.
        if (trustedEntries.every((entry) => entry !== null)) {
          return trustedEntries[0];
        }
      }
    }

    return null;
  }

  const remoteAddress = request.socket?.remoteAddress;
  return remoteAddress ? normalizeAddress(remoteAddress) : null;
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

function emptyDecision(
  route: PublicRateLimitRoute,
  now: number,
): RateLimitDecision {
  const { limit } = PUBLIC_RATE_LIMITS[route];

  return {
    allowed: true,
    retryAfterSeconds: 0,
    limit,
    remaining: limit,
    resetAt: now,
  };
}

/**
 * Consumes one request from the route's bucket for the request's address.
 * Missing/unreliable address => allowed (fail open).
 */
export function checkPublicRateLimit(
  route: PublicRateLimitRoute,
  request: Pick<NextApiRequest, "headers" | "socket">,
  now = Date.now(),
): RateLimitDecision {
  const address = getClientAddress(request);

  if (!address) {
    return emptyDecision(route, now);
  }

  const { limit, windowMs } = PUBLIC_RATE_LIMITS[route];

  pruneExpired(now);

  const key = `${route}:${hashAddress(address)}`;
  const current = buckets.get(key);

  if (!current || current.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });

    return {
      allowed: true,
      retryAfterSeconds: 0,
      limit,
      remaining: limit - 1,
      resetAt,
    };
  }

  if (current.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      limit,
      remaining: 0,
      resetAt: current.resetAt,
    };
  }

  current.count += 1;

  return {
    allowed: true,
    retryAfterSeconds: 0,
    limit,
    remaining: Math.max(0, limit - current.count),
    resetAt: current.resetAt,
  };
}

export function clearPublicRateLimitState(): void {
  buckets.clear();
}
