import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const testDatabaseUrl = env("TEST_DATABASE_URL");
const testDatabase = new URL(testDatabaseUrl);
const databaseName = decodeURIComponent(
  testDatabase.pathname.slice(1),
).toLowerCase();

if (
  !/^postgres(?:ql)?:$/.test(testDatabase.protocol) ||
  databaseName !== "tablehouse_test"
) {
  throw new Error(
    "Prisma test migrations require TEST_DATABASE_URL for tablehouse_test.",
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: testDatabaseUrl,
  },
});
