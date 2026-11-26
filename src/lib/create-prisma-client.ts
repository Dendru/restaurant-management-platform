import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { getDatabaseUrl } from "./env";

export function createPrismaClient(): PrismaClient {
  const connectionString = getDatabaseUrl();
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
