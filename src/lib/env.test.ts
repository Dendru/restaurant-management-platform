import { describe, expect, it } from "vitest";
import {
  collectEnvIssues,
  getDatabaseUrl,
  getRuntimeDatabaseUrl,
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

  it("validates the pending hold setting", () => {
    const base = { DATABASE_URL: databaseUrl, SESSION_SECRET: sessionSecret };

    expect(
      collectEnvIssues({ ...base, PENDING_HOLD_MINUTES: "120" }),
    ).toEqual([]);

    for (const invalid of ["0", "1.5", "abc", "10081"]) {
      expect(
        collectEnvIssues({ ...base, PENDING_HOLD_MINUTES: invalid }),
      ).toEqual([
        "PENDING_HOLD_MINUTES must be an integer between 1 and 10080.",
      ]);
    }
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

  it("requires a matching demo schema when DEMO_DATABASE_SCHEMA is set", () => {
    const base = {
      SESSION_SECRET: sessionSecret,
      DEMO_MODE_ENABLED: "true",
      DEMO_DATABASE_NAME: "tablehouse",
      DEMO_DATABASE_SCHEMA: "tablehouse_demo",
    };

    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL: `${databaseUrl}?schema=tablehouse_demo`,
      }),
    ).toEqual([]);

    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL: `${databaseUrl}?schema=public`,
      }),
    ).toEqual([
      "DEMO_DATABASE_SCHEMA must match the schema in DATABASE_URL when demo mode is enabled.",
    ]);

    // No schema parameter means PostgreSQL's default `public` schema.
    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL: databaseUrl,
      }),
    ).toEqual([
      "DEMO_DATABASE_SCHEMA must match the schema in DATABASE_URL when demo mode is enabled.",
    ]);
  });

  it("checks the pooled URL schema when the application uses it", () => {
    const base = {
      SESSION_SECRET: sessionSecret,
      DEMO_MODE_ENABLED: "true",
      DEMO_DATABASE_NAME: "tablehouse",
      DEMO_DATABASE_SCHEMA: "tablehouse_demo",
      DATABASE_URL: `${databaseUrl}?schema=tablehouse_demo`,
    };

    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL_POOLED: `${databaseUrl}?schema=tablehouse_demo`,
      }),
    ).toEqual([]);

    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL_POOLED: `${databaseUrl}?schema=public`,
      }),
    ).toEqual([
      "DEMO_DATABASE_SCHEMA must match the schema in DATABASE_URL_POOLED when demo mode is enabled.",
    ]);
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

describe("runtime database URL", () => {
  const pooledUrl =
    "postgresql://user:password@pooled.example.com:5432/tablehouse?sslmode=require";

  it("prefers DATABASE_URL_POOLED for application traffic", () => {
    expect(
      getRuntimeDatabaseUrl({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: pooledUrl,
      }),
    ).toBe(pooledUrl);
  });

  it("falls back to DATABASE_URL when the pooled URL is absent or blank", () => {
    expect(getRuntimeDatabaseUrl({ DATABASE_URL: databaseUrl })).toBe(
      databaseUrl,
    );
    expect(
      getRuntimeDatabaseUrl({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: "   ",
      }),
    ).toBe(databaseUrl);
  });

  it("accepts a pooled URL without a database path", () => {
    const emptyPathUrl =
      "postgres://user:password@pooled.db.prisma.io:5432/?sslmode=require";

    expect(
      getRuntimeDatabaseUrl({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: emptyPathUrl,
      }),
    ).toBe(emptyPathUrl);
  });

  it("rejects an invalid pooled URL without echoing it", () => {
    const invalid = "mysql://user:secret@pooled.example.com:3306/tablehouse";

    expect(() =>
      getRuntimeDatabaseUrl({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: invalid,
      }),
    ).toThrow(/DATABASE_URL_POOLED must be a valid PostgreSQL connection URL/);

    try {
      getRuntimeDatabaseUrl({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: invalid,
      });
    } catch (error) {
      expect(String(error)).not.toContain("secret");
    }
  });

  it("keeps getDatabaseUrl independent from the pooled URL", () => {
    expect(
      getDatabaseUrl({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: pooledUrl,
      }),
    ).toBe(databaseUrl);
  });

  it("validates the pooled URL when it is present", () => {
    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: pooledUrl,
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([]);

    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: "not a url",
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([
      "DATABASE_URL_POOLED must be a valid PostgreSQL connection URL.",
    ]);

    expect(
      collectEnvIssues({
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED:
          "postgres://user:password@pooled.db.prisma.io:5432/?sslmode=require",
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([]);
  });

  it("checks demo mode against the direct URL, not the pooled one", () => {
    const base = {
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
      DEMO_MODE_ENABLED: "true",
      DEMO_DATABASE_NAME: "tablehouse_demo",
    };

    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL_POOLED:
          "postgresql://user:password@pooled.example.com:5432/tablehouse_demo",
      }),
    ).toEqual([
      "DEMO_DATABASE_NAME must match the database in DATABASE_URL when demo mode is enabled.",
    ]);

    expect(
      collectEnvIssues({
        ...base,
        DATABASE_URL:
          "postgresql://user:password@localhost:5432/tablehouse_demo",
        DATABASE_URL_POOLED:
          "postgresql://user:password@pooled.example.com:5432/tablehouse",
      }),
    ).toEqual([]);
  });
});

describe("Vercel Preview database selection", () => {
  const previewDirectUrl =
    "postgresql://preview:password@preview.example.com:5432/tablehouse_preview?sslmode=require";
  const previewPooledUrl =
    "postgresql://preview:password@pooled.preview.example.com:5432/?sslmode=require";
  const productionPooledUrl =
    "postgresql://user:password@pooled.example.com:5432/tablehouse?sslmode=require";

  it("uses PREVIEW_DATABASE_URL_POOLED for runtime traffic", () => {
    expect(
      getRuntimeDatabaseUrl({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDirectUrl,
        PREVIEW_DATABASE_URL_POOLED: previewPooledUrl,
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: productionPooledUrl,
      }),
    ).toBe(previewPooledUrl);
  });

  it("uses PREVIEW_DATABASE_URL for direct operations", () => {
    expect(
      getDatabaseUrl({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDirectUrl,
        DATABASE_URL: databaseUrl,
      }),
    ).toBe(previewDirectUrl);
  });

  it("never falls back to DATABASE_URL_POOLED in Preview", () => {
    expect(() =>
      getRuntimeDatabaseUrl({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDirectUrl,
        DATABASE_URL: databaseUrl,
        DATABASE_URL_POOLED: productionPooledUrl,
      }),
    ).toThrow(/PREVIEW_DATABASE_URL_POOLED is not configured/);
  });

  it("never falls back to DATABASE_URL in Preview", () => {
    expect(() =>
      getDatabaseUrl({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        DATABASE_URL: databaseUrl,
      }),
    ).toThrow(/PREVIEW_DATABASE_URL is not configured/);
  });

  it("reports both missing Preview variables by name", () => {
    const issues = collectEnvIssues({
      VERCEL: "1",
      VERCEL_ENV: "preview",
      SESSION_SECRET: sessionSecret,
    });

    expect(issues).toHaveLength(2);
    expect(issues.join("\n")).toContain(
      "PREVIEW_DATABASE_URL is not configured",
    );
    expect(issues.join("\n")).toContain(
      "PREVIEW_DATABASE_URL_POOLED is not configured",
    );
  });

  it("ignores malformed Production variables in Preview", () => {
    expect(
      collectEnvIssues({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDirectUrl,
        PREVIEW_DATABASE_URL_POOLED: previewPooledUrl,
        DATABASE_URL: "not a url",
        DATABASE_URL_POOLED: "not a url",
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([]);
  });

  it("ignores malformed Preview variables in Production", () => {
    expect(
      collectEnvIssues({
        VERCEL: "1",
        VERCEL_ENV: "production",
        DATABASE_URL: databaseUrl,
        PREVIEW_DATABASE_URL: "not a url",
        PREVIEW_DATABASE_URL_POOLED: "not a url",
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([]);
  });

  it("rejects an invalid Preview pooled URL without echoing it", () => {
    expect(
      collectEnvIssues({
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDirectUrl,
        PREVIEW_DATABASE_URL_POOLED: "not a url",
        SESSION_SECRET: sessionSecret,
      }),
    ).toEqual([
      "PREVIEW_DATABASE_URL_POOLED must be a valid PostgreSQL connection URL.",
    ]);
  });

  it("fails closed when VERCEL is set without VERCEL_ENV", () => {
    const issues = collectEnvIssues({
      VERCEL: "1",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
    });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/VERCEL_ENV is not available/);
  });

  it("fails closed for an unknown VERCEL_ENV on Vercel", () => {
    const issues = collectEnvIssues({
      VERCEL: "1",
      VERCEL_ENV: "staging",
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: sessionSecret,
    });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/VERCEL_ENV has an unsupported value/);
  });

  it("checks demo mode against PREVIEW_DATABASE_URL in Preview", () => {
    const previewDemoUrl =
      "postgresql://preview:password@preview.example.com:5432/tablehouse_demo?sslmode=require";

    expect(
      collectEnvIssues({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDemoUrl,
        PREVIEW_DATABASE_URL_POOLED: previewPooledUrl,
        DATABASE_URL: "postgresql://user:password@prod.example.com:5432/tablehouse",
        SESSION_SECRET: sessionSecret,
        DEMO_MODE_ENABLED: "true",
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toEqual([]);

    expect(
      collectEnvIssues({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDemoUrl,
        PREVIEW_DATABASE_URL_POOLED: previewPooledUrl,
        DATABASE_URL: "postgresql://user:password@prod.example.com:5432/tablehouse",
        SESSION_SECRET: sessionSecret,
        DEMO_MODE_ENABLED: "true",
        DEMO_DATABASE_NAME: "tablehouse",
      }),
    ).toEqual([
      "DEMO_DATABASE_NAME must match the database in PREVIEW_DATABASE_URL when demo mode is enabled.",
    ]);
  });
});
