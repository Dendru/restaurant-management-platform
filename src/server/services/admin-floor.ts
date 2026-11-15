import {
  Prisma,
  ReservationStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import {
  clampTableGeometry,
  defaultTableGeometry,
  findAvailableTablePosition,
  type FloorTableShape,
  type TableGeometry,
} from "@/lib/floor-layout";
import { prisma } from "@/lib/prisma";
import type {
  CreateTableInput,
  CreateZoneInput,
  SaveFloorLayoutInput,
  TableGeometryInput,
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

export interface AdminTableLayout {
  posX: number;
  posY: number;
  width: number;
  height: number;
  shape: FloorTableShape;
}

export interface AdminTableOccupancyReservation {
  id: string;
  status: ReservationStatus;
  startsAt: string;
  endsAt: string;
  guestCount: number;
}

export interface AdminTableOccupancy {
  status: "FREE" | "OCCUPIED";
  reservation: AdminTableOccupancyReservation | null;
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
  layout: AdminTableLayout;
  occupancy: AdminTableOccupancy;
}

export interface AdminFloorData {
  timezone: string;
  asOf: string;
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
  posX: true,
  posY: true,
  width: true,
  height: true,
  shape: true,
  zone: { select: { id: true, name: true, isActive: true } },
} as const;

const occupancySelection = {
  id: true,
  tableId: true,
  status: true,
  startsAt: true,
  endsAt: true,
  guestCount: true,
} as const;

type TableRecord = Prisma.TableGetPayload<{ select: typeof tableSelection }>;

type OccupancyRecord = Prisma.ReservationGetPayload<{
  select: typeof occupancySelection;
}>;

function serializeTable(
  table: TableRecord,
  occupancy: AdminTableOccupancy,
): AdminTableRow {
  return {
    id: table.id,
    name: table.name,
    capacity: table.capacity,
    isActive: table.isActive,
    zone: table.zone,
    layout: {
      posX: table.posX,
      posY: table.posY,
      width: table.width,
      height: table.height,
      shape: table.shape,
    },
    occupancy,
  };
}

function serializeOccupancy(
  reservation: OccupancyRecord,
): AdminTableOccupancyReservation {
  return {
    id: reservation.id,
    status: reservation.status,
    startsAt: reservation.startsAt.toISOString(),
    endsAt: reservation.endsAt.toISOString(),
    guestCount: reservation.guestCount,
  };
}

function geometryData(geometry: TableGeometry): TableGeometry {
  return clampTableGeometry(geometry);
}

function layoutFromInput(layout: TableGeometryInput): TableGeometry {
  return clampTableGeometry(layout);
}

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
  now = new Date(),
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

  const tableIds = tables.map((table) => table.id);
  const reservations =
    tableIds.length === 0
      ? []
      : await database.reservation.findMany({
          where: {
            AND: [
              { tableId: { in: tableIds } },
              { startsAt: { lte: now } },
              { endsAt: { gt: now } },
              blockingReservationFilter(now),
            ],
          },
          orderBy: [{ startsAt: "asc" }, { id: "asc" }],
          select: occupancySelection,
        });

  // A table normally has a single active booking, but the data model does not
  // forbid overlapping rows. The earliest one is enough to mark the table as
  // occupied and gives the host the most relevant end time.
  const occupancyByTable = new Map<string, AdminTableOccupancyReservation>();
  for (const reservation of reservations) {
    if (reservation.tableId && !occupancyByTable.has(reservation.tableId)) {
      occupancyByTable.set(
        reservation.tableId,
        serializeOccupancy(reservation),
      );
    }
  }

  return {
    timezone: restaurant.timezone,
    asOf: now.toISOString(),
    zones: zones.map((zone) => {
      const zoneTables = tables.filter((table) => table.zone.id === zone.id);
      return {
        ...zone,
        tableCount: zoneTables.length,
        activeTableCount: zoneTables.filter((table) => table.isActive).length,
      };
    }),
    tables: tables.map((table) => {
      const reservation = occupancyByTable.get(table.id) ?? null;
      return serializeTable(table, {
        status: reservation ? "OCCUPIED" : "FREE",
        reservation,
      });
    }),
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

  let geometry: TableGeometry;

  if (input.layout) {
    geometry = layoutFromInput(input.layout);
  } else {
    const existingTables = await database.table.findMany({
      where: { zoneId: input.zoneId },
      select: { posX: true, posY: true, width: true, height: true },
    });
    const position = findAvailableTablePosition(existingTables);
    geometry = defaultTableGeometry(position.posX, position.posY);
  }

  try {
    const table = await database.table.create({
      data: {
        name: input.name,
        capacity: input.capacity,
        isActive: input.isActive,
        zoneId: input.zoneId,
        restaurantId: restaurant.id,
        ...geometryData(geometry),
      },
      select: tableSelection,
    });

    return serializeTable(table, { status: "FREE", reservation: null });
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
            const updated = await transaction.table.update({
              where: { id: table.id },
              data: {
                name: input.name,
                capacity: input.capacity,
                isActive: input.isActive,
                zoneId: input.zoneId,
              },
              select: tableSelection,
            });

            const activeReservation = await transaction.reservation.findFirst({
              where: {
                AND: [
                  { tableId: table.id },
                  { startsAt: { lte: now } },
                  { endsAt: { gt: now } },
                  blockingReservationFilter(now),
                ],
              },
              orderBy: [{ startsAt: "asc" }, { id: "asc" }],
              select: occupancySelection,
            });

            return serializeTable(updated, {
              status: activeReservation ? "OCCUPIED" : "FREE",
              reservation: activeReservation
                ? serializeOccupancy(activeReservation)
                : null,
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

  throw new ServiceError("BOOKING_CONFLICT", "Не удалось изменить стол", 409);
}

/**
 * Saves drag-and-drop layout changes for several tables at once.
 *
 * Every table and zone must belong to the managed restaurant. All updates run
 * in one transaction, so a single invalid row leaves the previous layout fully
 * intact instead of producing a half-saved floor plan.
 */
export async function saveAdminFloorLayout(
  input: SaveFloorLayoutInput,
  database: AdminFloorDatabase & AdminFloorMutationDatabase = prisma,
  now = new Date(),
): Promise<AdminFloorData> {
  const tableIds = input.tables.map((table) => table.id);

  if (new Set(tableIds).size !== tableIds.length) {
    throw new ServiceError(
      "INVALID_LAYOUT",
      "Один и тот же стол не может быть сохранён дважды",
      400,
    );
  }

  const zoneIds = [...new Set(input.tables.map((table) => table.zoneId))];

  return database.$transaction(
    async (transaction) => {
      const restaurant = await getAdminRestaurant(transaction);

      const zones = await transaction.zone.findMany({
        where: { restaurantId: restaurant.id, id: { in: zoneIds } },
        select: { id: true },
      });

      const foundZoneIds = new Set(zones.map((zone) => zone.id));
      const missingZoneIds = zoneIds.filter(
        (zoneId) => !foundZoneIds.has(zoneId),
      );

      if (missingZoneIds.length > 0) {
        throw new ServiceError(
          "INVALID_ZONE",
          "Зона не найдена в этом ресторане",
          400,
          { zoneIds: missingZoneIds },
        );
      }

      const tables = await transaction.table.findMany({
        where: { restaurantId: restaurant.id, id: { in: tableIds } },
        select: { id: true },
      });

      const foundTableIds = new Set(tables.map((table) => table.id));
      const missingTableIds = tableIds.filter(
        (tableId) => !foundTableIds.has(tableId),
      );

      if (missingTableIds.length > 0) {
        throw new ServiceError(
          "TABLE_NOT_FOUND",
          "Стол не найден в этом ресторане",
          404,
          { tableIds: missingTableIds },
        );
      }

      for (const item of input.tables) {
        const geometry = geometryData(item);
        await transaction.table.update({
          where: { id: item.id },
          data: { zoneId: item.zoneId, ...geometry },
        });
      }

      return getAdminFloor(
        transaction as unknown as AdminFloorDatabase,
        now,
      );
    },
    { maxWait: 5_000, timeout: 15_000 },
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
