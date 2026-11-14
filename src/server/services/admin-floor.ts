import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type {
  CreateTableInput,
  CreateZoneInput,
  UpdateTableInput,
  UpdateZoneInput,
} from "@/schemas/floor";
import { getAdminRestaurant } from "@/server/services/admin-restaurant";
import { ServiceError } from "@/server/services/errors";
import {
  databaseErrorCode,
  isRetryableTransactionError,
} from "@/server/services/prisma-errors";
import { blockingReservationFilter } from "@/server/services/reservation-hold";

const MAX_TRANSACTION_ATTEMPTS = 3;

export type AdminFloorDatabase = Pick<
  PrismaClient,
  "restaurant" | "zone" | "table" | "reservation"
>;

export type AdminFloorMutationDatabase = Pick<PrismaClient, "$transaction">;

export interface AdminZoneSummary {
  id: string;
  name: string;
  isActive: boolean;
}

export interface AdminZoneRow extends AdminZoneSummary {
  tableCount: number;
  activeTableCount: number;
}

export interface AdminTableRow {
  id: string;
  name: string;
  capacity: number;
  isActive: boolean;
  zone: {
    id: string;
    name: string;
    isActive: boolean;
  };
}

export interface AdminFloorData {
  zones: AdminZoneRow[];
  tables: AdminTableRow[];
}

const zoneSelection = {
  id: true,
  name: true,
  isActive: true,
} as const;

const tableSelection = {
  id: true,
  name: true,
  capacity: true,
  isActive: true,
  zone: { select: { id: true, name: true, isActive: true } },
} as const;

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }

  return typeof error.code === "string" ? error.code : undefined;
}

function isForeignKeyConstraintError(error: unknown): boolean {
  // Prisma normally maps this to P2003, while the pg driver adapter may expose
  // the raw PostgreSQL SQLSTATE 23503 through the error cause.
  const code = databaseErrorCode(error);
  return code === "P2003" || code === "23503";
}

function duplicateNameError(message: string): ServiceError {
  return new ServiceError("DUPLICATE_NAME", message, 409);
}

function zoneDependencyError(tableCount: number): ServiceError {
  return new ServiceError(
    "ZONE_HAS_TABLES",
    "В зоне ещё есть столы. Перенесите или удалите их, затем удалите зону",
    409,
    { tableCount },
  );
}

function tableDependencyError(): ServiceError {
  return new ServiceError(
    "TABLE_HAS_RESERVATIONS",
    "У стола есть бронирования, поэтому удалить его нельзя. Отключите стол, чтобы скрыть его из новых броней",
    409,
  );
}

async function assertZoneBelongsToRestaurant(
  database: AdminFloorDatabase,
  zoneId: string,
  restaurantId: string,
): Promise<void> {
  const zone = await database.zone.findFirst({
    where: { id: zoneId, restaurantId },
    select: { id: true },
  });

  if (!zone) {
    throw new ServiceError(
      "INVALID_ZONE",
      "Зона не найдена в этом ресторане",
      400,
      { zoneId },
    );
  }
}

export async function getAdminFloor(
  database: AdminFloorDatabase = prisma,
): Promise<AdminFloorData> {
  const restaurant = await getAdminRestaurant(database);

  const [zones, tables] = await Promise.all([
    database.zone.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: zoneSelection,
    }),
    database.table.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: [{ zone: { name: "asc" } }, { name: "asc" }, { id: "asc" }],
      select: tableSelection,
    }),
  ]);

  return {
    zones: zones.map((zone) => {
      const zoneTables = tables.filter((table) => table.zone.id === zone.id);
      return {
        ...zone,
        tableCount: zoneTables.length,
        activeTableCount: zoneTables.filter((table) => table.isActive).length,
      };
    }),
    tables,
  };
}

export async function createAdminZone(
  input: CreateZoneInput,
  database: AdminFloorDatabase = prisma,
): Promise<AdminZoneSummary> {
  const restaurant = await getAdminRestaurant(database);

  try {
    return await database.zone.create({
      data: {
        name: input.name,
        isActive: input.isActive,
        restaurantId: restaurant.id,
      },
      select: zoneSelection,
    });
  } catch (error) {
    if (errorCode(error) === "P2002") {
      throw duplicateNameError("Зона с таким названием уже существует");
    }
    throw error;
  }
}

export async function updateAdminZone(
  zoneId: string,
  input: UpdateZoneInput,
  database: AdminFloorDatabase = prisma,
): Promise<AdminZoneSummary> {
  const restaurant = await getAdminRestaurant(database);
  const zone = await database.zone.findFirst({
    where: { id: zoneId, restaurantId: restaurant.id },
    select: { id: true },
  });

  if (!zone) {
    throw new ServiceError("ZONE_NOT_FOUND", "Зона не найдена", 404);
  }

  try {
    return await database.zone.update({
      where: { id: zone.id },
      data: { name: input.name, isActive: input.isActive },
      select: zoneSelection,
    });
  } catch (error) {
    if (errorCode(error) === "P2002") {
      throw duplicateNameError("Зона с таким названием уже существует");
    }
    throw error;
  }
}

export async function deleteAdminZone(
  zoneId: string,
  database: AdminFloorDatabase = prisma,
): Promise<{ id: string }> {
  const restaurant = await getAdminRestaurant(database);
  const zone = await database.zone.findFirst({
    where: { id: zoneId, restaurantId: restaurant.id },
    select: { id: true },
  });

  if (!zone) {
    throw new ServiceError("ZONE_NOT_FOUND", "Зона не найдена", 404);
  }

  const tableCount = await database.table.count({
    where: { zoneId: zone.id },
  });

  if (tableCount > 0) {
    throw zoneDependencyError(tableCount);
  }

  try {
    await database.zone.delete({ where: { id: zone.id } });
  } catch (error) {
    // A table can be created between the count and the delete. The restrictive
    // foreign key then protects the data and we translate it to the same 409.
    if (isForeignKeyConstraintError(error)) {
      throw zoneDependencyError(1);
    }
    throw error;
  }

  return { id: zone.id };
}

export async function createAdminTable(
  input: CreateTableInput,
  database: AdminFloorDatabase = prisma,
): Promise<AdminTableRow> {
  const restaurant = await getAdminRestaurant(database);
  await assertZoneBelongsToRestaurant(database, input.zoneId, restaurant.id);

  try {
    return await database.table.create({
      data: {
        name: input.name,
        capacity: input.capacity,
        isActive: input.isActive,
        zoneId: input.zoneId,
        restaurantId: restaurant.id,
      },
      select: tableSelection,
    });
  } catch (error) {
    if (errorCode(error) === "P2002") {
      throw duplicateNameError("Стол с таким названием уже существует");
    }
    if (isForeignKeyConstraintError(error)) {
      throw new ServiceError(
        "INVALID_ZONE",
        "Зона не найдена в этом ресторане",
        400,
        { zoneId: input.zoneId },
      );
    }
    throw error;
  }
}

export async function updateAdminTable(
  tableId: string,
  input: UpdateTableInput,
  database: AdminFloorMutationDatabase = prisma,
  now = new Date(),
): Promise<AdminTableRow> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await database.$transaction(
        async (transaction) => {
          const restaurant = await getAdminRestaurant(transaction);
          const table = await transaction.table.findFirst({
            where: { id: tableId, restaurantId: restaurant.id },
            select: { id: true },
          });

          if (!table) {
            throw new ServiceError("TABLE_NOT_FOUND", "Стол не найден", 404);
          }

          await assertZoneBelongsToRestaurant(
            transaction,
            input.zoneId,
            restaurant.id,
          );

          // The capacity check and the update share one serializable
          // transaction. A concurrent booking that read the old capacity and
          // inserted a reservation conflicts with this transaction, so exactly
          // one side is committed and retried by the loser.
          const blockingReservations = await transaction.reservation.findMany({
            where: {
              AND: [
                { tableId: table.id, guestCount: { gt: input.capacity } },
                blockingReservationFilter(now),
              ],
            },
            select: { guestCount: true },
            orderBy: { guestCount: "desc" },
            take: 1,
          });

          if (blockingReservations.length > 0) {
            throw new ServiceError(
              "TABLE_CAPACITY_TOO_SMALL",
              "Уменьшение вместимости нарушит существующие бронирования этого стола",
              409,
              {
                capacity: input.capacity,
                requiredCapacity: blockingReservations[0].guestCount,
              },
            );
          }

          try {
            return await transaction.table.update({
              where: { id: table.id },
              data: {
                name: input.name,
                capacity: input.capacity,
                isActive: input.isActive,
                zoneId: input.zoneId,
              },
              select: tableSelection,
            });
          } catch (error) {
            if (errorCode(error) === "P2002") {
              throw duplicateNameError(
                "Стол с таким названием уже существует",
              );
            }
            if (isForeignKeyConstraintError(error)) {
              throw new ServiceError(
                "INVALID_ZONE",
                "Зона не найдена в этом ресторане",
                400,
                { zoneId: input.zoneId },
              );
            }
            throw error;
          }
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
          "BOOKING_CONFLICT",
          "Стол одновременно изменился. Обновите страницу и повторите попытку",
          409,
        );
      }
    }
  }

  throw new ServiceError(
    "BOOKING_CONFLICT",
    "Не удалось изменить стол",
    409,
  );
}

export async function deleteAdminTable(
  tableId: string,
  database: AdminFloorDatabase = prisma,
): Promise<{ id: string }> {
  const restaurant = await getAdminRestaurant(database);
  const table = await database.table.findFirst({
    where: { id: tableId, restaurantId: restaurant.id },
    select: { id: true },
  });

  if (!table) {
    throw new ServiceError("TABLE_NOT_FOUND", "Стол не найден", 404);
  }

  const reservationCount = await database.reservation.count({
    where: { tableId: table.id },
  });

  if (reservationCount > 0) {
    throw tableDependencyError();
  }

  try {
    await database.table.delete({ where: { id: table.id } });
  } catch (error) {
    if (isForeignKeyConstraintError(error)) {
      throw tableDependencyError();
    }
    throw error;
  }

  return { id: table.id };
}