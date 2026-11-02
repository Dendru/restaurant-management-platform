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
    };

    expect(intervalsOverlap(adjacent, requested)).toBe(false);
    expect(
      hasAvailableTable([{ id: "table-1", capacity: 1 }], [], requested, 2),
    ).toBe(false);
    expect(
      hasAvailableTable(
        [{ id: "table-1", capacity: 2 }],
        [adjacent],
        requested,
        2,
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
