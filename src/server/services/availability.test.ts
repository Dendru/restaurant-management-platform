import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it, vi } from "vitest";
import { ReservationStatus } from "@/generated/prisma/client";
import {
  getAvailability,
  hasAvailableTable,
  intervalsOverlap,
} from "@/server/services/availability";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const now = Temporal.Instant.from("2026-11-01T08:00:00Z");
const nowDate = new Date(Number(now.epochMilliseconds));
const query = { date: "2026-11-02", guests: 2 };
const restaurant = {
  id: "restaurant-1",
  isActive: true,
  openTime: "10:00",
  closeTime: "12:00",
  slotIntervalMinutes: 30,
  defaultDurationMinutes: 60,
  timezone: "UTC",
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

function createDatabase(
  overrides: {
    restaurant?: unknown;
    tables?: unknown[];
    reservations?: unknown[];
  } = {},
) {
  const hasRestaurantOverride = Object.prototype.hasOwnProperty.call(
    overrides,
    "restaurant",
  );

  return {
    restaurant: {
      findFirst: vi
        .fn()
        .mockResolvedValue(
          hasRestaurantOverride ? overrides.restaurant : restaurant,
        ),
    },
    table: {
      findMany: vi
        .fn()
        .mockResolvedValue(
          overrides.tables ?? [{ id: "table-1", capacity: 2 }],
        ),
    },
    reservation: {
      findMany: vi.fn().mockResolvedValue(overrides.reservations ?? []),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  } as unknown as NonNullable<Parameters<typeof getAvailability>[1]>;
}

describe("availability service", () => {
  it("applies capacity and permits adjacent, non-overlapping intervals", () => {
    const requested = {
      time: "11:00",
      startsAt: new Date("2026-11-02T11:00:00Z"),
      endsAt: new Date("2026-11-02T12:00:00Z"),
    };
    const adjacent = {
      tableId: "table-1",
      startsAt: new Date("2026-11-02T10:00:00Z"),
      endsAt: new Date("2026-11-02T11:00:00Z"),
      status: ReservationStatus.CONFIRMED,
      holdExpiresAt: null,
    };

    expect(intervalsOverlap(adjacent, requested)).toBe(false);
    expect(
      hasAvailableTable(
        [{ id: "table-1", capacity: 1 }],
        [],
        requested,
        2,
        nowDate,
      ),
    ).toBe(false);
    expect(
      hasAvailableTable(
        [{ id: "table-1", capacity: 2 }],
        [adjacent],
        requested,
        2,
        nowDate,
      ),
    ).toBe(true);
  });

  it("returns only slots whose tables have no blocking overlap", async () => {
    const database = createDatabase({
      reservations: [
        {
          tableId: "table-1",
          startsAt: new Date("2026-11-02T10:00:00Z"),
          endsAt: new Date("2026-11-02T11:00:00Z"),
          status: ReservationStatus.PENDING,
          holdExpiresAt: new Date("2026-11-01T08:10:00Z"),
        },
      ],
    });

    const result = await getAvailability(query, database, now);

    expect(result.slots).toEqual([{ time: "11:00" }]);
    expect(database.table.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          capacity: { gte: 2 },
          zone: { isActive: true },
        }),
      }),
    );
  });

  it("expires stale PENDING holds before reading availability", async () => {
    const database = createDatabase({
      reservations: [
        {
          tableId: "table-1",
          startsAt: new Date("2026-11-02T10:00:00Z"),
          endsAt: new Date("2026-11-02T11:00:00Z"),
          status: ReservationStatus.PENDING,
          holdExpiresAt: new Date("2026-11-01T07:59:00Z"),
        },
      ],
    });

    const result = await getAvailability(query, database, now);

    expect(result.slots).toHaveLength(3);
    expect(database.reservation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            expect.objectContaining({
              restaurantId: "restaurant-1",
              tableId: { in: ["table-1"] },
            }),
            expect.objectContaining({
              status: ReservationStatus.PENDING,
              OR: expect.any(Array),
            }),
          ],
        },
        data: { status: ReservationStatus.CANCELLED },
      }),
    );
    expect(database.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([
            expect.objectContaining({
              OR: expect.arrayContaining([
                { status: ReservationStatus.CONFIRMED },
                {
                  status: ReservationStatus.PENDING,
                  holdExpiresAt: { gt: nowDate },
                },
              ]),
            }),
          ]),
        }),
      }),
    );
  });

  it("does not block a slot for PENDING reservations without a hold deadline", async () => {
    const database = createDatabase({
      reservations: [
        {
          tableId: "table-1",
          startsAt: new Date("2026-11-02T10:00:00Z"),
          endsAt: new Date("2026-11-02T11:00:00Z"),
          status: ReservationStatus.PENDING,
          holdExpiresAt: null,
        },
      ],
    });

    const result = await getAvailability(query, database, now);

    expect(result.slots).toHaveLength(3);
  });

  it("treats the exact expiry instant as expired", () => {
    const requested = {
      time: "10:00",
      startsAt: new Date("2026-11-02T10:00:00Z"),
      endsAt: new Date("2026-11-02T11:00:00Z"),
    };
    const expiredAtBoundary = {
      tableId: "table-1",
      startsAt: requested.startsAt,
      endsAt: requested.endsAt,
      status: ReservationStatus.PENDING,
      holdExpiresAt: nowDate,
    };
    const stillActive = {
      ...expiredAtBoundary,
      holdExpiresAt: new Date(nowDate.getTime() + 1),
    };

    expect(
      hasAvailableTable(
        [{ id: "table-1", capacity: 2 }],
        [expiredAtBoundary],
        requested,
        2,
        nowDate,
      ),
    ).toBe(true);
    expect(
      hasAvailableTable(
        [{ id: "table-1", capacity: 2 }],
        [stillActive],
        requested,
        2,
        nowDate,
      ),
    ).toBe(false);
  });

  it("never expires CONFIRMED reservations, whatever their hold field says", async () => {
    const database = createDatabase({
      reservations: [
        {
          tableId: "table-1",
          startsAt: new Date("2026-11-02T10:00:00Z"),
          endsAt: new Date("2026-11-02T11:00:00Z"),
          status: ReservationStatus.CONFIRMED,
          holdExpiresAt: new Date("2026-11-01T07:00:00Z"),
        },
      ],
    });

    const result = await getAvailability(query, database, now);

    expect(result.slots).toEqual([{ time: "11:00" }]);
  });

  it.each([
    ReservationStatus.CANCELLED,
    ReservationStatus.COMPLETED,
    ReservationStatus.NO_SHOW,
  ])("does not block a slot for %s reservations", async (status) => {
    const database = createDatabase({
      reservations: [
        {
          tableId: "table-1",
          startsAt: new Date("2026-11-02T10:00:00Z"),
          endsAt: new Date("2026-11-02T11:00:00Z"),
          status,
          holdExpiresAt: null,
        },
      ],
    });

    const result = await getAvailability(query, database, now);

    expect(result.slots).toHaveLength(3);
  });

  it("returns no slots when active zones have no suitable active tables", async () => {
    const database = createDatabase({ tables: [] });

    const result = await getAvailability(query, database, now);

    expect(result.slots).toEqual([]);
    expect(database.reservation.updateMany).not.toHaveBeenCalled();
    expect(database.reservation.findMany).not.toHaveBeenCalled();
  });

  it("rejects past dates using the restaurant timezone", async () => {
    const database = createDatabase();

    await expect(
      getAvailability({ date: "2026-10-31", guests: 2 }, database, now),
    ).rejects.toMatchObject({ code: "DATE_IN_PAST", status: 400 });
  });

  it("does not offer slots when the restaurant is inactive", async () => {
    const database = createDatabase({ restaurant: null });

    await expect(getAvailability(query, database, now)).rejects.toMatchObject({
      code: "RESTAURANT_UNAVAILABLE",
      status: 503,
    });
  });
});
