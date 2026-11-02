import { Temporal } from "@js-temporal/polyfill";
import { Prisma, ReservationStatus } from "@/generated/prisma/client";
import { createReservationSchema } from "@/schemas/reservation";
import {
  createReservation,
  type ReservationDatabase,
} from "@/server/services/reservations";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const now = Temporal.Instant.from("2026-11-01T08:00:00Z");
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
const input = createReservationSchema.parse({
  date: "2026-11-02",
  time: "10:00",
  guestCount: 2,
  customer: { name: "Анна Смирнова", phone: "+7 916 123-45-67" },
});

function createTransaction(
  overrides: {
    restaurant?: unknown;
    tables?: unknown[];
    reservations?: unknown[];
    customer?: unknown;
  } = {},
) {
  const reservationCreate = vi.fn(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: "reservation-1",
      confirmationCode: data.confirmationCode as string,
      startsAt: data.startsAt as Date,
      endsAt: data.endsAt as Date,
      guestCount: data.guestCount as number,
      status: data.status as ReservationStatus,
    }),
  );
  const customerCreate = vi.fn().mockResolvedValue({ id: "customer-new" });
  const transaction = {
    restaurant: {
      findFirst: vi.fn().mockResolvedValue(overrides.restaurant ?? restaurant),
    },
    table: {
      findMany: vi
        .fn()
        .mockResolvedValue(
          overrides.tables ?? [{ id: "table-small" }, { id: "table-large" }],
        ),
    },
    reservation: {
      findMany: vi.fn().mockResolvedValue(overrides.reservations ?? []),
      create: reservationCreate,
    },
    customer: {
      findFirst: vi.fn().mockResolvedValue(overrides.customer ?? null),
      create: customerCreate,
    },
  };
  const database = {
    $transaction: vi.fn(async (callback: (tx: typeof transaction) => unknown) =>
      callback(transaction),
    ),
  } as unknown as ReservationDatabase;

  return { database, transaction, reservationCreate, customerCreate };
}

describe("reservation service", () => {
  it("creates a pending reservation and assigns a suitable table in UTC", async () => {
    const { database, transaction, reservationCreate } = createTransaction();

    const result = await createReservation(input, database, now);

    expect(result.status).toBe(ReservationStatus.PENDING);
    expect(result.startsAt).toBe("2026-11-02T10:00:00.000Z");
    expect(result.endsAt).toBe("2026-11-02T11:00:00.000Z");
    expect(result.confirmationCode).toMatch(/^TH-[A-F0-9]{16}$/);
    expect(reservationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tableId: "table-small",
          customerId: "customer-new",
          status: ReservationStatus.PENDING,
          confirmationCode: result.confirmationCode,
        }),
      }),
    );
    expect(database.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
    );
    expect(transaction.customer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ normalizedPhone: "+79161234567" }),
      }),
    );
  });

  it("reuses an existing customer with the normalized phone", async () => {
    const { transaction, customerCreate, reservationCreate } =
      createTransaction({
        customer: { id: "customer-existing" },
      });

    await createReservation(
      input,
      {
        $transaction: vi.fn(
          async (callback: (tx: typeof transaction) => unknown) =>
            callback(transaction),
        ),
      } as unknown as ReservationDatabase,
      now,
    );

    expect(transaction.customer.findFirst).toHaveBeenCalledWith({
      where: { normalizedPhone: "+79161234567" },
    });
    expect(customerCreate).not.toHaveBeenCalled();
    expect(reservationCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ customerId: "customer-existing" }),
      }),
    );
  });

  it("rejects when there is no suitable active table", async () => {
    const { database } = createTransaction({ tables: [] });

    await expect(createReservation(input, database, now)).rejects.toMatchObject(
      {
        code: "NO_TABLE_AVAILABLE",
        status: 409,
      },
    );
  });

  it("rejects a conflicting booking and permits cancelled reservations", async () => {
    const conflict = {
      tableId: "table-small",
      startsAt: new Date("2026-11-02T09:30:00Z"),
      endsAt: new Date("2026-11-02T10:30:00Z"),
    };
    const { database } = createTransaction({
      tables: [{ id: "table-small" }],
      reservations: [{ ...conflict, status: ReservationStatus.CONFIRMED }],
    });

    await expect(createReservation(input, database, now)).rejects.toMatchObject(
      {
        code: "BOOKING_CONFLICT",
        status: 409,
      },
    );

    const cancelled = createTransaction({
      tables: [{ id: "table-small" }],
      reservations: [],
    });
    await expect(
      createReservation(input, cancelled.database, now),
    ).resolves.toMatchObject({
      status: ReservationStatus.PENDING,
    });
  });

  it("rejects past dates, past times, off-grid times, and closed hours", async () => {
    const { database, transaction } = createTransaction();

    await expect(
      createReservation({ ...input, date: "2026-10-31" }, database, now),
    ).rejects.toMatchObject({ code: "DATE_IN_PAST" });
    await expect(
      createReservation({ ...input, time: "09:00" }, database, now),
    ).rejects.toMatchObject({ code: "OUTSIDE_OPENING_HOURS" });
    await expect(
      createReservation({ ...input, time: "10:15" }, database, now),
    ).rejects.toMatchObject({ code: "OUTSIDE_OPENING_HOURS" });
    expect(transaction.table.findMany).not.toHaveBeenCalled();
  });

  it("retries serialization failures with a bounded number of attempts", async () => {
    const fixture = createTransaction();
    const transaction = fixture.transaction;
    let attempts = 0;
    const database = {
      $transaction: vi.fn(
        async (callback: (tx: typeof transaction) => unknown) => {
          attempts += 1;

          if (attempts === 1) {
            throw Object.assign(new Error("serialization failure"), {
              code: "P2034",
            });
          }

          return callback(transaction);
        },
      ),
    } as unknown as ReservationDatabase;

    await expect(
      createReservation(input, database, now),
    ).resolves.toMatchObject({
      status: ReservationStatus.PENDING,
    });
    expect(attempts).toBe(2);
  });

  it("returns a conflict after the retry limit is exhausted", async () => {
    const database = {
      $transaction: vi.fn(async () => {
        throw Object.assign(new Error("serialization failure"), {
          code: "P2034",
        });
      }),
    } as unknown as ReservationDatabase;

    await expect(createReservation(input, database, now)).rejects.toMatchObject(
      {
        code: "BOOKING_CONFLICT",
        status: 409,
      },
    );
    expect(database.$transaction).toHaveBeenCalledTimes(3);
  });
});
