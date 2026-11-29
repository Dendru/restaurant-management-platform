import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (testDatabaseUrl) {
  const testDatabase = new URL(testDatabaseUrl);
  const databaseName = decodeURIComponent(
    testDatabase.pathname.slice(1),
  ).toLowerCase();

  if (
    !/^postgres(?:ql)?:$/.test(testDatabase.protocol) ||
    databaseName !== "tablehouse_test"
  ) {
    throw new Error(
      "TEST_DATABASE_URL must point specifically to the PostgreSQL database tablehouse_test.",
    );
  }
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "tests/**/*.test.{ts,tsx}"],
    // Database tests must opt in to an isolated PostgreSQL database.
    // Vercel-related variables are cleared explicitly: a developer may have
    // pulled Preview environment variables into `.env`, and tests must never
    // fall back to a cloud database through the pooled or Preview URLs.
    env: {
      ...(testDatabaseUrl ? { DATABASE_URL: testDatabaseUrl } : {}),
      VERCEL: "",
      VERCEL_ENV: "",
      DATABASE_URL_POOLED: "",
      PREVIEW_DATABASE_URL: "",
      PREVIEW_DATABASE_URL_POOLED: "",
    },
  },
});
