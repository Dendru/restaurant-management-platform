import { describe, expect, it } from "vitest";
import {
  databaseErrorCode,
  isRetryableTransactionError,
} from "@/server/services/prisma-errors";

describe("database error helpers", () => {
  it("reads plain Prisma error codes", () => {
    expect(databaseErrorCode({ code: "P2002" })).toBe("P2002");
    expect(isRetryableTransactionError({ code: "P2034" })).toBe(true);
    expect(isRetryableTransactionError({ code: "P2002" })).toBe(false);
  });

  it("reads PostgreSQL codes wrapped by the driver adapter", () => {
    const conflict = {
      name: "DriverAdapterError",
      cause: {
        kind: "TransactionWriteConflict",
        originalCode: "40001",
      },
    };

    expect(databaseErrorCode(conflict)).toBe("40001");
    expect(isRetryableTransactionError(conflict)).toBe(true);
    expect(
      isRetryableTransactionError({
        cause: { kind: "TransactionWriteConflict" },
      }),
    ).toBe(true);
    expect(isRetryableTransactionError({ cause: { kind: "Other" } })).toBe(
      false,
    );
  });

  it("ignores malformed or unrelated errors", () => {
    expect(databaseErrorCode(null)).toBeUndefined();
    expect(databaseErrorCode("E_FAIL")).toBeUndefined();
    expect(databaseErrorCode(new Error("plain"))).toBeUndefined();
    expect(isRetryableTransactionError(new Error("plain"))).toBe(false);
  });
});