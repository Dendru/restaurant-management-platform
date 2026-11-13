import { Temporal } from "@js-temporal/polyfill";
import {
  ReservationStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AvailabilityQuery } from "@/schemas/reservation";
import { ServiceError } from "@/server/services/errors";
import {
  blockingReservationFilter,
  expireStalePendingReservations,
  isBlockingReservation,
} from "@/server/services/reservation-hold";
import {
  getDailyTimeWindows,
  isDateInRestaurantPast,
  type TimeWindow,
} from "@/server/services/restaurant-time";

type AvailabilityDatabase = Pick<
  PrismaClient,
  "restaurant" | "table" | "reservation"
>;

export interface ReservationWindow {
  tableId: string | null;
  startsAt: Date;
  endsAt: Date;
  status: ReservationStatus;
  holdExpiresAt: Date | null;
}

export interface TableCapacity {
  id: string;
  capacity: number;
}

export interface AvailableSlot {
  time: string;
}

export interface AvailabilityResult {
  date: string;
  guestCount: number;
  slots: AvailableSlot[];
}

export function intervalsOverlap(
  existing: Pick<ReservationWindow, "startsAt" | "endsAt">,
  requested: Pick<TimeWindow, "startsAt" | "endsAt">,
): boolean {
  return (
    existing.startsAt < requested.endsAt && existing.endsAt > requested.startsAt
  );
}

export function hasAvailableTable(
  tables: TableCapacity[],
  reservations: ReservationWindow[],
  requested: TimeWindow,
  guestCount: number,
  now: Date,
): boolean {
  return tables.some(
    (table) =>
      table.capacity >= guestCount &&
      !reservations.some(
        (reservation) =>
          reservation.tableId === table.id &&
          isBlockingReservation(reservation, now) &&
          intervalsOverlap(reservation, requested),
      ),
  );
}

function dateWindows(
  restaurant: {
    openTime: string;
    closeTime: string;
    slotIntervalMinutes: number;
    defaultDurationMinutes: number;
    timezone: string;
  },
  date: string,
  now: Temporal.Instant,
): TimeWindow[] {
  if (isDateInRestaurantPast(date, restaurant.timezone, now)) {
    throw new ServiceError(
      "DATE_IN_PAST",
      "Нельзя проверить доступность за прошедшую дату",
      400,
    );
  }

  return getDailyTimeWindows(restaurant, date).filter(
    (window) => window.startsAt.getTime() > Number(now.epochMilliseconds),
  );
}

export async function getAvailability(
  query: AvailabilityQuery,
  database: AvailabilityDatabase = prisma,
  now: Temporal.Instant = Temporal.Now.instant(),
): Promise<AvailabilityResult> {
  const restaurant = await database.restaurant.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
  });

  if (!restaurant) {
    throw new ServiceError(
      "RESTAURANT_UNAVAILABLE",
      "Ресторан временно не принимает бронирования",
      503,
    );
  }

  const windows = dateWindows(restaurant, query.date, now);

  if (windows.length === 0) {
    return { date: query.date, guestCount: query.guests, slots: [] };
  }

  const tables = await database.table.findMany({
    where: {
      restaurantId: restaurant.id,
      isActive: true,
      zone: { isActive: true },
      capacity: { gte: query.guests },
    },
    select: { id: true, capacity: true },
  });

  if (tables.length === 0) {
    return { date: query.date, guestCount: query.guests, slots: [] };
  }

  const nowDate = new Date(Number(now.epochMilliseconds));

  // Without a background worker, expire only the holds that could affect the
  // requested window. This keeps the GET bounded while guaranteeing that an
  // expired PENDING no longer hides its table from the guest.
  await expireStalePendingReservations(database, nowDate, {
    restaurantId: restaurant.id,
    tableId: { in: tables.map((table) => table.id) },
    startsAt: { lt: windows[windows.length - 1].endsAt },
    endsAt: { gt: windows[0].startsAt },
  });

  const reservations = await database.reservation.findMany({
    where: {
      AND: [
        {
          restaurantId: restaurant.id,
          tableId: { in: tables.map((table) => table.id) },
          startsAt: { lt: windows[windows.length - 1].endsAt },
          endsAt: { gt: windows[0].startsAt },
        },
        blockingReservationFilter(nowDate),
      ],
    },
    select: {
      tableId: true,
      startsAt: true,
      endsAt: true,
      status: true,
      holdExpiresAt: true,
    },
  });

  return {
    date: query.date,
    guestCount: query.guests,
    slots: windows
      .filter((window) =>
        hasAvailableTable(tables, reservations, window, query.guests, nowDate),
      )
      .map(({ time }) => ({ time })),
  };
}
