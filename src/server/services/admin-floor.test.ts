import { describe, expect, it, vi } from "vitest";
import {
  createAdminTable,
  createAdminZone,
  deleteAdminTable,
  deleteAdminZone,
  getAdminFloor,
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

function prismaError(code: string) {
  return Object.assign(new Error(code), { code });
}

describe("admin floor service", () => {
  it("lists zones with table counts and all tables", async () => {
    const zones = [
      { id: "zone-1", name: "Основной зал", isActive: true },
      { id: "zone-2", name: "Терраса", isActive: false },
    ];
    const tables = [
      {
        id: "table-1",
        name: "T1",
        capacity: 2,
        isActive: true,
        zone: { id: "zone-1", name: "Основной зал", isActive: true },
      },
      {
        id: "table-2",
        name: "T2",
        capacity: 4,
        isActive: false,
        zone: { id: "zone-1", name: "Основной зал", isActive: true },
      },
    ];
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findMany: vi.fn().mockResolvedValue(zones) },
      table: { findMany: vi.fn().mockResolvedValue(tables) },
    } as unknown as AdminFloorDatabase;

    const result = await getAdminFloor(database);

    expect(result.zones).toEqual([
      { ...zones[0], tableCount: 2, activeTableCount: 1 },
      { ...zones[1], tableCount: 0, activeTableCount: 0 },
    ]);
    expect(result.tables).toEqual(tables);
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

  it("creates a table with the selected zone", async () => {
    const table = {
      id: "table-1",
      name: "T1",
      capacity: 2,
      isActive: true,
      zone: { id: "zone-1", name: "Зал", isActive: true },
    };
    const create = vi.fn().mockResolvedValue(table);
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
      zone: { findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }) },
      table: { create },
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

    expect(result).toEqual(table);
    expect(create).toHaveBeenCalledWith({
      data: {
        name: "T1",
        capacity: 2,
        isActive: true,
        zoneId: "00000000-0000-4000-8000-000000000030",
        restaurantId: "restaurant-1",
      },
      select: expect.any(Object),
    });
  });

  function createUpdateTransaction(
    overrides: {
      table?: unknown;
      blocking?: unknown[];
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
          overrides.updated ?? {
            id: "table-1",
            name: "T1",
            capacity: 4,
            isActive: true,
            zone: { id: "zone-1", name: "Зал", isActive: true },
          },
        ),
      },
      zone: { findFirst: vi.fn().mockResolvedValue({ id: "zone-1" }) },
      reservation: {
        findMany: vi.fn().mockResolvedValue(overrides.blocking ?? []),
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

  it("updates capacity atomically when no blocking reservation exists", async () => {
    const { database, tx } = createUpdateTransaction();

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

    expect(result).toMatchObject({ id: "table-1", capacity: 4 });
    expect(tx.reservation.findMany).toHaveBeenCalled();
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
      .mockRejectedValueOnce(Object.assign(new Error("conflict"), { code: "40001" }))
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