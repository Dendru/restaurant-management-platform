import { hash } from "bcryptjs";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { StaffRole } from "@/lib/staff-roles";
import { prisma } from "@/lib/prisma";
import type { CreateStaffInput, UpdateStaffInput } from "@/schemas/staff";
import { ServiceError } from "@/server/services/errors";
import {
  databaseErrorCode,
  isRetryableTransactionError,
} from "@/server/services/prisma-errors";

const MAX_TRANSACTION_ATTEMPTS = 3;
const PASSWORD_SALT_ROUNDS = 12;

export type StaffDatabase = Pick<PrismaClient, "staffUser">;
export type StaffMutationDatabase = Pick<PrismaClient, "$transaction">;

export interface AdminStaffRow {
  id: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
  /**
   * True when this is the only active OWNER. The UI uses it to disable the
   * controls that would leave the restaurant without an owner, and the service
   * enforces the same rule server-side.
   */
  isLastOwner: boolean;
  createdAt: string;
  updatedAt: string;
}

const staffSelection = {
  id: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StaffUserSelect;

type StaffRecord = Prisma.StaffUserGetPayload<{
  select: typeof staffSelection;
}>;

function serializeStaff(
  staff: StaffRecord,
  activeOwnerCount: number,
): AdminStaffRow {
  return {
    id: staff.id,
    email: staff.email,
    role: staff.role,
    isActive: staff.isActive,
    isLastOwner:
      staff.role === "OWNER" && staff.isActive && activeOwnerCount <= 1,
    createdAt: staff.createdAt.toISOString(),
    updatedAt: staff.updatedAt.toISOString(),
  };
}

function duplicateEmailError(): ServiceError {
  return new ServiceError(
    "DUPLICATE_EMAIL",
    "Сотрудник с таким email уже существует",
    409,
  );
}

function staffNotFoundError(): ServiceError {
  return new ServiceError("STAFF_NOT_FOUND", "Сотрудник не найден", 404);
}

function lastOwnerError(): ServiceError {
  return new ServiceError(
    "LAST_OWNER",
    "Нельзя деактивировать или понизить последнего владельца ресторана",
    409,
  );
}

function countActiveOwners(database: Pick<PrismaClient, "staffUser">) {
  return database.staffUser.count({
    where: { role: "OWNER", isActive: true },
  });
}

export async function listAdminStaff(
  database: StaffDatabase = prisma,
): Promise<AdminStaffRow[]> {
  const [staffUsers, activeOwnerCount] = await Promise.all([
    database.staffUser.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: staffSelection,
    }),
    database.staffUser.count({ where: { role: "OWNER", isActive: true } }),
  ]);

  return staffUsers.map((staff) => serializeStaff(staff, activeOwnerCount));
}

export async function createAdminStaff(
  input: CreateStaffInput,
  database: StaffDatabase = prisma,
): Promise<AdminStaffRow> {
  const passwordHash = await hash(input.password, PASSWORD_SALT_ROUNDS);

  try {
    const created = await database.staffUser.create({
      data: {
        email: input.email,
        passwordHash,
        role: input.role,
      },
      select: staffSelection,
    });

    return serializeStaff(created, await countActiveOwners(database));
  } catch (error) {
    if (databaseErrorCode(error) === "P2002") throw duplicateEmailError();
    throw error;
  }
}

/**
 * Changes a staff member's role and/or active flag.
 *
 * Demoting or deactivating an active OWNER is guarded by a serializable
 * transaction that locks every active owner row. Two concurrent demotions of
 * the last two owners therefore cannot both succeed: one of them commits, the
 * other sees the new owner count (or fails with a serialization conflict and is
 * retried).
 */
export async function updateAdminStaff(
  staffId: string,
  input: UpdateStaffInput,
  database: StaffMutationDatabase = prisma,
): Promise<AdminStaffRow> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await database.$transaction(
        async (transaction) => {
          const staff = await transaction.staffUser.findUnique({
            where: { id: staffId },
            select: { id: true, role: true, isActive: true },
          });

          if (!staff) throw staffNotFoundError();

          const nextRole = input.role ?? staff.role;
          const nextIsActive = input.isActive ?? staff.isActive;
          const losesOwner =
            staff.role === "OWNER" &&
            staff.isActive &&
            (nextRole !== "OWNER" || !nextIsActive);

          if (losesOwner) {
            const owners = await transaction.$queryRaw<Array<{ id: string }>>(
              Prisma.sql`
                SELECT "id"
                FROM "StaffUser"
                WHERE "role" = 'OWNER' AND "isActive" = true
                FOR UPDATE
              `,
            );

            if (owners.length <= 1) throw lastOwnerError();
          }

          const updated = await transaction.staffUser.update({
            where: { id: staffId },
            data: {
              ...(input.role === undefined ? {} : { role: input.role }),
              ...(input.isActive === undefined
                ? {}
                : { isActive: input.isActive }),
            },
            select: staffSelection,
          });

          return serializeStaff(
            updated,
            await countActiveOwners(transaction),
          );
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 10_000,
        },
      );
    } catch (error) {
      if (!isRetryableTransactionError(error)) throw error;
      if (attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw new ServiceError(
          "STAFF_CONFLICT",
          "Данные сотрудника одновременно изменились. Обновите страницу и повторите попытку",
          409,
        );
      }
    }
  }

  throw new ServiceError(
    "STAFF_CONFLICT",
    "Не удалось изменить сотрудника",
    409,
  );
}

export async function updateAdminStaffPassword(
  staffId: string,
  password: string,
  database: StaffDatabase = prisma,
): Promise<{ id: string }> {
  const passwordHash = await hash(password, PASSWORD_SALT_ROUNDS);

  try {
    return await database.staffUser.update({
      where: { id: staffId },
      data: { passwordHash },
      select: { id: true },
    });
  } catch (error) {
    if (databaseErrorCode(error) === "P2025") throw staffNotFoundError();
    throw error;
  }
}
