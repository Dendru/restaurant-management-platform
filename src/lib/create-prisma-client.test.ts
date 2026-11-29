import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  adapterConstructorArgs: [] as unknown[][],
  clientConstructorArgs: [] as unknown[],
}));

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: class {
    constructor(...args: unknown[]) {
      mocks.adapterConstructorArgs.push(args);
    }
  },
}));

vi.mock("../generated/prisma/client", () => ({
  PrismaClient: class {
    constructor(options: unknown) {
      mocks.clientConstructorArgs.push(options);
    }
  },
}));

import {
  createDirectPrismaClient,
  createPrismaClient,
} from "@/lib/create-prisma-client";

const directUrl =
  "postgresql://user:password@localhost:5432/tablehouse?schema=public";
const pooledUrl =
  "postgresql://user:password@pooled.example.com:5432/tablehouse?sslmode=require";
const previewDirectUrl =
  "postgresql://preview:password@preview.example.com:5432/tablehouse_preview?sslmode=require";
const previewPooledUrl =
  "postgresql://preview:password@pooled.preview.example.com:5432/?sslmode=require";

function adapterOptions(): Record<string, unknown> {
  expect(mocks.adapterConstructorArgs).toHaveLength(1);
  return mocks.adapterConstructorArgs[0][0] as Record<string, unknown>;
}

function adapterSchema(): unknown {
  expect(mocks.adapterConstructorArgs).toHaveLength(1);
  return mocks.adapterConstructorArgs[0][1];
}

beforeEach(() => {
  mocks.adapterConstructorArgs.length = 0;
  mocks.clientConstructorArgs.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Prisma client factories", () => {
  it("uses the pooled URL for the runtime client", () => {
    vi.stubEnv("DATABASE_URL", directUrl);
    vi.stubEnv("DATABASE_URL_POOLED", pooledUrl);

    createPrismaClient();

    expect(adapterOptions()).toMatchObject({ connectionString: pooledUrl });
    expect(mocks.clientConstructorArgs).toHaveLength(1);
  });

  it("falls back to the direct URL when no pooled URL is configured", () => {
    vi.stubEnv("DATABASE_URL", directUrl);
    vi.stubEnv("DATABASE_URL_POOLED", "");

    createPrismaClient();

    expect(adapterOptions()).toMatchObject({ connectionString: directUrl });
  });

  it("uses the direct URL for seed and reset clients", () => {
    vi.stubEnv("DATABASE_URL", directUrl);
    vi.stubEnv("DATABASE_URL_POOLED", pooledUrl);

    createDirectPrismaClient();

    expect(adapterOptions()).toMatchObject({ connectionString: directUrl });
    expect(mocks.clientConstructorArgs).toHaveLength(1);
  });

  it("forwards the schema query parameter to the pg adapter", () => {
    vi.stubEnv("DATABASE_URL", directUrl);
    vi.stubEnv("DATABASE_URL_POOLED", "");

    createDirectPrismaClient();

    expect(adapterSchema()).toEqual({ schema: "public" });
  });

  it("omits the schema option when the URL does not set one", () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://user:password@localhost:5432/tablehouse",
    );
    vi.stubEnv("DATABASE_URL_POOLED", "");

    createDirectPrismaClient();

    expect(adapterSchema()).toBeUndefined();
  });

  it("uses the Preview pooled URL for the runtime client", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("DATABASE_URL", directUrl);
    vi.stubEnv("DATABASE_URL_POOLED", pooledUrl);
    vi.stubEnv("PREVIEW_DATABASE_URL", previewDirectUrl);
    vi.stubEnv("PREVIEW_DATABASE_URL_POOLED", previewPooledUrl);

    createPrismaClient();

    expect(adapterOptions()).toMatchObject({
      connectionString: previewPooledUrl,
    });
    expect(mocks.clientConstructorArgs).toHaveLength(1);
  });

  it("uses the Preview direct URL for seed and reset clients", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("DATABASE_URL", directUrl);
    vi.stubEnv("DATABASE_URL_POOLED", pooledUrl);
    vi.stubEnv("PREVIEW_DATABASE_URL", previewDirectUrl);
    vi.stubEnv("PREVIEW_DATABASE_URL_POOLED", previewPooledUrl);

    createDirectPrismaClient();

    expect(adapterOptions()).toMatchObject({
      connectionString: previewDirectUrl,
    });
  });

  it("fails closed in Preview when the Preview pooled URL is missing", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("PREVIEW_DATABASE_URL", previewDirectUrl);
    vi.stubEnv("PREVIEW_DATABASE_URL_POOLED", "");

    expect(() => createPrismaClient()).toThrow(
      /PREVIEW_DATABASE_URL_POOLED is not configured/,
    );
    expect(mocks.adapterConstructorArgs).toHaveLength(0);
  });
});
