import { Temporal } from "@js-temporal/polyfill";
import {
  Prisma,
  ReservationStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AdminReservationsQuery } from "@/schemas/admin";
import { ServiceError } from "@/server/services/errors";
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

function emptyStatusCounts(): ReservationStatusCounts {
  return {
    PENDING: 0,
    CONFIRMED: 0,
    CANCELLED: 0,
    COMPLETED: 0,
    NO_SHOW: 0,
  };
}

async function getActiveRestaurant(
  database: AdminDatabase | Prisma.TransactionClient,
) {
  const restaurant = await database.restaurant.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      timezone: true,
    },
  });

  if (!restaurant) {
    throw new ServiceError(
      "RESTAURANT_UNAVAILABLE",
      "Ресторан временно недоступен",
      503,
    );
  }

  return restaurant;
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

export async function getAdminDashboard(
  requestedDate: string | undefined,
  database: AdminDatabase = prisma,
  now = new Date(),
): Promise<AdminDashboardData> {
  const restaurant = await getActiveRestaurant(database);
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
  const restaurant = await getActiveRestaurant(database);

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

function isRetryableTransactionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error))
    return false;
  return (
    typeof error.code === "string" &&
    ["P2034", "40001", "40P01"].includes(error.code)
  );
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
          // An expired hold is no longer a valid PENDING reservation. Cancel
          // it first so it cannot be confirmed after its table was released.
          await expireStalePendingReservations(transaction, now, {
            id: reservationId,
          });

          const reservation = await transaction.reservation.findUnique({
            where: { id: reservationId },
            select: {
              id: true,
              restaurantId: true,
              tableId: true,
              startsAt: true,
              endsAt: true,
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
                restaurantId: reservation.restaurantId,
                isActive: true,
                zone: { isActive: true },
              },
              select: { id: true },
            });

            if (!table) {
              throw new ServiceError(
                "BOOKING_CONFLICT",
                "Назначенный стол или зона больше недоступны",
                409,
              );
            }

            const conflictingReservation =
              await transaction.reservation.findFirst({
                where: {
                  AND: [
                    {
                      restaurantId: reservation.restaurantId,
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
