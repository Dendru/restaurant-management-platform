/**
 * Central runtime configuration checks.
 *
 * Every required variable is read through this module so that a missing or
 * malformed value fails fast with a clear message. Error messages only name
 * the variable and the expected shape: values (passwords, connection strings,
 * signing secrets) are never included in errors or logs.
 */

type EnvSource = Record<string, string | undefined>;

const POSTGRES_PROTOCOLS = new Set(["postgres:", "postgresql:"]);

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

export function requireEnv(name: string, source: EnvSource = process.env): string {
  const value = readEnv(name, source);

  if (!value) {
    throw new Error(
      `${name} is not configured. Copy .env.example to .env and fill in the required value.`,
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

function assertPostgresUrl(name: string, value: string): void {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
  }

  if (
    !POSTGRES_PROTOCOLS.has(url.protocol) ||
    url.hostname.length === 0 ||
    url.pathname.length <= 1
  ) {
    throw new Error(
      `${name} must be a valid PostgreSQL connection URL (postgresql://user:password@host:port/database).`,
    );
  }
}

export function getDatabaseUrl(source: EnvSource = process.env): string {
  const value = requireEnv("DATABASE_URL", source);
  assertPostgresUrl("DATABASE_URL", value);
  return value;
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

  try {
    getDatabaseUrl(source);
  } catch (error) {
    issues.push(error instanceof Error ? error.message : "DATABASE_URL is invalid.");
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
    } else {
      try {
        const actualDatabase = decodeURIComponent(
          new URL(getDatabaseUrl(source)).pathname.slice(1),
        );

        if (
          actualDatabase.toLowerCase() !== expectedDatabase.toLowerCase()
        ) {
          issues.push(
            "DEMO_DATABASE_NAME must match the database in DATABASE_URL when demo mode is enabled.",
          );
        }
      } catch {
        // getDatabaseUrl already reported an invalid or missing DATABASE_URL.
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
