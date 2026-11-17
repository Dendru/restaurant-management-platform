import { describe, expect, it } from "vitest";
import { collectEnvIssues, getDatabaseUrl, getSessionSecret } from "@/lib/env";

const databaseUrl = "postgresql://user:password@localhost:5432/tablehouse";
const sessionSecret = "a".repeat(32);

describe("environment configuration", () => {
  it("accepts a complete configuration", () => {
    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: sessionSecret,
        TRUSTED_PROXY_HOPS: "1",
      }),
    ).toEqual([]);
  });

  it("reports missing variables by name without any values", () => {
    const issues = collectEnvIssues({});

    expect(issues).toHaveLength(2);
    expect(issues.join("\n")).toContain("DATABASE_URL");
    expect(issues.join("\n")).toContain("SESSION_SECRET");
  });

  it("rejects a short session secret", () => {
    expect(() => getSessionSecret({ SESSION_SECRET: "too-short" })).toThrow(
      /at least 32 characters/,
    );
  });

  it("rejects the example session secret in production only", () => {
    const placeholder =
      "replace-with-a-random-secret-of-at-least-32-characters";

    expect(() =>
      getSessionSecret({
        SESSION_SECRET: placeholder,
        NODE_ENV: "production",
      }),
    ).toThrow(/example placeholder/);

    // The same value is allowed in local/test environments so the example
    // stays copy-paste friendly.
    expect(
      getSessionSecret({ SESSION_SECRET: placeholder, NODE_ENV: "development" }),
    ).toBe(placeholder);
  });

  it("rejects a non-PostgreSQL database URL without echoing it", () => {
    const invalid = "mysql://user:secret@localhost:3306/tablehouse";

    expect(() => getDatabaseUrl({ DATABASE_URL: invalid })).toThrow(
      /valid PostgreSQL connection URL/,
    );

    try {
      getDatabaseUrl({ DATABASE_URL: invalid });
    } catch (error) {
      expect(String(error)).not.toContain("secret");
    }
  });

  it("rejects invalid trusted proxy hop counts", () => {
    const issues = collectEnvIssues({
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
      TRUSTED_PROXY_HOPS: "-1",
    });

    expect(issues).toEqual([
      "TRUSTED_PROXY_HOPS must be a non-negative integer when set.",
    ]);
  });

  it("does not require optional seed and proxy variables", () => {
    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([]);
  });
});
