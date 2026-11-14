/**
 * Extracts a database error code from Prisma errors and from driver adapter
 * errors. Prisma 7 with `@prisma/adapter-pg` can surface serialization failures
 * as `DriverAdapterError` wrappers whose original PostgreSQL code lives in
 * `cause`, so checking only `error.code` misses them.
 */
export function databaseErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;

  if ("code" in error && typeof error.code === "string") {
    return error.code;
  }

  if ("cause" in error) {
    const cause = (error as { cause?: unknown }).cause;
    if (typeof cause === "object" && cause !== null) {
      if ("originalCode" in cause && typeof cause.originalCode === "string") {
        return cause.originalCode;
      }
      if ("kind" in cause && cause.kind === "TransactionWriteConflict") {
        return "40001";
      }
    }
  }

  return undefined;
}

/**
 * Serializable transactions can fail with a serialization failure or a
 * deadlock. Both are safe to retry because the whole transaction was rolled
 * back. `P2034` is Prisma's mapped form; `40001`/`40P01` are the raw
 * PostgreSQL codes.
 */
export function isRetryableTransactionError(error: unknown): boolean {
  return ["P2034", "40001", "40P01"].includes(databaseErrorCode(error) ?? "");
}