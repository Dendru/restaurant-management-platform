import type { NextApiRequest } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkPublicRateLimit,
  clearPublicRateLimitState,
  getClientAddress,
  PUBLIC_RATE_LIMITS,
} from "@/server/rate-limit";

type RateLimitRequest = Pick<NextApiRequest, "headers" | "socket">;

function createRequest(
  remoteAddress?: string,
  headers: Record<string, string | string[]> = {},
): RateLimitRequest {
  return {
    headers,
    socket: remoteAddress ? { remoteAddress } : undefined,
  } as unknown as RateLimitRequest;
}

afterEach(() => {
  clearPublicRateLimitState();
  vi.unstubAllEnvs();
});

describe("public rate limit", () => {
  it("blocks the reservations route after its own limit", () => {
    const request = createRequest("192.0.2.10");
    const now = 1_000_000;
    const { limit, windowMs } = PUBLIC_RATE_LIMITS.reservations;

    for (let attempt = 0; attempt < limit; attempt += 1) {
      expect(checkPublicRateLimit("reservations", request, now).allowed).toBe(
        true,
      );
    }

    const blocked = checkPublicRateLimit("reservations", request, now);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(Math.ceil(windowMs / 1000));

    const afterWindow = checkPublicRateLimit(
      "reservations",
      request,
      now + windowMs,
    );
    expect(afterWindow.allowed).toBe(true);
  });

  it("keeps availability and reservations limits independent", () => {
    const request = createRequest("192.0.2.11");
    const now = 1_000_000;

    for (let attempt = 0; attempt < PUBLIC_RATE_LIMITS.reservations.limit; attempt += 1) {
      checkPublicRateLimit("reservations", request, now);
    }

    expect(
      checkPublicRateLimit("reservations", request, now).allowed,
    ).toBe(false);
    expect(checkPublicRateLimit("availability", request, now).allowed).toBe(
      true,
    );

    for (
      let attempt = 0;
      attempt < PUBLIC_RATE_LIMITS.availability.limit - 1;
      attempt += 1
    ) {
      expect(checkPublicRateLimit("availability", request, now).allowed).toBe(
        true,
      );
    }

    expect(checkPublicRateLimit("availability", request, now).allowed).toBe(
      false,
    );
  });

  it("counts different addresses independently", () => {
    const now = 1_000_000;
    const first = createRequest("192.0.2.12");
    const second = createRequest("192.0.2.13");

    for (let attempt = 0; attempt < PUBLIC_RATE_LIMITS.reservations.limit; attempt += 1) {
      checkPublicRateLimit("reservations", first, now);
    }

    expect(checkPublicRateLimit("reservations", first, now).allowed).toBe(
      false,
    );
    expect(checkPublicRateLimit("reservations", second, now).allowed).toBe(
      true,
    );
  });

  it("fails open when the address cannot be determined", () => {
    const request = createRequest();

    for (let attempt = 0; attempt < 100; attempt += 1) {
      expect(
        checkPublicRateLimit("reservations", request, 1_000_000).allowed,
      ).toBe(true);
    }
  });

  it("ignores X-Forwarded-For unless trusted proxies are configured", () => {
    const request = createRequest("192.0.2.20", {
      "x-forwarded-for": "198.51.100.7",
    });

    expect(getClientAddress(request)).toBe("192.0.2.20");

    const spoofed = createRequest("192.0.2.20", {
      "x-forwarded-for": "198.51.100.7",
    });
    const now = 1_000_000;

    for (let attempt = 0; attempt < PUBLIC_RATE_LIMITS.reservations.limit; attempt += 1) {
      checkPublicRateLimit("reservations", request, now);
    }

    expect(checkPublicRateLimit("reservations", spoofed, now).allowed).toBe(
      false,
    );
  });

  it("uses the configured number of trusted proxy hops", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    const request = createRequest("10.0.0.2", {
      "x-forwarded-for": "198.51.100.7, 10.0.0.1",
    });

    expect(getClientAddress(request)).toBe("198.51.100.7");

    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(getClientAddress(request)).toBe("10.0.0.1");
  });

  it("fails open for a malformed or too short proxy chain", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");

    expect(
      getClientAddress(
        createRequest("10.0.0.2", {
          "x-forwarded-for": "198.51.100.7",
        }),
      ),
    ).toBeNull();
    expect(
      getClientAddress(
        createRequest("10.0.0.2", {
          "x-forwarded-for": "198.51.100.7, not-an-ip",
        }),
      ),
    ).toBeNull();
  });

  it("normalizes mapped IPv4 and IPv4-with-port representations", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");

    expect(
      getClientAddress(
        createRequest("10.0.0.2", {
          "x-forwarded-for": "198.51.100.8:443",
        }),
      ),
    ).toBe("198.51.100.8");
    vi.unstubAllEnvs();
    expect(getClientAddress(createRequest("::ffff:192.0.2.30"))).toBe(
      "192.0.2.30",
    );
  });
});
