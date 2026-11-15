import { describe, expect, it, vi } from "vitest";
import { ReservationStatus } from "@/generated/prisma/client";
import {
  createAdminTable,
  createAdminZone,
  deleteAdminTable,
  deleteAdminZone,
  getAdminFloor,
  saveAdminFloorLayout,
  updateAdminTable,
  updateAdminZone,
  type AdminFloorDatabase,
  type AdminFloorMutationDatabase,
} from "@/server/services/admin-floor";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const restaurant = {
  id: "restaurant-1",
  timezone: "Europe/Moscow",
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

const zone = { id: "zone-1", name: "Основной зал", isActive: true };

function prismaError(code: string) {
  return Object.assign(new Error(code), { code });
}

function tableRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "table-1",
    name: "T1",
    capacity: 4,
    isActive: true,
    posX: 24,
    posY: 24,
    width: 96,
    height: 96,
    shape: "ROUND",
    zone,
    ...overrides,
  };
}

function reservationRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "reservation-1",
    tableId: "table-1",
    status: ReservationStatus.CONFIRMED,
    startsAt: new Date("2026-11-03T09:00:00Z"),
    endsAt: new Date("2026-11-03T11:00:00Z"),
    guestCount: 3,
    ...overrides,
  };
}

describe("admin floor service", () => {
  it("lists zones with layouts and current occupancy", async () => {
    const zones = [
      zone,
      { id: "zone-2", name: "Терраса", isActive: false },
    ];
    const tables = [
      tableRecord(),
      tableRecord({
        id: "table-2",
        name: "T2",
        isActive: false,
        posX: 200,
        posY: 120,
        width: 120,
        height: 80,
        shape: "RECT",
        zone: { id: "zone-2", name: "Терраса", isActive: false },
      }),
    ];
    const reservation = reservationRecord();
    const reservationFindMany = vi.fn().mockResolvedValue([reservation]);
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findMany: vi.fn().mockResolvedValue(zones) },
      table: { findMany: vi.fn().mockResolvedValue(tables) },
      reservation: { findMany: reservationFindMany },
    } as unknown as AdminFloorDatabase;
    const now = new Date("2026-11-03T10:00:00Z");

    const result = await getAdminFloor(database, now);

    expect(result.timezone).toBe("Europe/Moscow");
    expect(result.asOf).toBe(now.toISOString());
    expect(result.zones).toEqual([
      { ...zones[0], tableCount: 1, activeTableCount: 1 },
      { ...zones[1], tableCount: 1, activeTableCount: 0 },
    ]);
    expect(result.tables[0]).toMatchObject({
      id: "table-1",
      layout: {
        posX: 24,
        posY: 24,
        width: 96,
        height: 96,
        shape: "ROUND",
      },
      occupancy: {
        status: "OCCUPIED",
        reservation: {
          id: "reservation-1",
          status: ReservationStatus.CONFIRMED,
          guestCount: 3,
          startsAt: "2026-11-03T09:00:00.000Z",
          endsAt: "2026-11-03T11:00:00.000Z",
        },
      },
    });
    expect(result.tables[1]).toMatchObject({
      layout: { posX: 200, posY: 120, width: 120, height: 80, shape: "RECT" },
      occupancy: { status: "FREE", reservation: null },
    });
    expect(reservationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { tableId: { in: ["table-1", "table-2"] } },
            { startsAt: { lte: now } },
            { endsAt: { gt: now } },
            expect.objectContaining({ OR: expect.any(Array) }),
          ],
        },
      }),
    );
  });

  it("creates a zone for the managed restaurant and maps duplicate names", async () => {
    const create = vi.fn().mockResolvedValue({
      id: "zone-1",
      name: "Основной зал",
      isActive: true,
    });
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { create },
    } as unknown as AdminFloorDatabase;

    await createAdminZone({ name: "Основной зал", isActive: true }, database);

    expect(create).toHaveBeenCalledWith({
      data: {
        name: "Основной зал",
        isActive: true,
        restaurantId: "restaurant-1",
      },
      select: { id: true, name: true, isActive: true },
    });

    create.mockRejectedValueOnce(prismaError("P2002"));
    await expect(
      createAdminZone({ name: "Основной зал", isActive: true }, database),
    ).rejects.toMatchObject({ code: "DUPLICATE_NAME", status: 409 });
  });

  it("rejects renaming a missing zone with 404", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as AdminFloorDatabase;

    await expect(
      updateAdminZone("zone-404", { name: "Новая", isActive: true }, database),
    ).rejects.toMatchObject({ code: "ZONE_NOT_FOUND", status: 404 });
  });

  it("refuses to delete a zone that still contains tables", async () => {
    const remove = vi.fn();
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: {
        findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }),
        delete: remove,
      },
      table: { count: vi.fn().mockResolvedValue(2) },
    } as unknown as AdminFloorDatabase;

    await expect(deleteAdminZone("zone-1", database)).rejects.toMatchObject({
      code: "ZONE_HAS_TABLES",
      status: 409,
      details: { tableCount: 2 },
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("maps a racing table insert to ZONE_HAS_TABLES on delete", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: {
        findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }),
        delete: vi.fn().mockRejectedValue(prismaError("P2003")),
      },
      table: { count: vi.fn().mockResolvedValue(0) },
    } as unknown as AdminFloorDatabase;

    await expect(deleteAdminZone("zone-1", database)).rejects.toMatchObject({
      code: "ZONE_HAS_TABLES",
      status: 409,
    });
  });

  it("creates a table only inside a zone owned by the restaurant", async () => {
    const create = vi.fn();
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findFirst: vi.fn().mockResolvedValue(null) },
      table: { create },
    } as unknown as AdminFloorDatabase;

    await expect(
      createAdminTable(
        {
          name: "T1",
          capacity: 2,
          zoneId: "00000000-0000-4000-8000-000000000030",
          isActive: true,
        },
        database,
      ),
    ).rejects.toMatchObject({ code: "INVALID_ZONE", status: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it("places a new table on the first free slot inside its zone", async () => {
    const create = vi
      .fn()
      .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve(tableRecord(data)),
      );
    const findMany = vi.fn().mockResolvedValue([
      { posX: 24, posY: 24, width: 96, height: 96 },
    ]);
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }) },
      table: { findMany, create },
    } as unknown as AdminFloorDatabase;

    const result = await createAdminTable(
      {
        name: "T1",
        capacity: 2,
        zoneId: "00000000-0000-4000-8000-000000000030",
        isActive: true,
      },
      database,
    );

    expect(findMany).toHaveBeenCalledWith({
      where: { zoneId: "00000000-0000-4000-8000-000000000030" },
      select: { posX: true, posY: true, width: true, height: true },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "T1",
        capacity: 2,
        isActive: true,
        zoneId: "00000000-0000-4000-8000-000000000030",
        restaurantId: "restaurant-1",
        posX: 168,
        posY: 24,
        width: 96,
        height: 96,
        shape: "ROUND",
      }),
      select: expect.any(Object),
    });
    expect(result.occupancy).toEqual({ status: "FREE", reservation: null });
  });

  it("clamps an explicitly supplied table layout to the canvas", async () => {
    const create = vi
      .fn()
      .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve(tableRecord(data)),
      );
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }) },
      table: { findMany: vi.fn(), create },
    } as unknown as AdminFloorDatabase;

    await createAdminTable(
      {
        name: "T1",
        capacity: 2,
        zoneId: "00000000-0000-4000-8000-000000000030",
        isActive: true,
        layout: {
          posX: 1190,
          posY: -10,
          width: 300,
          height: 40,
          shape: "RECT",
        },
      },
      database,
    );

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        posX: 980,
        posY: 0,
        width: 220,
        height: 48,
        shape: "RECT",
      }),
      select: expect.any(Object),
    });
  });

  function createUpdateTransaction(
    overrides: {
      table?: unknown;
      blocking?: unknown[];
      activeReservation?: unknown;
      updated?: unknown;
    } = {},
  ) {
    const tx = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      table: {
        findFirst: vi
          .fn()
          .mockResolvedValue(overrides.table ?? { id: "table-1" }),
        update: vi.fn().mockResolvedValue(
          overrides.updated ??
            tableRecord({
              name: "T1",
              capacity: 4,
              zone: { id: "zone-1", name: "Зал", isActive: true },
            }),
        ),
      },
      zone: { findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }) },
      reservation: {
        findMany: vi.fn().mockResolvedValue(overrides.blocking ?? []),
        findFirst: vi
          .fn()
          .mockResolvedValue(overrides.activeReservation ?? null),
      },
    };
    const database = {
      $transaction: vi.fn(
        async (callback: (transaction: typeof tx) => unknown) => callback(tx),
      ),
    } as unknown as AdminFloorMutationDatabase;

    return { database, tx };
  }

  it("blocks shrinking capacity below active reservations inside a serializable transaction", async () => {
    const { database, tx } = createUpdateTransaction({
      blocking: [{ guestCount: 6 }],
    });

    await expect(
      updateAdminTable(
        "table-1",
        {
          name: "T1",
          capacity: 4,
          zoneId: "00000000-0000-4000-8000-000000000030",
          isActive: true,
        },
        database,
        new Date("2026-11-03T10:00:00Z"),
      ),
    ).rejects.toMatchObject({
      code: "TABLE_CAPACITY_TOO_SMALL",
      status: 409,
      details: { capacity: 4, requiredCapacity: 6 },
    });
    expect(tx.table.update).not.toHaveBeenCalled();
    expect(database.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "Serializable" }),
    );
    expect(tx.reservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { tableId: "table-1", guestCount: { gt: 4 } },
            expect.objectContaining({ OR: expect.any(Array) }),
          ],
        },
      }),
    );
  });

  it("updates capacity atomically and returns the current occupancy", async () => {
    const activeReservation = reservationRecord();
    const { database, tx } = createUpdateTransaction({ activeReservation });

    const result = await updateAdminTable(
      "table-1",
      {
        name: "T1",
        capacity: 4,
        zoneId: "00000000-0000-4000-8000-000000000030",
        isActive: true,
      },
      database,
      new Date("2026-11-03T10:00:00Z"),
    );

    expect(result).toMatchObject({
      id: "table-1",
      capacity: 4,
      occupancy: {
        status: "OCCUPIED",
        reservation: { id: "reservation-1" },
      },
    });
    expect(tx.reservation.findMany).toHaveBeenCalled();
    expect(tx.reservation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            { tableId: "table-1" },
            { startsAt: { lte: expect.any(Date) } },
            { endsAt: { gt: expect.any(Date) } },
            expect.objectContaining({ OR: expect.any(Array) }),
          ],
        },
      }),
    );
    expect(tx.table.update).toHaveBeenCalledWith({
      where: { id: "table-1" },
      data: {
        name: "T1",
        capacity: 4,
        isActive: true,
        zoneId: "00000000-0000-4000-8000-000000000030",
      },
      select: expect.any(Object),
    });
  });

  it("retries a serializable capacity update after a write conflict", async () => {
    const { database, tx } = createUpdateTransaction();
    const transaction = database.$transaction as unknown as ReturnType<
      typeof vi.fn
    >;
    transaction
      .mockRejectedValueOnce(
        Object.assign(new Error("conflict"), { code: "40001" }),
      )
      .mockImplementationOnce(
        async (callback: (transaction: typeof tx) => unknown) =>
          callback(tx),
      );

    await expect(
      updateAdminTable(
        "table-1",
        {
          name: "T1",
          capacity: 4,
          zoneId: "00000000-0000-4000-8000-000000000030",
          isActive: true,
        },
        database,
      ),
    ).resolves.toMatchObject({ id: "table-1" });
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  function createLayoutTransaction(
    overrides: {
      zones?: unknown[];
      tables?: unknown[];
      update?: ReturnType<typeof vi.fn>;
    } = {},
  ) {
    const update =
      overrides.update ?? vi.fn().mockResolvedValue(tableRecord());
    const tx = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: {
        findMany: vi.fn().mockResolvedValue(
          overrides.zones ?? [zone, { id: "zone-2", name: "Терраса", isActive: true }],
        ),
      },
      table: {
        findMany: vi.fn().mockResolvedValue(
          overrides.tables ?? [
            tableRecord(),
            tableRecord({ id: "table-2", name: "T2" }),
          ],
        ),
        update,
      },
      reservation: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const database = {
      $transaction: vi.fn(
        async (callback: (transaction: typeof tx) => unknown) => callback(tx),
      ),
    } as unknown as AdminFloorDatabase & AdminFloorMutationDatabase;

    return { database, tx, update };
  }

  it("saves dragged positions and zone moves in one transaction", async () => {
    const { database, tx, update } = createLayoutTransaction();
    const now = new Date("2026-11-03T10:00:00Z");

    const result = await saveAdminFloorLayout(
      {
        tables: [
          {
            id: "table-1",
            zoneId: "zone-2",
            posX: 320,
            posY: 160,
            width: 120,
            height: 96,
            shape: "RECT",
          },
          {
            id: "table-2",
            zoneId: "zone-1",
            posX: 40,
            posY: 56,
            width: 96,
            height: 96,
            shape: "ROUND",
          },
        ],
      },
      database,
      now,
    );

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.zone.findMany).toHaveBeenCalledWith({
      where: {
        restaurantId: "restaurant-1",
        id: { in: ["zone-2", "zone-1"] },
      },
      select: { id: true },
    });
    expect(tx.table.findMany).toHaveBeenCalledWith({
      where: {
        restaurantId: "restaurant-1",
        id: { in: ["table-1", "table-2"] },
      },
      select: { id: true },
    });
    expect(update).toHaveBeenNthCalledWith(1, {
      where: { id: "table-1" },
      data: {
        zoneId: "zone-2",
        posX: 320,
        posY: 160,
        width: 120,
        height: 96,
        shape: "RECT",
      },
    });
    expect(update).toHaveBeenNthCalledWith(2, {
      where: { id: "table-2" },
      data: {
        zoneId: "zone-1",
        posX: 40,
        posY: 56,
        width: 96,
        height: 96,
        shape: "ROUND",
      },
    });
    expect(result.timezone).toBe("Europe/Moscow");
  });

  it("rejects a layout that references a zone from another restaurant", async () => {
    const { database, update } = createLayoutTransaction({
      zones: [zone],
    });

    await expect(
      saveAdminFloorLayout(
        {
          tables: [
            {
              id: "table-1",
              zoneId: "00000000-0000-4000-8000-000000000099",
              posX: 24,
              posY: 24,
              width: 96,
              height: 96,
              shape: "ROUND",
            },
          ],
        },
        database,
      ),
    ).rejects.toMatchObject({ code: "INVALID_ZONE", status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects a layout that references a table from another restaurant", async () => {
    const { database, update } = createLayoutTransaction({
      zones: [zone],
      tables: [],
    });

    await expect(
      saveAdminFloorLayout(
        {
          tables: [
            {
              id: "table-1",
              zoneId: "zone-1",
              posX: 24,
              posY: 24,
              width: 96,
              height: 96,
              shape: "ROUND",
            },
          ],
        },
        database,
      ),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND", status: 404 });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects duplicate table ids before opening a transaction", async () => {
    const { database } = createLayoutTransaction();
    const table = {
      id: "table-1",
      zoneId: "zone-1",
      posX: 24,
      posY: 24,
      width: 96,
      height: 96,
      shape: "ROUND" as const,
    };

    await expect(
      saveAdminFloorLayout({ tables: [table, table] }, database),
    ).rejects.toMatchObject({ code: "INVALID_LAYOUT", status: 400 });
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it("propagates a failed update so the single transaction rolls back", async () => {
    const update = vi
      .fn()
      .mockResolvedValueOnce(tableRecord())
      .mockRejectedValueOnce(new Error("database unavailable"));
    const { database } = createLayoutTransaction({ update });

    await expect(
      saveAdminFloorLayout(
        {
          tables: [
            {
              id: "table-1",
              zoneId: "zone-1",
              posX: 24,
              posY: 24,
              width: 96,
              height: 96,
              shape: "ROUND",
            },
            {
              id: "table-2",
              zoneId: "zone-1",
              posX: 200,
              posY: 24,
              width: 96,
              height: 96,
              shape: "ROUND",
            },
          ],
        },
        database,
      ),
    ).rejects.toThrow("database unavailable");

    expect(database.$transaction).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("refuses to delete a table that has reservation history", async () => {
    const remove = vi.fn();
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      table: {
        findFirst: vi.fn().mockResolvedValue({ id: "table-1" }),
        delete: remove,
      },
      reservation: { count: vi.fn().mockResolvedValue(1) },
    } as unknown as AdminFloorDatabase;

    await expect(deleteAdminTable("table-1", database)).rejects.toMatchObject({
      code: "TABLE_HAS_RESERVATIONS",
      status: 409,
    });
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes an unused table", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      table: {
        findFirst: vi.fn().mockResolvedValue({ id: "table-1" }),
        delete: vi.fn().mockResolvedValue({ id: "table-1" }),
      },
      reservation: { count: vi.fn().mockResolvedValue(0) },
    } as unknown as AdminFloorDatabase;

    await expect(deleteAdminTable("table-1", database)).resolves.toEqual({
      id: "table-1",
    });
  });

  it("maps a reservation inserted during the delete to TABLE_HAS_RESERVATIONS", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      table: {
        findFirst: vi.fn().mockResolvedValue({ id: "table-1" }),
        // The restrictive foreign key rejects the delete when a concurrent
        // booking referenced the table after the count query.
        delete: vi.fn().mockRejectedValue(prismaError("P2003")),
      },
      reservation: { count: vi.fn().mockResolvedValue(0) },
    } as unknown as AdminFloorDatabase;

    await expect(deleteAdminTable("table-1", database)).rejects.toMatchObject({
      code: "TABLE_HAS_RESERVATIONS",
      status: 409,
    });
  });
});
