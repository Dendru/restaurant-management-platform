import { afterEach, describe, expect, it } from "vitest";
import {
  checkLoginRateLimit,
  clearLoginRateLimitState,
  recordFailedLogin,
} from "@/server/auth/login-rate-limit";

afterEach(() => clearLoginRateLimitState());

describe("login rate limit", () => {
  it("limits repeated attempts by both address and address/email pair", () => {
    const address = "192.0.2.10";
    const email = "manager@tablehouse.test";

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(checkLoginRateLimit(address, email, 1_000).allowed).toBe(true);
      recordFailedLogin(address, email, 1_000);
    }

    expect(checkLoginRateLimit(address, email, 1_000).allowed).toBe(false);
    expect(
      checkLoginRateLimit(address, "other@tablehouse.test", 1_000).allowed,
    ).toBe(true);
  });

  it("releases expired buckets after the fixed window", () => {
    const start = 1_000;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      recordFailedLogin("192.0.2.20", "staff@tablehouse.test", start);
    }

    expect(
      checkLoginRateLimit(
        "192.0.2.20",
        "staff@tablehouse.test",
        start + 15 * 60 * 1000,
      ).allowed,
    ).toBe(true);
  });
});
