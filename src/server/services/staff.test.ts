import { describe, expect, it, vi } from "vitest";
import {
  createAdminStaff,
  listAdminStaff,
  updateAdminStaff,
  updateAdminStaffPassword,
  type StaffDatabase,
  type StaffMutationDatabase,
} from "@/server/services/staff";

const bcryptMocks = vi.hoisted(() => ({
  hash: vi.fn(async () => "hashed-password"),
}));

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("bcryptjs", () => ({ hash: bcryptMocks.hash }));

const createdAt = new Date("2026-11-01T10:00:00.000Z");
const updatedAt = new Date("2026-11-02T10:00:00.000Z");

function staffRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "staff-1",
    email: "manager@tablehouse.test",
    role: "MANAGER" as const,
    isActive: true,
    createdAt,
    updatedAt,
    ...overrides,
  };
}

function prismaError(code: string) {
  return Object.assign(new Error(code), { code });
}

describe("staff service", () => {
  it("lists staff oldest first and flags the only active owner", async () => {
    const database = {
      staffUser: {
        findMany: vi.fn().mockResolvedValue([
          staffRecord({ id: "owner-1", role: "OWNER" }),
          staffRecord({ id: "host-1", role: "HOST", isActive: false }),
        ]),
        count: vi.fn().mockResolvedValue(1),
      },
    } as unknown as StaffDatabase;

    const result = await listAdminStaff(database);

    expect(result).toEqual([
      {
        id: "owner-1",
        email: "manager@tablehouse.test",
        role: "OWNER",
        isActive: true,
        isLastOwner: true,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
      },
      {
        id: "host-1",
        email: "manager@tablehouse.test",
        role: "HOST",
        isActive: false,
        isLastOwner: false,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
      },
    ]);
  });

  it("hashes the password with a strong cost before creating a staff member", async () => {
    const created = staffRecord({ role: "OWNER" });
    const database = {
      staffUser: {
        create: vi.fn().mockResolvedValue(created),
        count: vi.fn().mockResolvedValue(1),
      },
    } as unknown as StaffDatabase;

    const result = await createAdminStaff(
      {
        email: "owner@tablehouse.test",
        password: "very-long-password",
        role: "OWNER",
      },
      database,
    );

    expect(bcryptMocks.hash).toHaveBeenCalledWith("very-long-password", 12);
    expect(database.staffUser.create).toHaveBeenCalledWith({
      data: {
        email: "owner@tablehouse.test",
        passwordHash: "hashed-password",
        role: "OWNER",
      },
      select: expect.any(Object),
    });
    expect(result.isLastOwner).toBe(true);
  });

  it("reports duplicate emails as a conflict instead of a raw database error", async () => {
    const database = {
      staffUser: {
        create: vi.fn().mockRejectedValue(prismaError("P2002")),
      },
    } as unknown as StaffDatabase;

    await expect(
      createAdminStaff(
        { email: "manager@tablehouse.test", password: "long-password", role: "HOST" },
        database,
      ),
    ).rejects.toMatchObject({ code: "DUPLICATE_EMAIL", status: 409 });
  });

  describe("updateAdminStaff", () => {
    function transactionDatabase(options: {
      staff: ReturnType<typeof staffRecord> | null;
      owners: Array<{ id: string }>;
      updated?: ReturnType<typeof staffRecord>;
    }) {
      const transaction = {
        staffUser: {
          findUnique: vi.fn().mockResolvedValue(options.staff),
          update: vi
            .fn()
            .mockResolvedValue(options.updated ?? options.staff),
          count: vi.fn().mockResolvedValue(options.owners.length),
        },
        $queryRaw: vi.fn().mockResolvedValue(options.owners),
      };
      const database = {
        $transaction: vi.fn(async (callback: (client: unknown) => unknown) =>
          callback(transaction),
        ),
      } as unknown as StaffMutationDatabase;

      return { database, transaction };
    }

    it("promotes a manager to owner", async () => {
      const { database, transaction } = transactionDatabase({
        staff: staffRecord({ role: "MANAGER" }),
        owners: [{ id: "existing-owner" }, { id: "staff-1" }],
        updated: staffRecord({ role: "OWNER" }),
      });

      const result = await updateAdminStaff(
        "staff-1",
        { role: "OWNER" },
        database,
      );

      expect(transaction.staffUser.update).toHaveBeenCalledWith({
        where: { id: "staff-1" },
        data: { role: "OWNER" },
        select: expect.any(Object),
      });
      expect(transaction.$queryRaw).not.toHaveBeenCalled();
      expect(result.role).toBe("OWNER");
      expect(result.isLastOwner).toBe(false);
    });

    it("refuses to demote the last active owner", async () => {
      const { database, transaction } = transactionDatabase({
        staff: staffRecord({ role: "OWNER" }),
        owners: [{ id: "staff-1" }],
      });

      await expect(
        updateAdminStaff("staff-1", { role: "MANAGER" }, database),
      ).rejects.toMatchObject({ code: "LAST_OWNER", status: 409 });
      expect(transaction.staffUser.update).not.toHaveBeenCalled();
    });

    it("refuses to deactivate the last active owner", async () => {
      const { database, transaction } = transactionDatabase({
        staff: staffRecord({ role: "OWNER" }),
        owners: [{ id: "staff-1" }],
      });

      await expect(
        updateAdminStaff("staff-1", { isActive: false }, database),
      ).rejects.toMatchObject({ code: "LAST_OWNER", status: 409 });
      expect(transaction.staffUser.update).not.toHaveBeenCalled();
    });

    it("allows demoting one of several owners", async () => {
      const { database, transaction } = transactionDatabase({
        staff: staffRecord({ role: "OWNER" }),
        owners: [{ id: "staff-1" }, { id: "owner-2" }],
        updated: staffRecord({ role: "MANAGER" }),
      });

      const result = await updateAdminStaff(
        "staff-1",
        { role: "MANAGER" },
        database,
      );

      expect(transaction.$queryRaw).toHaveBeenCalledOnce();
      expect(transaction.staffUser.update).toHaveBeenCalledOnce();
      expect(result.role).toBe("MANAGER");
    });

    it("returns 404 for an unknown staff member", async () => {
      const { database } = transactionDatabase({
        staff: null,
        owners: [],
      });

      await expect(
        updateAdminStaff("missing", { isActive: false }, database),
      ).rejects.toMatchObject({ code: "STAFF_NOT_FOUND", status: 404 });
    });
  });

  it("updates a password with the same strong hashing cost", async () => {
    const database = {
      staffUser: { update: vi.fn().mockResolvedValue({ id: "staff-1" }) },
    } as unknown as StaffDatabase;

    await expect(
      updateAdminStaffPassword("staff-1", "another-long-password", database),
    ).resolves.toEqual({ id: "staff-1" });
    expect(bcryptMocks.hash).toHaveBeenCalledWith(
      "another-long-password",
      12,
    );
  });

  it("maps a missing password target to 404", async () => {
    const database = {
      staffUser: {
        update: vi.fn().mockRejectedValue(prismaError("P2025")),
      },
    } as unknown as StaffDatabase;

    await expect(
      updateAdminStaffPassword("missing", "another-long-password", database),
    ).rejects.toMatchObject({ code: "STAFF_NOT_FOUND", status: 404 });
  });
});
