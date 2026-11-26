import { getDatabaseUrl, readBooleanEnv, readEnv } from "@/lib/env";

type DemoEnvSource = Record<string, string | undefined>;

export const DEFAULT_DEMO_STAFF_EMAIL = "demo@tablehouse.test";

/**
 * Demo access is opt-in. Every check is fail-closed: an unset or malformed
 * switch disables demo mode instead of enabling it.
 */
export function isDemoModeEnabled(
  source: DemoEnvSource = process.env,
): boolean {
  return readBooleanEnv("DEMO_MODE_ENABLED", source, false);
}

export function getDemoDatabaseName(
  source: DemoEnvSource = process.env,
): string | undefined {
  return readEnv("DEMO_DATABASE_NAME", source);
}

export function getDemoStaffEmail(
  source: DemoEnvSource = process.env,
): string {
  return (
    readEnv("DEMO_STAFF_EMAIL", source) ?? DEFAULT_DEMO_STAFF_EMAIL
  ).toLowerCase();
}

export function databaseNameFromUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  const name = decodeURIComponent(url.pathname.replace(/^\/+/, ""));

  if (!name) {
    throw new Error("DATABASE_URL does not contain a database name.");
  }

  return name;
}

/**
 * Refuses to treat a database as the demo database unless its name matches
 * DEMO_DATABASE_NAME. This is the last line of defence against accidentally
 * enabling demo mode, or running a destructive reset, against production data.
 */
export function assertDemoDatabase(
  source: DemoEnvSource = process.env,
): void {
  const expected = getDemoDatabaseName(source);

  if (!expected) {
    throw new Error("DEMO_DATABASE_NAME is not configured.");
  }

  if (!readEnv("DATABASE_URL", source)) {
    throw new Error("DATABASE_URL is not configured.");
  }

  let actual: string;

  try {
    actual = databaseNameFromUrl(getDatabaseUrl(source));
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL connection URL.");
  }

  if (actual.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(
      `Refusing demo mode: DATABASE_URL does not point to the configured demo database "${expected}".`,
    );
  }
}

export function assertDemoModeReady(
  source: DemoEnvSource = process.env,
): void {
  if (!isDemoModeEnabled(source)) {
    throw new Error("Demo mode is disabled.");
  }

  assertDemoDatabase(source);
}

export function isDemoStaff(staff: { isDemo?: boolean }): boolean {
  return staff.isDemo === true;
}
