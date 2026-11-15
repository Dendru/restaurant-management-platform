import {
  ReservationStatus,
  type Prisma,
  type PrismaClient,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AdminAnalyticsQuery } from "@/schemas/admin";
import { getAdminRestaurant } from "@/server/services/admin-restaurant";
import {
  getLocalDateParts,
  resolveLocalDateRange,
  resolveTrailingLocalDates,
  type LocalDateRange,
} from "@/server/services/analytics-time";
import { ServiceError } from "@/server/services/errors";
import { expireStalePendingReservations } from "@/server/services/reservation-hold";

/**
 * Analytics are readonly: the service only reads restaurants and reservations.
 * `reservation.updateMany` is part of the delegate and is used to expire stale
 * PENDING holds before aggregating, exactly like the other admin read paths.
 */
export type AdminAnalyticsDatabase = Pick<
  PrismaClient,
  "restaurant" | "reservation"
>;

export interface AdminAnalyticsStatusCounts {
  PENDING: number;
  CONFIRMED: number;
  CANCELLED: number;
  COMPLETED: number;
  NO_SHOW: number;
}

export interface AdminAnalyticsTotals {
  /** Reservations whose visit (`startsAt`) falls inside the period. */
  bookings: number;
  /** Reservations created inside the period, regardless of visit date. */
  created: number;
  /** Guests of bookings that are still expected or actually took place. */
  guests: number;
  /** Average guests for `expectedBookings`; 0 when there are none. */
  averageGuests: number;
  /** CANCELLED / bookings, in percent with one decimal. */
  cancelRate: number;
  /** NO_SHOW / bookings, in percent with one decimal. */
  noShowRate: number;
  /**
   * Bookings counted as expected or completed: CONFIRMED, COMPLETED and
   * PENDING. Expired PENDING rows were already moved to CANCELLED above.
   */
  expectedBookings: number;
}

export interface AdminAnalyticsDailyPoint {
  /** Restaurant-local date, YYYY-MM-DD. */
  date: string;
  total: number;
  confirmed: number;
}

export interface AdminAnalyticsWeekdayPoint {
  /** 0 = Monday ... 6 = Sunday. */
  weekday: number;
  total: number;
}

export interface AdminAnalyticsHourPoint {
  /** Restaurant-local hour, 0..23. */
  hour: number;
  total: number;
}

export interface AdminAnalyticsData {
  timezone: string;
  from: string;
  to: string;
  days: number;
  asOf: string;
  totals: AdminAnalyticsTotals;
  statusCounts: AdminAnalyticsStatusCounts;
  daily: AdminAnalyticsDailyPoint[];
  weekdays: AdminAnalyticsWeekdayPoint[];
  hours: AdminAnalyticsHourPoint[];
}

const PRESET_DAYS = { "7d": 7, "30d": 30, "90d": 90 } as const;

const analyticsSelection = {
  startsAt: true,
  status: true,
  guestCount: true,
} satisfies Prisma.ReservationSelect;

function emptyStatusCounts(): AdminAnalyticsStatusCounts {
  return {
    PENDING: 0,
    CONFIRMED: 0,
    CANCELLED: 0,
    COMPLETED: 0,
    NO_SHOW: 0,
  };
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * A booking contributes to expected guests when it still blocks a table
 * (CONFIRMED or an active PENDING hold) or when the visit actually happened
 * (COMPLETED). CANCELLED and NO_SHOW bookings are real history but not guests
 * the restaurant should plan for, so they stay in status counters only.
 */
function countsTowardGuests(status: ReservationStatus): boolean {
  return (
    status === ReservationStatus.PENDING ||
    status === ReservationStatus.CONFIRMED ||
    status === ReservationStatus.COMPLETED
  );
}

function resolveRange(
  filters: AdminAnalyticsQuery,
  timezone: string,
  now: Date,
): LocalDateRange {
  const hasFrom = filters.from !== undefined;
  const hasTo = filters.to !== undefined;

  // The API schema already enforces this, but the service is also called from
  // tests and future code, so repeated validation keeps the contract honest.
  if (hasFrom !== hasTo) {
    throw new ServiceError(
      "INVALID_ANALYTICS_RANGE",
      "Укажите обе даты произвольного периода",
      400,
    );
  }

  if (hasFrom && hasTo && filters.from && filters.to) {
    return resolveLocalDateRange(filters.from, filters.to, timezone);
  }

  const preset = filters.range ?? "7d";
  const trailing = resolveTrailingLocalDates(PRESET_DAYS[preset], timezone, now);
  return resolveLocalDateRange(trailing.from, trailing.to, timezone);
}

/**
 * Aggregated analytics for one restaurant.
 *
 * Semantics (mirrored in the UI):
 * - The period is a half-open interval `[start, endExclusive)` of restaurant
 *   local midnights, so a booking exactly at midnight belongs to a single day.
 * - The main series are built from the visit time (`startsAt`), not from the
 *   creation time. `totals.created` is the only creation-based figure.
 * - All rows are scoped by the restaurant resolved from the session-owned
 *   restaurant record, never by a client-supplied id.
 * - Expired PENDING holds are cancelled before aggregation, so they are never
 *   counted as waiting or as expected guests.
 */
export async function getAdminAnalytics(
  filters: AdminAnalyticsQuery,
  database: AdminAnalyticsDatabase = prisma,
  now = new Date(),
): Promise<AdminAnalyticsData> {
  const restaurant = await getAdminRestaurant(database);
  const range = resolveRange(filters, restaurant.timezone, now);

  // Mirrors the existing admin reads: an expired hold is not a waiting booking
  // and must not inflate PENDING or expected guests.
  await expireStalePendingReservations(database, now, {
    restaurantId: restaurant.id,
    startsAt: { gte: range.start, lt: range.endExclusive },
  });

  const [reservations, created] = await Promise.all([
    database.reservation.findMany({
      where: {
        restaurantId: restaurant.id,
        startsAt: { gte: range.start, lt: range.endExclusive },
      },
      select: analyticsSelection,
    }),
    database.reservation.count({
      where: {
        restaurantId: restaurant.id,
        createdAt: { gte: range.start, lt: range.endExclusive },
      },
    }),
  ]);

  const statusCounts = emptyStatusCounts();
  const dailyByDate = new Map<string, AdminAnalyticsDailyPoint>(
    range.dates.map((date) => [date, { date, total: 0, confirmed: 0 }]),
  );
  const weekdays: AdminAnalyticsWeekdayPoint[] = Array.from(
    { length: 7 },
    (_, weekday) => ({ weekday, total: 0 }),
  );
  const hours: AdminAnalyticsHourPoint[] = Array.from(
    { length: 24 },
    (_, hour) => ({ hour, total: 0 }),
  );

  let guests = 0;
  let expectedBookings = 0;

  for (const reservation of reservations) {
    statusCounts[reservation.status] += 1;

    const parts = getLocalDateParts(reservation.startsAt, restaurant.timezone);

    // The SQL filter already guarantees the instant is inside the range, but a
    // DST-shifted local midnight could in theory produce a neighbouring date.
    // Skipping an unexpected bucket keeps the daily series equal to its range.
    const daily = dailyByDate.get(parts.date);
    if (daily) {
      daily.total += 1;
      if (reservation.status === ReservationStatus.CONFIRMED) {
        daily.confirmed += 1;
      }
    }

    weekdays[parts.weekday].total += 1;
    hours[parts.hour].total += 1;

    if (countsTowardGuests(reservation.status)) {
      guests += reservation.guestCount;
      expectedBookings += 1;
    }
  }

  const bookings = reservations.length;

  return {
    timezone: restaurant.timezone,
    from: range.from,
    to: range.to,
    days: range.days,
    asOf: now.toISOString(),
    totals: {
      bookings,
      created,
      guests,
      averageGuests:
        expectedBookings > 0 ? roundOne(guests / expectedBookings) : 0,
      cancelRate:
        bookings > 0
          ? roundOne((statusCounts.CANCELLED / bookings) * 100)
          : 0,
      noShowRate:
        bookings > 0
          ? roundOne((statusCounts.NO_SHOW / bookings) * 100)
          : 0,
      expectedBookings,
    },
    statusCounts,
    daily: [...dailyByDate.values()],
    weekdays,
    hours,
  };
}
