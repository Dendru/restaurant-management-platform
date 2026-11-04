import { Prisma, ReservationStatus } from "@/generated/prisma/client";
import { adminReservationsQuerySchema } from "@/schemas/admin";
import {
  getAdminDashboard,
  listAdminReservations,
  updateAdminReservationStatus,
  type AdminMutationDatabase,
} from "@/server/services/admin-reservations";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const restaurant = {
  id: "restaurant-1",
  timezone: "Europe/Moscow",
  createdAt: new Date("2026-01-01T00:00:00Z"),
};
const reservation = {
  id: "reservation-1",
  startsAt: new Date("2026-11-03T15:00:00.000Z"),
  endsAt: new Date("2026-11-03T17:00:00.000Z"),
  guestCount: 2,
  status: ReservationStatus.PENDING,
  comment: "У окна",
  customer: { name: "Анна Смирнова", phone: "+7 916 123-45-67" },
  table: { name: "Стол 01" },
};

function createTransaction(
  overrides: {
    current?: unknown;
    conflicting?: unknown;
    table?: unknown;
    updated?: unknown;
  } = {},
) {
  const tx = {
    restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
    reservation: {
      findUnique: vi.fn().mockResolvedValue(
        overrides.current ?? {
          id: "reservation-1",
          restaurantId: "restaurant-1",
          tableId: "table-1",
          startsAt: reservation.startsAt,
          endsAt: reservation.endsAt,
          status: ReservationStatus.PENDING,
        },
      ),
      findFirst: vi.fn().mockResolvedValue(overrides.conflicting ?? null),
      update: vi.fn().mockResolvedValue(
        overrides.updated ?? {
          ...reservation,
          status: ReservationStatus.CONFIRMED,
        },
      ),
    },
    table: {
      findFirst: vi
        .fn()
        .mockResolvedValue(overrides.table ?? { id: "table-1" }),
    },
  };
  const database = {
    $transaction: vi.fn(async (callback: (transaction: typeof tx) => unknown) =>
      callback(tx),
    ),
  } as unknown as AdminMutationDatabase;

  return { database, tx };
}

describe("admin reservation services", () => {
  it("counts statuses for a restaurant-local date and returns upcoming bookings", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      reservation: {
        groupBy: vi.fn().mockResolvedValue([
          { status: ReservationStatus.PENDING, _count: { _all: 2 } },
          { status: ReservationStatus.CONFIRMED, _count: { _all: 3 } },
          { status: ReservationStatus.CANCELLED, _count: { _all: 1 } },
        ]),
        findMany: vi.fn().mockResolvedValue([reservation]),
      },
    } as unknown as NonNullable<Parameters<typeof getAdminDashboard>[1]>;

    const result = await getAdminDashboard(
      "2026-11-03",
      database,
      new Date("2026-11-03T10:00:00.000Z"),
    );

    expect(result.totalBookings).toBe(6);
    expect(result.timezone).toBe("Europe/Moscow");
    expect(result.statusCounts).toEqual({
      PENDING: 2,
      CONFIRMED: 3,
      CANCELLED: 1,
      COMPLETED: 0,
      NO_SHOW: 0,
    });
    expect(database.reservation.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          startsAt: { gte: expect.any(Date), lt: expect.any(Date) },
        }),
      }),
    );
  });

  it("filters reservations by status, local date, guest name and phone", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      reservation: { findMany: vi.fn().mockResolvedValue([reservation]) },
    } as unknown as NonNullable<Parameters<typeof listAdminReservations>[1]>;
    const filters = adminReservationsQuerySchema.parse({
      status: "PENDING",
      date: "2026-11-03",
      search: "Анна",
    });

    const result = await listAdminReservations(filters, database);

    expect(result.timezone).toBe("Europe/Moscow");
    expect(result.reservations[0].customer.name).toBe("Анна Смирнова");
    expect(database.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: ReservationStatus.PENDING,
          startsAt: { gte: expect.any(Date), lt: expect.any(Date) },
          OR: [
            {
              customer: {
                is: { name: { contains: "Анна", mode: "insensitive" } },
              },
            },
            { customer: { is: { phone: { contains: "Анна" } } } },
          ],
        }),
      }),
    );
  });

  it("confirms a booking only after an in-transaction table conflict check", async () => {
    const { database, tx } = createTransaction();

    const result = await updateAdminReservationStatus(
      "reservation-1",
      ReservationStatus.CONFIRMED,
      database,
    );

    expect(result.status).toBe(ReservationStatus.CONFIRMED);
    expect(database.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
    );
    expect(tx.reservation.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: { not: "reservation-1" },
        tableId: "table-1",
        status: {
          in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED],
        },
        startsAt: { lt: reservation.endsAt },
        endsAt: { gt: reservation.startsAt },
      }),
      select: { id: true },
    });
    expect(tx.reservation.update).toHaveBeenCalledWith({
      where: { id: "reservation-1" },
      data: { status: ReservationStatus.CONFIRMED },
      select: expect.any(Object),
    });
  });

  it("rejects illegal transitions and terminal states", async () => {
    const { database, tx } = createTransaction();

    await expect(
      updateAdminReservationStatus(
        "reservation-1",
        ReservationStatus.COMPLETED,
        database,
      ),
    ).rejects.toMatchObject({ code: "INVALID_STATUS_TRANSITION", status: 409 });
    expect(tx.reservation.update).not.toHaveBeenCalled();

    const terminal = createTransaction({
      current: {
        id: "reservation-1",
        restaurantId: "restaurant-1",
        tableId: "table-1",
        startsAt: reservation.startsAt,
        endsAt: reservation.endsAt,
        status: ReservationStatus.CANCELLED,
      },
    });
    await expect(
      updateAdminReservationStatus(
        "reservation-1",
        ReservationStatus.CONFIRMED,
        terminal.database,
      ),
    ).rejects.toMatchObject({ code: "INVALID_STATUS_TRANSITION" });
  });

  it("refuses confirmation when an overlapping active reservation exists", async () => {
    const { database, tx } = createTransaction({
      conflicting: { id: "other-reservation" },
    });

    await expect(
      updateAdminReservationStatus(
        "reservation-1",
        ReservationStatus.CONFIRMED,
        database,
      ),
    ).rejects.toMatchObject({
      code: "BOOKING_CONFLICT",
      status: 409,
    });
    expect(tx.reservation.update).not.toHaveBeenCalled();
  });
});
