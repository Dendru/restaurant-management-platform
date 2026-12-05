import {
  getDatabaseUrl,
  getRuntimeDatabaseUrl,
  readBooleanEnv,
  readEnv,
} from "@/lib/env";
import {
  getDirectDatabaseUrlName,
  getPooledDatabaseUrlName,
  readDatabaseName,
  readDatabaseSchema,
} from "@/lib/database-env";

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

/**
 * Optional schema guard for deployments that share one PostgreSQL database
 * (for example the Preview database) and isolate the demo in its own schema.
 * When set, the direct URL must select exactly that schema.
 */
export function getDemoDatabaseSchema(
  source: DemoEnvSource = process.env,
): string | undefined {
  return readEnv("DEMO_DATABASE_SCHEMA", source);
}

export function getDemoStaffEmail(
  source: DemoEnvSource = process.env,
): string {
  return (
    readEnv("DEMO_STAFF_EMAIL", source) ?? DEFAULT_DEMO_STAFF_EMAIL
  ).toLowerCase();
}

/**
 * Password for the configured demo account. It is only read on the server and
 * never sent to the browser. Values outside the documented length are treated
 * as absent so a malformed deployment fails closed instead of exposing a weak
 * shortcut into the demo.
 */
export function getDemoStaffPassword(
  source: DemoEnvSource = process.env,
): string | undefined {
  const password = readEnv("DEMO_STAFF_PASSWORD", source);

  if (!password || password.length < 16 || password.length > 128) {
    return undefined;
  }

  return password;
}

/**
 * Whether the login page may offer the one-click demo entry. This only reports
 * configuration availability; it never returns the password or the database
 * details. Any malformed or incomplete demo setup disables the shortcut.
 */
export function isDemoLoginAvailable(
  source: DemoEnvSource = process.env,
): boolean {
  try {
    if (!isDemoModeEnabled(source)) return false;
    if (!getDemoStaffPassword(source)) return false;
    assertDemoModeReady(source);
    return true;
  } catch {
    return false;
  }
}

export function databaseNameFromUrl(databaseUrl: string): string {
  const name = readDatabaseName(databaseUrl);

  if (!name) {
    throw new Error("The database URL does not contain a database name.");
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

  const directDatabaseUrlName = getDirectDatabaseUrlName(source);

  if (!readEnv(directDatabaseUrlName, source)) {
    throw new Error(`${directDatabaseUrlName} is not configured.`);
  }

  let actual: string;

  try {
    actual = databaseNameFromUrl(getDatabaseUrl(source));
  } catch {
    throw new Error(
      `${directDatabaseUrlName} is not a valid PostgreSQL connection URL.`,
    );
  }

  if (actual.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(
      `Refusing demo mode: ${directDatabaseUrlName} does not point to the configured demo database "${expected}".`,
    );
  }

  const expectedSchema = getDemoDatabaseSchema(source);

  if (expectedSchema) {
    const actualSchema = readDatabaseSchema(getDatabaseUrl(source));

    if (actualSchema !== expectedSchema) {
      throw new Error(
        `Refusing demo mode: ${directDatabaseUrlName} does not use the configured demo schema "${expectedSchema}".`,
      );
    }

    // Application traffic reads the pooled URL when one is configured. It must
    // select the same schema, otherwise the guard would pass while queries hit
    // the default `public` schema.
    const pooledDatabaseUrlName = getPooledDatabaseUrlName(source);

    if (
      readEnv(pooledDatabaseUrlName, source) &&
      readDatabaseSchema(getRuntimeDatabaseUrl(source)) !== expectedSchema
    ) {
      throw new Error(
        `Refusing demo mode: ${pooledDatabaseUrlName} does not use the configured demo schema "${expectedSchema}".`,
      );
    }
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
