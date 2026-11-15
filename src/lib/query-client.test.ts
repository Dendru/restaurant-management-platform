import { describe, expect, it } from "vitest";
import { shouldRetryQuery } from "@/lib/query-client";
import { ApiRequestError } from "@/types/api";

describe("query retry policy", () => {
  it("retries transient failures once", () => {
    expect(shouldRetryQuery(0, new ApiRequestError(500, "SERVER", "error"))).toBe(
      true,
    );
    expect(shouldRetryQuery(0, new Error("network error"))).toBe(true);
    expect(shouldRetryQuery(1, new Error("network error"))).toBe(false);
  });

  it("does not retry an expired session", () => {
    expect(
      shouldRetryQuery(0, new ApiRequestError(401, "AUTH_REQUIRED", "expired")),
    ).toBe(false);
  });

  it("does not retry forbidden or rate-limited requests", () => {
    expect(
      shouldRetryQuery(0, new ApiRequestError(403, "CSRF_REJECTED", "denied")),
    ).toBe(false);
    expect(
      shouldRetryQuery(0, new ApiRequestError(429, "RATE_LIMITED", "slow down")),
    ).toBe(false);
  });
});
