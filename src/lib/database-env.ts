/**
 * Chooses which database variables belong to the current deployment.
 *
 * Vercel exposes `VERCEL_ENV` ("production", "preview" or "development") both
 * at build time and at runtime. Tablehouse keeps Production and Preview on
 * separate Prisma Postgres databases, so the variable names are derived from
 * that value instead of guessing from connection strings.
 *
 * This module deliberately has no imports: `prisma.config.ts` loads it outside
 * the Next.js build through Prisma's own config loader.
 */

export type EnvSource = Record<string, string | undefined>;

export type DatabaseTarget = "production" | "preview" | "local";

export const VERCEL_ENV_NAME = "VERCEL_ENV" as const;
export const DATABASE_URL_NAME = "DATABASE_URL" as const;
export const DATABASE_URL_POOLED_NAME = "DATABASE_URL_POOLED" as const;
export const PREVIEW_DATABASE_URL_NAME = "PREVIEW_DATABASE_URL" as const;
export const PREVIEW_DATABASE_URL_POOLED_NAME =
  "PREVIEW_DATABASE_URL_POOLED" as const;

function readValue(
  source: EnvSource,
  name: string,
): string | undefined {
  const value = source[name]?.trim();
  return value ? value : undefined;
}

export function isVercelDeployment(
  source: EnvSource = process.env,
): boolean {
  return readValue(source, "VERCEL") === "1";
}

/**
 * Resolves the deployment target. A Vercel process without a usable
 * `VERCEL_ENV` fails closed instead of silently using the Production
 * variables in a Preview deployment.
 */
export function getDatabaseTarget(
  source: EnvSource = process.env,
): DatabaseTarget {
  const vercelEnv = readValue(source, VERCEL_ENV_NAME);

  if (isVercelDeployment(source)) {
    if (!vercelEnv) {
      throw new Error(
        "VERCEL_ENV is not available. Enable System Environment Variables in the Vercel project settings so Tablehouse can choose the Production or Preview database.",
      );
    }

    if (
      vercelEnv !== "production" &&
      vercelEnv !== "preview" &&
      vercelEnv !== "development"
    ) {
      throw new Error(
        'VERCEL_ENV has an unsupported value. Expected "production", "preview" or "development".',
      );
    }
  }

  if (vercelEnv === "preview") {
    return "preview";
  }

  if (vercelEnv === "production") {
    return "production";
  }

  return "local";
}

export function isPreviewDeployment(
  source: EnvSource = process.env,
): boolean {
  return getDatabaseTarget(source) === "preview";
}

/**
 * Database name from a PostgreSQL URL. Returns `undefined` for a malformed URL
 * or a URL without a path, so callers can fail closed without echoing the
 * connection string.
 */
export function readDatabaseName(databaseUrl: string): string | undefined {
  try {
    const name = decodeURIComponent(
      new URL(databaseUrl).pathname.replace(/^\/+/, ""),
    );
    return name || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Schema selected by the `schema` query parameter. PostgreSQL defaults to
 * `public`, which is also what Prisma uses when the parameter is absent.
 */
export function readDatabaseSchema(databaseUrl: string): string {
  try {
    return new URL(databaseUrl).searchParams.get("schema")?.trim() || "public";
  } catch {
    return "public";
  }
}

/** Direct URL: Prisma CLI, migrations, seed, demo reset and the demo guard. */
export function getDirectDatabaseUrlName(
  source: EnvSource = process.env,
): typeof DATABASE_URL_NAME | typeof PREVIEW_DATABASE_URL_NAME {
  return getDatabaseTarget(source) === "preview"
    ? PREVIEW_DATABASE_URL_NAME
    : DATABASE_URL_NAME;
}

/** Pooled URL: application traffic only. */
export function getPooledDatabaseUrlName(
  source: EnvSource = process.env,
): typeof DATABASE_URL_POOLED_NAME | typeof PREVIEW_DATABASE_URL_POOLED_NAME {
  return getDatabaseTarget(source) === "preview"
    ? PREVIEW_DATABASE_URL_POOLED_NAME
    : DATABASE_URL_POOLED_NAME;
}
