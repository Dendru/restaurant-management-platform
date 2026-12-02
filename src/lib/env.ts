/**
 * Central runtime configuration checks.
 *
 * Every required variable is read through this module so that a missing or
 * malformed value fails fast with a clear message. Error messages only name
 * the variable and the expected shape: values (passwords, connection strings,
 * signing secrets) are never included in errors or logs.
 */

import {
  getDatabaseTarget,
  getDirectDatabaseUrlName,
  getPooledDatabaseUrlName,
  readDatabaseName,
  readDatabaseSchema,
  type DatabaseTarget,
  type EnvSource,
} from "./database-env";

const POSTGRES_PROTOCOLS = new Set(["postgres:", "postgresql:"]);

const PREVIEW_DIRECT_HINT =
  "Set it in the Vercel project's Preview environment variables; Preview never falls back to DATABASE_URL.";
const PREVIEW_POOLED_HINT =
  "Set it in the Vercel project's Preview environment variables; Preview never falls back to DATABASE_URL_POOLED.";

export const SESSION_SECRET_MIN_LENGTH = 32;

/**
 * Values shipped in `.env.example` and similar templates. They are convenient
 * for local setup but must never protect real sessions: a deployment that
 * copies the example unchanged would otherwise run with a publicly known
 * signing key.
 */
const PLACEHOLDER_SESSION_SECRETS = new Set([
  "replace-with-a-random-secret-of-at-least-32-characters",
]);

function isProduction(source: EnvSource): boolean {
  return (source.NODE_ENV ?? process.env.NODE_ENV) === "production";
}

export function readEnv(
  name: string,
  source: EnvSource = process.env,
): string | undefined {
  const value = source[name]?.trim();
  return value ? value : undefined;
}

export function requireEnv(
  name: string,
  source: EnvSource = process.env,
  hint?: string,
): string {
  const value = readEnv(name, source);

  if (!value) {
    throw new Error(
      `${name} is not configured.${hint ? ` ${hint}` : " Copy .env.example to .env and fill in the required value."}`,
    );
  }

  return value;
}

/**
 * Parses a boolean environment switch. Only explicit "true"/"1" and
 * "false"/"0" are accepted so a typo cannot silently enable a security
 * sensitive mode such as demo access.
 */
export function readBooleanEnv(
  name: string,
  source: EnvSource = process.env,
  fallback = false,
): boolean {
  const raw = source[name]?.trim().toLowerCase();

  if (!raw) return fallback;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;

  throw new Error(`${name} must be "true" or "false".`);
}

interface PostgresUrlOptions {
  /**
   * Pooled Prisma Postgres URLs may omit the database path entirely, for
   * example `postgres://user:password@pooled.db.prisma.io:5432/?sslmode=require`.
   * Direct URLs must still name a database.
   */
  allowEmptyDatabase?: boolean;
}

function assertPostgresUrl(
  name: string,
  value: string,
  options: PostgresUrlOptions = {},
): void {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
  }

  const expectedShape = options.allowEmptyDatabase
    ? "postgresql://user:password@host:port[/database]"
    : "postgresql://user:password@host:port/database";

  if (
    !POSTGRES_PROTOCOLS.has(url.protocol) ||
    url.hostname.length === 0 ||
    (!options.allowEmptyDatabase && url.pathname.length <= 1)
  ) {
    throw new Error(
      `${name} must be a valid PostgreSQL connection URL (${expectedShape}).`,
    );
  }
}

/**
 * Direct PostgreSQL URL used by Prisma CLI commands, migrations, the seed, the
 * demo reset and the demo database guard. In a Vercel Preview deployment this
 * is `PREVIEW_DATABASE_URL`; everywhere else it is `DATABASE_URL`.
 */
export function getDatabaseUrl(source: EnvSource = process.env): string {
  const target = getDatabaseTarget(source);
  const name = getDirectDatabaseUrlName(source);
  const value = requireEnv(
    name,
    source,
    target === "preview" ? PREVIEW_DIRECT_HINT : undefined,
  );

  assertPostgresUrl(name, value);
  return value;
}

/**
 * Connection string for application traffic.
 *
 * Production and local development prefer `DATABASE_URL_POOLED` and keep the
 * single-URL fallback to the direct URL. A Vercel Preview deployment must use
 * `PREVIEW_DATABASE_URL_POOLED` and never falls back to the Production
 * variables. A pooled URL may legitimately have no database path.
 */
export function getRuntimeDatabaseUrl(
  source: EnvSource = process.env,
): string {
  const target = getDatabaseTarget(source);
  const pooledName = getPooledDatabaseUrlName(source);

  if (target === "preview") {
    const pooled = requireEnv(pooledName, source, PREVIEW_POOLED_HINT);
    assertPostgresUrl(pooledName, pooled, { allowEmptyDatabase: true });
    return pooled;
  }

  const pooled = readEnv(pooledName, source);

  if (!pooled) {
    return getDatabaseUrl(source);
  }

  assertPostgresUrl(pooledName, pooled, {
    allowEmptyDatabase: true,
  });

  return pooled;
}

export function getSessionSecret(source: EnvSource = process.env): string {
  const value = requireEnv("SESSION_SECRET", source);

  if (value.length < SESSION_SECRET_MIN_LENGTH) {
    throw new Error(
      `SESSION_SECRET must contain at least ${SESSION_SECRET_MIN_LENGTH} characters.`,
    );
  }

  if (isProduction(source) && PLACEHOLDER_SESSION_SECRETS.has(value)) {
    throw new Error(
      "SESSION_SECRET still contains the example placeholder; generate a unique random value before running in production.",
    );
  }

  return value;
}

/**
 * Lists configuration problems without exposing the configured values.
 * Used at server startup and safe to include in logs/CI output.
 */
export function collectEnvIssues(source: EnvSource = process.env): string[] {
  const issues: string[] = [];

  let target: DatabaseTarget | undefined;

  try {
    target = getDatabaseTarget(source);
  } catch (error) {
    issues.push(
      error instanceof Error ? error.message : "VERCEL_ENV is invalid.",
    );
  }

  if (target) {
    try {
      getDatabaseUrl(source);
    } catch (error) {
      issues.push(
        error instanceof Error
          ? error.message
          : "The direct database URL is invalid.",
      );
    }

    // The pooled URL is optional in Production and local development, where
    // the direct URL is the fallback. A Preview deployment must define it:
    // falling back to a Production pooled URL would be a cross-environment
    // connection.
    const pooledName = getPooledDatabaseUrlName(source);
    const pooledDatabaseUrl = readEnv(pooledName, source);

    if (target === "preview" && !pooledDatabaseUrl) {
      issues.push(`${pooledName} is not configured. ${PREVIEW_POOLED_HINT}`);
    } else if (pooledDatabaseUrl) {
      try {
        assertPostgresUrl(pooledName, pooledDatabaseUrl, {
          allowEmptyDatabase: true,
        });
      } catch (error) {
        issues.push(
          error instanceof Error ? error.message : `${pooledName} is invalid.`,
        );
      }
    }
  }

  try {
    getSessionSecret(source);
  } catch (error) {
    issues.push(error instanceof Error ? error.message : "SESSION_SECRET is invalid.");
  }

  const proxyHops = source.TRUSTED_PROXY_HOPS?.trim();
  if (proxyHops) {
    const parsed = Number(proxyHops);
    if (!Number.isInteger(parsed) || parsed < 0) {
      issues.push("TRUSTED_PROXY_HOPS must be a non-negative integer when set.");
    }
  }

  const pendingHold = source.PENDING_HOLD_MINUTES?.trim();
  if (pendingHold) {
    const minutes = Number(pendingHold);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10_080) {
      issues.push(
        "PENDING_HOLD_MINUTES must be an integer between 1 and 10080.",
      );
    }
  }

  let demoEnabled = false;
  try {
    demoEnabled = readBooleanEnv("DEMO_MODE_ENABLED", source);
  } catch (error) {
    issues.push(
      error instanceof Error
        ? error.message
        : "DEMO_MODE_ENABLED must be \"true\" or \"false\".",
    );
  }

  if (demoEnabled) {
    const expectedDatabase = readEnv("DEMO_DATABASE_NAME", source);

    if (!expectedDatabase) {
      issues.push(
        "DEMO_DATABASE_NAME must be set when DEMO_MODE_ENABLED=true.",
      );
    } else if (target) {
      try {
        // Demo mode deliberately inspects the direct URL. On Vercel the pooled
        // URL may omit the database path, and the guard must compare the same
        // value that Prisma CLI and the reset script use.
        const directDatabaseUrl = getDatabaseUrl(source);
        const actualDatabase = readDatabaseName(directDatabaseUrl);

        if (
          !actualDatabase ||
          actualDatabase.toLowerCase() !== expectedDatabase.toLowerCase()
        ) {
          issues.push(
            `DEMO_DATABASE_NAME must match the database in ${getDirectDatabaseUrlName(source)} when demo mode is enabled.`,
          );
        }

        // Optional second guard for demo deployments that share a PostgreSQL
        // database but isolate the demo in a dedicated schema (for example the
        // Preview database). Without it, every Prisma Postgres database named
        // `postgres` would look identical to the demo guard.
        const expectedSchema = readEnv("DEMO_DATABASE_SCHEMA", source);

        if (expectedSchema) {
          if (readDatabaseSchema(directDatabaseUrl) !== expectedSchema) {
            issues.push(
              `DEMO_DATABASE_SCHEMA must match the schema in ${getDirectDatabaseUrlName(source)} when demo mode is enabled.`,
            );
          }

          // The running application reads the pooled URL when one is
          // configured. If that URL lost ?schema=, every runtime query would
          // silently fall back to `public` while the direct guard passed.
          if (readEnv(getPooledDatabaseUrlName(source), source)) {
            const runtimeDatabaseUrl = getRuntimeDatabaseUrl(source);

            if (readDatabaseSchema(runtimeDatabaseUrl) !== expectedSchema) {
              issues.push(
                `DEMO_DATABASE_SCHEMA must match the schema in ${getPooledDatabaseUrlName(source)} when demo mode is enabled.`,
              );
            }
          }
        }
      } catch {
        // getDatabaseUrl already reported an invalid or missing direct URL.
      }
    }

    const demoEmail = readEnv("DEMO_STAFF_EMAIL", source);
    if (demoEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(demoEmail)) {
      issues.push("DEMO_STAFF_EMAIL must be a valid email address.");
    }

    const demoPassword = readEnv("DEMO_STAFF_PASSWORD", source);
    if (
      demoPassword &&
      (demoPassword.length < 16 || demoPassword.length > 128)
    ) {
      issues.push(
        "DEMO_STAFF_PASSWORD must contain between 16 and 128 characters.",
      );
    }
  }

  return issues;
}

export function assertServerEnv(source: EnvSource = process.env): void {
  const issues = collectEnvIssues(source);

  if (issues.length > 0) {
    throw new Error(
      ["Invalid server environment configuration:", ...issues.map((issue) => `- ${issue}`)].join(
        "\n",
      ),
    );
  }
}
