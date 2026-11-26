import { describe, expect, it } from "vitest";
import {
  collectEnvIssues,
  getDatabaseUrl,
  getSessionSecret,
  readBooleanEnv,
} from "@/lib/env";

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

  it("parses explicit boolean switches and rejects typos", () => {
    expect(readBooleanEnv("FLAG", { FLAG: "true" })).toBe(true);
    expect(readBooleanEnv("FLAG", { FLAG: "1" })).toBe(true);
    expect(readBooleanEnv("FLAG", { FLAG: "false" })).toBe(false);
    expect(readBooleanEnv("FLAG", { FLAG: "0" })).toBe(false);
    expect(readBooleanEnv("FLAG", {})).toBe(false);
    expect(readBooleanEnv("FLAG", {}, true)).toBe(true);
    expect(() => readBooleanEnv("FLAG", { FLAG: "yes" })).toThrow(
      /must be "true" or "false"/,
    );
  });

  it("keeps demo configuration optional while demo mode is disabled", () => {
    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: sessionSecret,
        DEMO_MODE_ENABLED: "false",
        DEMO_DATABASE_NAME: "some-other-database",
      }),
    ).toEqual([]);
  });

  it("requires a matching demo database when demo mode is enabled", () => {
    const base = {
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
      DEMO_MODE_ENABLED: "true",
    };

    expect(collectEnvIssues(base)).toEqual([
      "DEMO_DATABASE_NAME must be set when DEMO_MODE_ENABLED=true.",
    ]);

    expect(
      collectEnvIssues({
        ...base,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toEqual([
      "DEMO_DATABASE_NAME must match the database in DATABASE_URL when demo mode is enabled.",
    ]);

    expect(
      collectEnvIssues({
        ...base,
        DEMO_DATABASE_NAME: "TABLEHOUSE",
      }),
    ).toEqual([]);
  });

  it("rejects malformed demo switches and demo credentials", () => {
    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: sessionSecret,
        DEMO_MODE_ENABLED: "yes",
      }),
    ).toEqual(['DEMO_MODE_ENABLED must be "true" or "false".']);

    const issues = collectEnvIssues({
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
      DEMO_MODE_ENABLED: "true",
      DEMO_DATABASE_NAME: "tablehouse",
      DEMO_STAFF_EMAIL: "not-an-email",
      DEMO_STAFF_PASSWORD: "short",
    });

    expect(issues).toContain(
      "DEMO_STAFF_EMAIL must be a valid email address.",
    );
    expect(issues).toContain(
      "DEMO_STAFF_PASSWORD must contain between 16 and 128 characters.",
    );
  });
});
