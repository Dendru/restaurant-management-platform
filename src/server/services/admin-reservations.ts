import { Temporal } from "@js-temporal/polyfill";
import {
  Prisma,
  ReservationStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AdminReservationsQuery } from "@/schemas/admin";
import { getAdminRestaurant } from "@/server/services/admin-restaurant";
import { ServiceError } from "@/server/services/errors";
import { isRetryableTransactionError } from "@/server/services/prisma-errors";
import {
  blockingReservationFilter,
  expireStalePendingReservations,
} from "@/server/services/reservation-hold";
import { getLocalDateTimeInstant } from "@/server/services/restaurant-time";

const MAX_TRANSACTION_ATTEMPTS = 3;

type AdminDatabase = Pick<PrismaClient, "restaurant" | "reservation">;
export type AdminMutationDatabase = Pick<PrismaClient, "$transaction">;

export interface AdminReservationRow {
  id: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  status: ReservationStatus;
  comment: string | null;
  customer: { name: string; phone: string };
  table: { name: string } | null;
}

export interface ReservationStatusCounts {
  PENDING: number;
  CONFIRMED: number;
  CANCELLED: number;
  COMPLETED: number;
  NO_SHOW: number;
}

export interface AdminDashboardData {
  date: string;
  timezone: string;
  totalBookings: number;
  statusCounts: ReservationStatusCounts;
  upcoming: AdminReservationRow[];
}

export interface AdminReservationsData {
  timezone: string;
  reservations: AdminReservationRow[];
}

export interface AdminReservationDetail {
  id: string;
  confirmationCode: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  status: ReservationStatus;
  comment: string | null;
  createdAt: string;
  timezone: string;
  customer: {
    id: string;
    name: string;
    phone: string;
  };
  table: {
    id: string;
    name: string;
    capacity: number;
    isActive: boolean;
    zone: { id: string; name: string };
  } | null;
}

function emptyStatusCounts(): ReservationStatusCounts {
  return {
    PENDING: 0,
    CONFIRMED: 0,
    CANCELLED: 0,
    COMPLETED: 0,
    NO_SHOW: 0,
  };
}

function localDayRange(date: string, timezone: string) {
  let nextDate: string;

  try {
    nextDate = Temporal.PlainDate.from(date).add({ days: 1 }).toString();
  } catch {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "Некорректная дата",
      400,
    );
  }

  const start = getLocalDateTimeInstant(date, "00:00", timezone);
  const end = getLocalDateTimeInstant(nextDate, "00:00", timezone);

  if (!start || !end) {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "Не удалось определить границы дня в часовом поясе ресторана",
      500,
    );
  }

  return {
    gte: new Date(Number(start.epochMilliseconds)),
    lt: new Date(Number(end.epochMilliseconds)),
  };
}

const reservationSelection = {
  id: true,
  startsAt: true,
  endsAt: true,
  guestCount: true,
  status: true,
  comment: true,
  customer: { select: { name: true, phone: true } },
  table: { select: { name: true } },
} satisfies Prisma.ReservationSelect;

function serializeReservation(
  reservation: Prisma.ReservationGetPayload<{
    select: typeof reservationSelection;
  }>,
): AdminReservationRow {
  return {
    ...reservation,
    startsAt: reservation.startsAt.toISOString(),
    endsAt: reservation.endsAt.toISOString(),
  };
}

const reservationDetailSelection = {
  id: true,
  confirmationCode: true,
  startsAt: true,
  endsAt: true,
  guestCount: true,
  status: true,
  comment: true,
  createdAt: true,
  customer: { select: { id: true, name: true, phone: true } },
  table: {
    select: {
      id: true,
      name: true,
      capacity: true,
      isActive: true,
      zone: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.ReservationSelect;

function serializeReservationDetail(
  reservation: Prisma.ReservationGetPayload<{
    select: typeof reservationDetailSelection;
  }>,
  timezone: string,
): AdminReservationDetail {
  return {
    ...reservation,
    startsAt: reservation.startsAt.toISOString(),
    endsAt: reservation.endsAt.toISOString(),
    createdAt: reservation.createdAt.toISOString(),
    timezone,
  };
}

export async function getAdminDashboard(
  requestedDate: string | undefined,
  database: AdminDatabase = prisma,
  now = new Date(),
): Promise<AdminDashboardData> {
  const restaurant = await getAdminRestaurant(database);
  const date =
    requestedDate ?? Temporal.Now.plainDateISO(restaurant.timezone).toString();
  const day = localDayRange(date, restaurant.timezone);

  // Expired holds must not inflate PENDING counters or the upcoming list.
  await expireStalePendingReservations(database, now, {
    restaurantId: restaurant.id,
    startsAt: day,
  });

  const groupedCounts = await database.reservation.groupBy({
    by: ["status"],
    where: { restaurantId: restaurant.id, startsAt: day },
    _count: { _all: true },
  });
  const statusCounts = emptyStatusCounts();

  for (const group of groupedCounts) {
    statusCounts[group.status] = group._count._all;
  }

  const upcoming = await database.reservation.findMany({
    where: {
      AND: [
        {
          restaurantId: restaurant.id,
          startsAt: {
            gte: new Date(Math.max(day.gte.getTime(), now.getTime())),
            lt: day.lt,
          },
        },
        blockingReservationFilter(now),
      ],
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: 8,
    select: reservationSelection,
  });

  return {
    date,
    timezone: restaurant.timezone,
    totalBookings: Object.values(statusCounts).reduce(
      (total, count) => total + count,
      0,
    ),
    statusCounts,
    upcoming: upcoming.map(serializeReservation),
  };
}

export async function listAdminReservations(
  filters: AdminReservationsQuery,
  database: AdminDatabase = prisma,
  now = new Date(),
): Promise<AdminReservationsData> {
  const restaurant = await getAdminRestaurant(database);

  await expireStalePendingReservations(database, now, {
    restaurantId: restaurant.id,
  });

  const where: Prisma.ReservationWhereInput = { restaurantId: restaurant.id };

  if (filters.status) where.status = filters.status;
  if (filters.date)
    where.startsAt = localDayRange(filters.date, restaurant.timezone);
  if (filters.search) {
    where.OR = [
      {
        customer: {
          is: { name: { contains: filters.search, mode: "insensitive" } },
        },
      },
      { customer: { is: { phone: { contains: filters.search } } } },
    ];
  }

  const reservations = await database.reservation.findMany({
    where,
    orderBy: [{ startsAt: "desc" }, { id: "desc" }],
    select: reservationSelection,
  });

  return {
    timezone: restaurant.timezone,
    reservations: reservations.map(serializeReservation),
  };
}

export async function getAdminReservationDetail(
  reservationId: string,
  database: AdminDatabase = prisma,
  now = new Date(),
): Promise<AdminReservationDetail> {
  const restaurant = await getAdminRestaurant(database);

  // An expired PENDING hold is already cancelled for booking/availability
  // purposes, so the admin detail must show the same status.
  await expireStalePendingReservations(database, now, {
    id: reservationId,
    restaurantId: restaurant.id,
  });

  const reservation = await database.reservation.findFirst({
    where: { id: reservationId, restaurantId: restaurant.id },
    select: reservationDetailSelection,
  });

  if (!reservation) {
    throw new ServiceError(
      "RESERVATION_NOT_FOUND",
      "Бронирование не найдено",
      404,
    );
  }

  return serializeReservationDetail(reservation, restaurant.timezone);
}

function isEditableStatus(status: ReservationStatus): boolean {
  return (
    status === ReservationStatus.PENDING ||
    status === ReservationStatus.CONFIRMED
  );
}

function isAllowedTransition(
  current: ReservationStatus,
  next: ReservationStatus,
): boolean {
  if (current === ReservationStatus.PENDING) {
    return (
      next === ReservationStatus.CONFIRMED ||
      next === ReservationStatus.CANCELLED
    );
  }

  if (current === ReservationStatus.CONFIRMED) {
    return (
      next === ReservationStatus.CANCELLED ||
      next === ReservationStatus.COMPLETED ||
      next === ReservationStatus.NO_SHOW
    );
  }

  return false;
}

export async function updateAdminReservationStatus(
  reservationId: string,
  nextStatus: ReservationStatus,
  database: AdminMutationDatabase = prisma,
  now = new Date(),
): Promise<AdminReservationRow> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await database.$transaction(
        async (transaction) => {
          // Admin mutations must stay inside the managed restaurant even when
          // a caller knows a UUID from another tenant.
          const restaurant = await getAdminRestaurant(transaction);

          // An expired hold is no longer a valid PENDING reservation. Cancel
          // it first so it cannot be confirmed after its table was released.
          await expireStalePendingReservations(transaction, now, {
            id: reservationId,
            restaurantId: restaurant.id,
          });

          const reservation = await transaction.reservation.findFirst({
            where: { id: reservationId, restaurantId: restaurant.id },
            select: {
              id: true,
              restaurantId: true,
              tableId: true,
              startsAt: true,
              endsAt: true,
              guestCount: true,
              status: true,
            },
          });

          if (!reservation) {
            throw new ServiceError(
              "RESERVATION_NOT_FOUND",
              "Бронирование не найдено",
              404,
            );
          }

          if (!isAllowedTransition(reservation.status, nextStatus)) {
            throw new ServiceError(
              "INVALID_STATUS_TRANSITION",
              "Этот переход статуса недопустим",
              409,
              { from: reservation.status, to: nextStatus },
            );
          }

          if (nextStatus === ReservationStatus.CONFIRMED) {
            if (!reservation.tableId) {
              throw new ServiceError(
                "BOOKING_CONFLICT",
                "Нельзя подтвердить бронирование без назначенного стола",
                409,
              );
            }

            const table = await transaction.table.findFirst({
              where: {
                id: reservation.tableId,
                restaurantId: restaurant.id,
                isActive: true,
                zone: { isActive: true },
              },
              select: { id: true, capacity: true },
            });

            if (!table) {
              throw new ServiceError(
                "BOOKING_CONFLICT",
                "Назначенный стол или зона больше недоступны",
                409,
              );
            }

            // Capacity could have been reduced after the booking was created
            // (for example by a legacy row or a direct database edit), so it
            // must be re-checked inside the same protected transaction.
            if (table.capacity < reservation.guestCount) {
              throw new ServiceError(
                "TABLE_CAPACITY_TOO_SMALL",
                "Вместимость стола меньше числа гостей",
                409,
                {
                  capacity: table.capacity,
                  guestCount: reservation.guestCount,
                },
              );
            }

            const conflictingReservation =
              await transaction.reservation.findFirst({
                where: {
                  AND: [
                    {
                      restaurantId: restaurant.id,
                      tableId: reservation.tableId,
                      id: { not: reservation.id },
                      startsAt: { lt: reservation.endsAt },
                      endsAt: { gt: reservation.startsAt },
                    },
                    blockingReservationFilter(now),
                  ],
                },
                select: { id: true },
              });

            if (conflictingReservation) {
              throw new ServiceError(
                "BOOKING_CONFLICT",
                "На это время уже существует другое активное бронирование для стола",
                409,
              );
            }
          }

          const updated = await transaction.reservation.update({
            where: { id: reservation.id },
            data: {
              status: nextStatus,
              // A confirmed booking is not a temporary hold anymore, so it
              // must never expire even if the original hold time passes.
              ...(nextStatus === ReservationStatus.CONFIRMED
                ? { holdExpiresAt: null }
                : {}),
            },
            select: reservationSelection,
          });

          return serializeReservation(updated);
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
          "Бронирование одновременно изменилось. Обновите страницу и повторите попытку",
          409,
        );
      }
    }
  }

  throw new ServiceError(
    "BOOKING_CONFLICT",
    "Не удалось изменить бронирование",
    409,
  );
}

export async function reassignAdminReservationTable(
  reservationId: string,
  tableId: string,
  database: AdminMutationDatabase = prisma,
  now = new Date(),
): Promise<AdminReservationRow> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await database.$transaction(
        async (transaction) => {
          const restaurant = await getAdminRestaurant(transaction);

          // Bring the reservation's own hold up to date first: an expired
          // PENDING must not be moved to another table.
          await expireStalePendingReservations(transaction, now, {
            id: reservationId,
            restaurantId: restaurant.id,
          });

          const reservation = await transaction.reservation.findFirst({
            where: { id: reservationId, restaurantId: restaurant.id },
            select: {
              id: true,
              restaurantId: true,
              tableId: true,
              startsAt: true,
              endsAt: true,
              guestCount: true,
              status: true,
            },
          });

          if (!reservation) {
            throw new ServiceError(
              "RESERVATION_NOT_FOUND",
              "Бронирование не найдено",
              404,
            );
          }

          if (!isEditableStatus(reservation.status)) {
            throw new ServiceError(
              "RESERVATION_NOT_EDITABLE",
              "Нельзя переназначить стол для брони в этом статусе",
              409,
              { status: reservation.status },
            );
          }

          const table = await transaction.table.findFirst({
            where: {
              id: tableId,
              restaurantId: restaurant.id,
            },
            select: {
              id: true,
              capacity: true,
              isActive: true,
              zone: { select: { isActive: true } },
            },
          });

          if (!table) {
            throw new ServiceError("TABLE_NOT_FOUND", "Стол не найден", 404);
          }

          if (!table.isActive || !table.zone.isActive) {
            throw new ServiceError(
              "BOOKING_CONFLICT",
              "Стол или его зона отключены, поэтому назначить его нельзя",
              409,
            );
          }

          if (table.capacity < reservation.guestCount) {
            throw new ServiceError(
              "TABLE_CAPACITY_TOO_SMALL",
              "Вместимость стола меньше числа гостей",
              409,
              {
                capacity: table.capacity,
                guestCount: reservation.guestCount,
              },
            );
          }

          // Expired holds for the target interval must not masquerade as
          // conflicts; this mirrors the public booking transaction.
          await expireStalePendingReservations(transaction, now, {
            restaurantId: restaurant.id,
            tableId: table.id,
            startsAt: { lt: reservation.endsAt },
            endsAt: { gt: reservation.startsAt },
          });

          const conflictingReservation =
            await transaction.reservation.findFirst({
              where: {
                AND: [
                  {
                    restaurantId: restaurant.id,
                    tableId: table.id,
                    id: { not: reservation.id },
                    startsAt: { lt: reservation.endsAt },
                    endsAt: { gt: reservation.startsAt },
                  },
                  blockingReservationFilter(now),
                ],
              },
              select: { id: true },
            });

          if (conflictingReservation) {
            throw new ServiceError(
              "BOOKING_CONFLICT",
              "Выбранный стол уже занят на это время",
              409,
            );
          }

          const updated = await transaction.reservation.update({
            where: { id: reservation.id },
            data: { tableId: table.id },
            select: reservationSelection,
          });

          return serializeReservation(updated);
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
          "Бронирование одновременно изменилось. Обновите страницу и повторите попытку",
          409,
        );
      }
    }
  }

  throw new ServiceError(
    "BOOKING_CONFLICT",
    "Не удалось переназначить стол",
    409,
  );
}
