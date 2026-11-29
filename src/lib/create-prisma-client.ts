import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { getDatabaseUrl, getRuntimeDatabaseUrl } from "./env";

function createClient(connectionString: string): PrismaClient {
  // Prisma's pg adapter does not read the `schema` query parameter itself.
  // Forward it explicitly so a URL such as `?schema=public` (and isolated test
  // schemas) behaves the same way for the app, the seed and the reset script.
  const schema =
    new URL(connectionString).searchParams.get("schema")?.trim() || undefined;

  const adapter = new PrismaPg(
    {
      connectionString,
      max: 10,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 300_000,
    },
    schema ? { schema } : undefined,
  );

  return new PrismaClient({ adapter });
}

/**
 * Client for application traffic.
 *
 * Uses the pooled endpoint for the current deployment: `DATABASE_URL_POOLED`
 * in Production and local development, `PREVIEW_DATABASE_URL_POOLED` in a
 * Vercel Preview. Production and local keep the single-URL fallback to the
 * direct URL; Preview fails instead of falling back to Production.
 */
export function createPrismaClient(): PrismaClient {
  return createClient(getRuntimeDatabaseUrl());
}

/**
 * Client for operations that must bypass the connection pool: migrations,
 * seeding and the demo reset. These commands always use the direct URL for the
 * current deployment (`DATABASE_URL` or `PREVIEW_DATABASE_URL`), even when the
 * runtime is configured with a pooled URL.
 */
export function createDirectPrismaClient(): PrismaClient {
  return createClient(getDatabaseUrl());
}
