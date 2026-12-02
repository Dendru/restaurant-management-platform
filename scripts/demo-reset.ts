/**
 * Restores the public demo database to its canonical state.
 *
 * Usage:
 *   npm run demo:reset:dry
 *   npm run demo:reset
 *
 * `npm run <script> -- --dry-run` is not reliable: npm 10 consumes its own
 * `--dry-run` flag even after `--`, so the script would never see it and would
 * perform a real reset. The dedicated `demo:reset:dry` script passes the flag
 * directly. Direct `tsx scripts/demo-reset.ts --dry-run` also works, and the
 * `npm_config_dry_run` fallback below keeps the old command safe.
 *
 * The command refuses to run unless Demo Mode is enabled and the direct
 * database URL (DATABASE_URL, or PREVIEW_DATABASE_URL in a Vercel Preview)
 * points at DEMO_DATABASE_NAME. It then checks the contents of the database
 * and refuses to clear anything that looks like a normal installation.
 *
 * A dry run only prints the plan; it never deletes rows and never starts the
 * seed. A real run delegates the deletion and re-seeding to
 * `prisma/seed.ts` with SEED_RESET_DEMO=true, so the CLI and the seed share a
 * single implementation of the canonical demo data.
 */
import "dotenv/config";
import { spawn } from "node:child_process";
import { createDirectPrismaClient } from "../src/lib/create-prisma-client";
import {
  assertDemoModeReady,
  getDemoDatabaseName,
  getDemoDatabaseSchema,
  getDemoStaffEmail,
} from "../src/server/auth/demo";
import {
  describeDemoResetPlan,
  evaluateDemoResetSafety,
} from "../src/server/demo/reset-guard";
import { isDemoResetDryRun } from "../src/server/demo/reset-args";

const args = new Set(process.argv.slice(2));
const help = args.has("--help") || args.has("-h");
// npm 10 parses a known flag such as `--dry-run` itself even after `--` and
// exports it to the script as npm_config_dry_run. The helper honours both.
const dryRun = isDemoResetDryRun([...args]);

function printHelp(): void {
  console.info(
    [
      "Usage:",
      "  npm run demo:reset:dry   Print what would be cleared and exit.",
      "  npm run demo:reset       Clear and restore the demo data.",
      "",
      "  --dry-run   Same as demo:reset:dry when passed directly to tsx.",
      "  --help      Show this message.",
      "",
      "The reset only runs when DEMO_MODE_ENABLED=true and the direct database",
      "URL (DATABASE_URL or PREVIEW_DATABASE_URL) points exactly at DEMO_DATABASE_NAME.",
    ].join("\n"),
  );
}

function runSeed(): Promise<void> {
  return new Promise((resolve, reject) => {
    const command = process.platform === "win32" ? "npm.cmd" : "npm";
    const child = spawn(command, ["run", "db:seed"], {
      stdio: "inherit",
      env: { ...process.env, SEED_RESET_DEMO: "true" },
      shell: process.platform === "win32",
    });

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`Demo seed exited with code ${code ?? "unknown"}.`));
    });
  });
}

async function main(): Promise<void> {
  if (help) {
    printHelp();
    return;
  }

  try {
    assertDemoModeReady();
  } catch (error) {
    console.error(
      `Demo reset refused: ${error instanceof Error ? error.message : "invalid demo configuration."}`,
    );
    process.exitCode = 1;
    return;
  }

  const prisma = createDirectPrismaClient();

  try {
    const [staff, reservations, customers, tables, zones] = await Promise.all([
      prisma.staffUser.findMany({
        select: { email: true, isDemo: true },
      }),
      prisma.reservation.count(),
      prisma.customer.count(),
      prisma.table.count(),
      prisma.zone.count(),
    ]);

    const plan = evaluateDemoResetSafety(
      {
        staff,
        counts: { reservations, customers, tables, zones },
      },
      getDemoStaffEmail(),
    );

    const demoSchema = getDemoDatabaseSchema();
    console.info(
      demoSchema
        ? `Demo database: ${getDemoDatabaseName()} (schema: ${demoSchema})`
        : `Demo database: ${getDemoDatabaseName()}`,
    );
    for (const line of describeDemoResetPlan(plan)) {
      console.info(line);
    }

    if (!plan.allowed) {
      process.exitCode = 1;
      return;
    }

    if (dryRun) {
      console.info("Dry run: no rows were deleted and the seed was not started.");
      return;
    }

    console.info("Starting the canonical demo seed…");
    await runSeed();
    console.info("Demo reset completed.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    "Demo reset failed:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
