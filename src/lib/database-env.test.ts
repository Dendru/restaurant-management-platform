import { describe, expect, it } from "vitest";
import {
  DATABASE_URL_NAME,
  DATABASE_URL_POOLED_NAME,
  getDatabaseTarget,
  getDirectDatabaseUrlName,
  getPooledDatabaseUrlName,
  isPreviewDeployment,
  isVercelDeployment,
  PREVIEW_DATABASE_URL_NAME,
  PREVIEW_DATABASE_URL_POOLED_NAME,
  readDatabaseName,
  readDatabaseSchema,
} from "@/lib/database-env";

describe("database environment selection", () => {
  it("uses the regular database variables outside Vercel", () => {
    expect(getDatabaseTarget({})).toBe("local");
    expect(getDirectDatabaseUrlName({})).toBe(DATABASE_URL_NAME);
    expect(getPooledDatabaseUrlName({})).toBe(DATABASE_URL_POOLED_NAME);
  });

  it("uses the regular database variables for Production", () => {
    const source = { VERCEL: "1", VERCEL_ENV: "production" };

    expect(getDatabaseTarget(source)).toBe("production");
    expect(getDirectDatabaseUrlName(source)).toBe(DATABASE_URL_NAME);
    expect(getPooledDatabaseUrlName(source)).toBe(DATABASE_URL_POOLED_NAME);
  });

  it("uses the Preview variables for Preview deployments", () => {
    const source = { VERCEL: "1", VERCEL_ENV: "preview" };

    expect(getDatabaseTarget(source)).toBe("preview");
    expect(isPreviewDeployment(source)).toBe(true);
    expect(getDirectDatabaseUrlName(source)).toBe(PREVIEW_DATABASE_URL_NAME);
    expect(getPooledDatabaseUrlName(source)).toBe(
      PREVIEW_DATABASE_URL_POOLED_NAME,
    );
  });

  it("treats Vercel development and local runs as the local target", () => {
    expect(
      getDatabaseTarget({ VERCEL: "1", VERCEL_ENV: "development" }),
    ).toBe("local");
    expect(getDatabaseTarget({ VERCEL_ENV: "development" })).toBe("local");
  });

  it("trims values before selecting a target", () => {
    expect(
      getDatabaseTarget({ VERCEL: " 1 ", VERCEL_ENV: " preview " }),
    ).toBe("preview");
  });

  it("fails closed when VERCEL is set without VERCEL_ENV", () => {
    expect(() => getDatabaseTarget({ VERCEL: "1" })).toThrow(
      /VERCEL_ENV is not available/,
    );
    expect(isVercelDeployment({ VERCEL: "1" })).toBe(true);
  });

  it("fails closed for an unknown VERCEL_ENV on Vercel", () => {
    expect(() =>
      getDatabaseTarget({ VERCEL: "1", VERCEL_ENV: "staging" }),
    ).toThrow(/unsupported value/);
  });

  it("does not fail on an unknown VERCEL_ENV outside Vercel", () => {
    expect(getDatabaseTarget({ VERCEL_ENV: "staging" })).toBe("local");
  });
});

describe("database URL inspection", () => {
  it("reads the database name without echoing the URL", () => {
    expect(
      readDatabaseName(
        "postgresql://user:password@localhost:5432/tablehouse_demo",
      ),
    ).toBe("tablehouse_demo");
    expect(
      readDatabaseName(
        "postgresql://user:password@localhost:5432/tablehouse%20demo",
      ),
    ).toBe("tablehouse demo");
    expect(
      readDatabaseName("postgresql://user:password@localhost:5432"),
    ).toBeUndefined();
    expect(readDatabaseName("not a url")).toBeUndefined();
  });

  it("reads the schema and defaults to public", () => {
    expect(
      readDatabaseSchema(
        "postgresql://user:password@localhost:5432/postgres?schema=tablehouse_demo",
      ),
    ).toBe("tablehouse_demo");
    expect(
      readDatabaseSchema(
        "postgresql://user:password@localhost:5432/postgres?schema=public",
      ),
    ).toBe("public");
    expect(
      readDatabaseSchema("postgresql://user:password@localhost:5432/postgres"),
    ).toBe("public");
    expect(readDatabaseSchema("not a url")).toBe("public");
  });
});
