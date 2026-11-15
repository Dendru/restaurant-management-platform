import { describe, expect, it, vi } from "vitest";
import { ReservationStatus } from "@/generated/prisma/client";
import {
  getAdminAnalytics,
  type AdminAnalyticsDatabase,
} from "@/server/services/admin-analytics";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const restaurant = {
  id: "restaurant-1",
  timezone: "Europe/Moscow",
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

interface RowInput {
  startsAt: Date;
  status: ReservationStatus;
  guestCount: number;
  holdExpiresAt?: Date | null;
}

function createDatabase(options: {
  rows?: RowInput[];
  created?: number;
  restaurantRecord?: typeof restaurant;
  now: Date;
}) {
  const { now } = options;
  let current = (options.rows ?? []).map((row) => ({ ...row }));

  const updateMany = vi.fn(async () => {
    let count = 0;

    // Emulates the lazy expiry done by the real database: only PENDING rows
    // with a missing or elapsed hold become CANCELLED.
    current = current.map((row) => {
      const expired =
        row.status === ReservationStatus.PENDING &&
        (row.holdExpiresAt === undefined ||
          row.holdExpiresAt === null ||
          row.holdExpiresAt.getTime() <= now.getTime());

      if (!expired) return row;

      count += 1;
      return { ...row, status: ReservationStatus.CANCELLED };
    });

    return { count };
  });

  const findMany = vi.fn(async () => current);
  const count = vi.fn(async () => options.created ?? 0);

  const database = {
    restaurant: {
      findFirst: vi
        .fn()
        .mockResolvedValue(options.restaurantRecord ?? restaurant),
    },
    reservation: { updateMany, findMany, count },
  } as unknown as AdminAnalyticsDatabase;

  return { database, updateMany, findMany, count };
}

describe("admin analytics service", () => {
  const now = new Date("2026-11-10T12:00:00.000Z");

  it("aggregates visits, statuses, weekdays and local hours for the period", async () => {
    const { database, updateMany, findMany, count } = createDatabase({
      now,
      created: 7,
      rows: [
        // Wed 4 Nov, 12:00 local.
        {
          startsAt: new Date("2026-11-04T09:00:00.000Z"),
          status: ReservationStatus.CONFIRMED,
          guestCount: 3,
        },
        // Wed 4 Nov, 21:00 local, active hold.
        {
          startsAt: new Date("2026-11-04T18:00:00.000Z"),
          status: ReservationStatus.PENDING,
          guestCount: 2,
          holdExpiresAt: new Date("2026-11-10T12:10:00.000Z"),
        },
        // Thu 5 Nov, 23:00 local.
        {
          startsAt: new Date("2026-11-05T20:00:00.000Z"),
          status: ReservationStatus.CANCELLED,
          guestCount: 4,
        },
        // Sun 8 Nov, 10:30 local.
        {
          startsAt: new Date("2026-11-08T07:30:00.000Z"),
          status: ReservationStatus.COMPLETED,
          guestCount: 5,
        },
        // Tue 10 Nov, 22:00 local.
        {
          startsAt: new Date("2026-11-10T19:00:00.000Z"),
          status: ReservationStatus.NO_SHOW,
          guestCount: 2,
        },
      ],
    });

    const result = await getAdminAnalytics({}, database, now);

    expect(result.from).toBe("2026-11-04");
    expect(result.to).toBe("2026-11-10");
    expect(result.days).toBe(7);
    expect(result.timezone).toBe("Europe/Moscow");
    expect(result.asOf).toBe(now.toISOString());

    expect(result.totals).toEqual({
      bookings: 5,
      created: 7,
      guests: 10,
      averageGuests: 3.3,
      cancelRate: 20,
      noShowRate: 20,
      expectedBookings: 3,
    });

    expect(result.statusCounts).toEqual({
      PENDING: 1,
      CONFIRMED: 1,
      CANCELLED: 1,
      COMPLETED: 1,
      NO_SHOW: 1,
    });

    expect(result.daily).toHaveLength(7);
    expect(result.daily[0]).toEqual({
      date: "2026-11-04",
      total: 2,
      confirmed: 1,
    });
    expect(result.daily.find((point) => point.date === "2026-11-05")).toEqual({
      date: "2026-11-05",
      total: 1,
      confirmed: 0,
    });
    expect(result.daily.find((point) => point.date === "2026-11-08")).toEqual({
      date: "2026-11-08",
      total: 1,
      confirmed: 0,
    });
    expect(result.daily.find((point) => point.date === "2026-11-09")).toEqual({
      date: "2026-11-09",
      total: 0,
      confirmed: 0,
    });

    expect(result.weekdays).toEqual([
      { weekday: 0, total: 0 },
      { weekday: 1, total: 1 },
      { weekday: 2, total: 2 },
      { weekday: 3, total: 1 },
      { weekday: 4, total: 0 },
      { weekday: 5, total: 0 },
      { weekday: 6, total: 1 },
    ]);

    expect(result.hours).toHaveLength(24);
    expect(result.hours[12].total).toBe(1);
    expect(result.hours[21].total).toBe(1);
    expect(result.hours[23].total).toBe(1);
    expect(result.hours[10].total).toBe(1);
    expect(result.hours[22].total).toBe(1);
    expect(result.hours.reduce((sum, point) => sum + point.total, 0)).toBe(5);

    // Visit range is translated to restaurant-local midnights: [start, end).
    const visitRange = {
      gte: new Date("2026-11-03T21:00:00.000Z"),
      lt: new Date("2026-11-10T21:00:00.000Z"),
    };

    expect(findMany).toHaveBeenCalledWith({
      where: { restaurantId: "restaurant-1", startsAt: visitRange },
      select: { startsAt: true, status: true, guestCount: true },
    });
    expect(count).toHaveBeenCalledWith({
      where: {
        restaurantId: "restaurant-1",
        createdAt: visitRange,
      },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { restaurantId: "restaurant-1", startsAt: visitRange },
          {
            status: ReservationStatus.PENDING,
            OR: [
              { holdExpiresAt: null },
              { holdExpiresAt: { lte: now } },
            ],
          },
        ],
      },
      data: { status: ReservationStatus.CANCELLED },
    });
  });

  it("does not treat an expired PENDING hold as waiting or expected", async () => {
    const { database } = createDatabase({
      now,
      rows: [
        {
          startsAt: new Date("2026-11-10T09:00:00.000Z"),
          status: ReservationStatus.PENDING,
          guestCount: 4,
          holdExpiresAt: new Date("2026-11-10T11:59:00.000Z"),
        },
      ],
    });

    const result = await getAdminAnalytics({}, database, now);

    expect(result.statusCounts).toEqual({
      PENDING: 0,
      CONFIRMED: 0,
      CANCELLED: 1,
      COMPLETED: 0,
      NO_SHOW: 0,
    });
    expect(result.totals).toEqual({
      bookings: 1,
      created: 0,
      guests: 0,
      averageGuests: 0,
      cancelRate: 100,
      noShowRate: 0,
      expectedBookings: 0,
    });
  });

  it("returns a complete zero-filled series for an empty period", async () => {
    const { database } = createDatabase({ now, rows: [], created: 0 });

    const result = await getAdminAnalytics({ range: "30d" }, database, now);

    expect(result.days).toBe(30);
    expect(result.totals).toEqual({
      bookings: 0,
      created: 0,
      guests: 0,
      averageGuests: 0,
      cancelRate: 0,
      noShowRate: 0,
      expectedBookings: 0,
    });
    expect(result.statusCounts).toEqual({
      PENDING: 0,
      CONFIRMED: 0,
      CANCELLED: 0,
      COMPLETED: 0,
      NO_SHOW: 0,
    });
    expect(result.daily).toHaveLength(30);
    expect(result.daily.every((point) => point.total === 0)).toBe(true);
    expect(result.weekdays).toHaveLength(7);
    expect(result.weekdays.every((point) => point.total === 0)).toBe(true);
    expect(result.hours).toHaveLength(24);
    expect(result.hours.every((point) => point.total === 0)).toBe(true);
  });

  it("uses custom inclusive dates and half-open boundaries", async () => {
    const { database, findMany, count } = createDatabase({
      now,
      rows: [
        {
          startsAt: new Date("2026-11-01T00:00:00.000Z"),
          status: ReservationStatus.CONFIRMED,
          guestCount: 2,
        },
      ],
    });

    const result = await getAdminAnalytics(
      { from: "2026-11-01", to: "2026-11-03" },
      database,
      now,
    );

    expect(result.from).toBe("2026-11-01");
    expect(result.to).toBe("2026-11-03");
    expect(result.days).toBe(3);
    expect(result.daily.map((point) => point.date)).toEqual([
      "2026-11-01",
      "2026-11-02",
      "2026-11-03",
    ]);

    const range = {
      gte: new Date("2026-10-31T21:00:00.000Z"),
      lt: new Date("2026-11-03T21:00:00.000Z"),
    };

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { restaurantId: "restaurant-1", startsAt: range },
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { restaurantId: "restaurant-1", createdAt: range },
    });
  });

  it("rejects reversed, incomplete and oversized ranges before querying", async () => {
    const { database, findMany, updateMany } = createDatabase({
      now,
      rows: [],
    });

    await expect(
      getAdminAnalytics(
        { from: "2026-11-10", to: "2026-11-01" },
        database,
        now,
      ),
    ).rejects.toMatchObject({ code: "INVALID_ANALYTICS_RANGE", status: 400 });

    await expect(
      getAdminAnalytics(
        { from: "2026-11-01" } as unknown as { from: string },
        database,
        now,
      ),
    ).rejects.toMatchObject({ code: "INVALID_ANALYTICS_RANGE", status: 400 });

    await expect(
      getAdminAnalytics(
        { from: "2024-01-01", to: "2025-01-02" },
        database,
        now,
      ),
    ).rejects.toMatchObject({ code: "INVALID_ANALYTICS_RANGE", status: 400 });

    expect(updateMany).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });

  it("scopes every query by the restaurant resolved from the database", async () => {
    const { database, findMany, count } = createDatabase({
      now,
      rows: [],
      restaurantRecord: { ...restaurant, id: "restaurant-from-session" },
    });

    await getAdminAnalytics({}, database, now);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          restaurantId: "restaurant-from-session",
        }),
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        restaurantId: "restaurant-from-session",
      }),
    });
  });

  it("buckets a booking that crosses midnight into the restaurant-local date", async () => {
    // 21:30 UTC is already 00:30 of the next day in Moscow.
    const { database } = createDatabase({
      now,
      rows: [
        {
          startsAt: new Date("2026-11-09T21:30:00.000Z"),
          status: ReservationStatus.CONFIRMED,
          guestCount: 2,
        },
      ],
    });

    const result = await getAdminAnalytics(
      { from: "2026-11-10", to: "2026-11-10" },
      database,
      now,
    );

    expect(result.daily).toEqual([
      { date: "2026-11-10", total: 1, confirmed: 1 },
    ]);
    expect(result.hours[0].total).toBe(1);
    expect(result.weekdays[1].total).toBe(1);
  });
});
