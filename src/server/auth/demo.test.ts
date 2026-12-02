import { describe, expect, it } from "vitest";
import {
  assertDemoDatabase,
  assertDemoModeReady,
  databaseNameFromUrl,
  DEFAULT_DEMO_STAFF_EMAIL,
  getDemoDatabaseSchema,
  getDemoStaffEmail,
  isDemoModeEnabled,
  isDemoStaff,
} from "@/server/auth/demo";

const demoUrl =
  "postgresql://user:password@localhost:5432/tablehouse_demo?schema=public";

describe("demo mode configuration", () => {
  it("is disabled unless DEMO_MODE_ENABLED is explicitly true", () => {
    expect(isDemoModeEnabled({})).toBe(false);
    expect(isDemoModeEnabled({ DEMO_MODE_ENABLED: "false" })).toBe(false);
    expect(isDemoModeEnabled({ DEMO_MODE_ENABLED: "0" })).toBe(false);
    expect(isDemoModeEnabled({ DEMO_MODE_ENABLED: "true" })).toBe(true);
    expect(isDemoModeEnabled({ DEMO_MODE_ENABLED: "1" })).toBe(true);
    expect(() => isDemoModeEnabled({ DEMO_MODE_ENABLED: "yes" })).toThrow(
      /must be "true" or "false"/,
    );
  });

  it("extracts the database name and rejects URLs without one", () => {
    expect(databaseNameFromUrl(demoUrl)).toBe("tablehouse_demo");
    expect(
      databaseNameFromUrl(
        "postgresql://user:password@localhost:5432/tablehouse%20demo",
      ),
    ).toBe("tablehouse demo");
    expect(() =>
      databaseNameFromUrl("postgresql://user:password@localhost:5432"),
    ).toThrow(/does not contain a database name/);
  });

  it("uses a predictable default demo email", () => {
    expect(getDemoStaffEmail({})).toBe(DEFAULT_DEMO_STAFF_EMAIL);
    expect(
      getDemoStaffEmail({ DEMO_STAFF_EMAIL: "  DEMO@TABLEHOUSE.TEST " }),
    ).toBe("demo@tablehouse.test");
  });

  it("identifies only explicitly flagged demo staff", () => {
    expect(isDemoStaff({ isDemo: true })).toBe(true);
    expect(isDemoStaff({ isDemo: false })).toBe(false);
    expect(isDemoStaff({})).toBe(false);
  });
});

describe("demo database guard", () => {
  it("accepts a database name that matches case-insensitively", () => {
    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: demoUrl,
        DEMO_DATABASE_NAME: "TABLEHOUSE_DEMO",
      }),
    ).not.toThrow();
  });

  it("fails closed when the demo database name is missing", () => {
    expect(() =>
      assertDemoDatabase({ DATABASE_URL: demoUrl }),
    ).toThrow(/DEMO_DATABASE_NAME is not configured/);
  });

  it("fails closed when DATABASE_URL is missing or malformed", () => {
    expect(() =>
      assertDemoDatabase({ DEMO_DATABASE_NAME: "tablehouse_demo" }),
    ).toThrow(/DATABASE_URL is not configured/);

    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: "mysql://user:password@localhost:3306/tablehouse_demo",
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/not a valid PostgreSQL connection URL/);
  });

  it("refuses a database whose name does not match", () => {
    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: "postgresql://user:password@localhost:5432/tablehouse",
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/does not point to the configured demo database/);
  });

  it("requires both the switch and the matching database", () => {
    expect(() =>
      assertDemoModeReady({
        DATABASE_URL: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/Demo mode is disabled/);

    expect(() =>
      assertDemoModeReady({
        DATABASE_URL: "postgresql://user:password@localhost:5432/tablehouse",
        DEMO_DATABASE_NAME: "tablehouse_demo",
        DEMO_MODE_ENABLED: "true",
      }),
    ).toThrow(/does not point to the configured demo database/);

    expect(() =>
      assertDemoModeReady({
        DATABASE_URL: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
        DEMO_MODE_ENABLED: "true",
      }),
    ).not.toThrow();
  });

  it("checks the direct URL and ignores DATABASE_URL_POOLED", () => {
    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: demoUrl,
        DATABASE_URL_POOLED:
          "postgresql://user:password@pooled.example.com:5432/tablehouse",
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).not.toThrow();

    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: "postgresql://user:password@localhost:5432/tablehouse",
        DATABASE_URL_POOLED: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/does not point to the configured demo database/);
  });

  it("fails closed when only the pooled URL is configured", () => {
    expect(() =>
      assertDemoDatabase({
        DATABASE_URL_POOLED: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/DATABASE_URL is not configured/);
  });

  it("matches Prisma Postgres database names literally", () => {
    // Prisma Postgres names every database `postgres`, so this guard can only
    // confirm the configured name. A demo deployment still needs its own
    // database and project; isDemo and the reset guard remain the last line
    // of defence.
    expect(() =>
      assertDemoDatabase({
        DATABASE_URL:
          "postgresql://user:password@db.prisma.io:5432/postgres?sslmode=require",
        DEMO_DATABASE_NAME: "postgres",
      }),
    ).not.toThrow();

    expect(() =>
      assertDemoDatabase({
        DATABASE_URL:
          "postgresql://user:password@db.prisma.io:5432/postgres?sslmode=require",
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/does not point to the configured demo database/);
  });

  it("requires the configured demo schema when DEMO_DATABASE_SCHEMA is set", () => {
    const schemaUrl =
      "postgresql://user:password@db.prisma.io:5432/postgres?schema=tablehouse_demo&sslmode=require";

    expect(getDemoDatabaseSchema({ DEMO_DATABASE_SCHEMA: "  demo  " })).toBe(
      "demo",
    );

    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: schemaUrl,
        DEMO_DATABASE_NAME: "postgres",
        DEMO_DATABASE_SCHEMA: "tablehouse_demo",
      }),
    ).not.toThrow();

    expect(() =>
      assertDemoDatabase({
        DATABASE_URL:
          "postgresql://user:password@db.prisma.io:5432/postgres?schema=public&sslmode=require",
        DEMO_DATABASE_NAME: "postgres",
        DEMO_DATABASE_SCHEMA: "tablehouse_demo",
      }),
    ).toThrow(/does not use the configured demo schema/);

    expect(() =>
      assertDemoDatabase({
        DATABASE_URL:
          "postgresql://user:password@db.prisma.io:5432/postgres?sslmode=require",
        DEMO_DATABASE_NAME: "postgres",
        DEMO_DATABASE_SCHEMA: "tablehouse_demo",
      }),
    ).toThrow(/does not use the configured demo schema/);
  });

  it("requires the pooled URL to select the same demo schema", () => {
    const base = {
      DATABASE_URL:
        "postgresql://user:password@db.prisma.io:5432/postgres?schema=tablehouse_demo&sslmode=require",
      DEMO_DATABASE_NAME: "postgres",
      DEMO_DATABASE_SCHEMA: "tablehouse_demo",
    };

    expect(() =>
      assertDemoDatabase({
        ...base,
        DATABASE_URL_POOLED:
          "postgresql://user:password@pooler.prisma.io:5432/postgres?schema=tablehouse_demo&sslmode=require",
      }),
    ).not.toThrow();

    expect(() =>
      assertDemoDatabase({
        ...base,
        DATABASE_URL_POOLED:
          "postgresql://user:password@pooler.prisma.io:5432/postgres?sslmode=require",
      }),
    ).toThrow(/DATABASE_URL_POOLED does not use the configured demo schema/);
  });

  it("keeps the schema guard optional for a dedicated demo database", () => {
    expect(() =>
      assertDemoDatabase({
        DATABASE_URL: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).not.toThrow();
  });

  it("uses PREVIEW_DATABASE_URL in a Vercel Preview deployment", () => {
    const previewDemoUrl =
      "postgresql://preview:password@preview.example.com:5432/tablehouse_demo?sslmode=require";

    expect(() =>
      assertDemoDatabase({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL: previewDemoUrl,
        DATABASE_URL:
          "postgresql://user:password@prod.example.com:5432/tablehouse",
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).not.toThrow();
  });

  it("does not fall back to DATABASE_URL in Preview", () => {
    expect(() =>
      assertDemoDatabase({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_URL:
          "postgresql://preview:password@preview.example.com:5432/tablehouse?sslmode=require",
        DATABASE_URL: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/PREVIEW_DATABASE_URL does not point to the configured demo database/);
  });

  it("fails closed when PREVIEW_DATABASE_URL is missing", () => {
    expect(() =>
      assertDemoDatabase({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        DATABASE_URL: demoUrl,
        DEMO_DATABASE_NAME: "tablehouse_demo",
      }),
    ).toThrow(/PREVIEW_DATABASE_URL is not configured/);
  });
});
