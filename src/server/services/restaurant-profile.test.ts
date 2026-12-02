import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicRestaurantProfile } from "@/server/services/restaurant-profile";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

describe("getPublicRestaurantProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns public fields plus the largest active table capacity", async () => {
    const database = {
      restaurant: {
        findFirst: vi.fn().mockResolvedValue({
          name: "Tablehouse Demo",
          openTime: "10:00",
          closeTime: "23:00",
          timezone: "Europe/Moscow",
          tables: [{ capacity: 2 }, { capacity: 12 }, { capacity: 4 }],
        }),
      },
    } as unknown as NonNullable<
      Parameters<typeof getPublicRestaurantProfile>[0]
    >;

    await expect(getPublicRestaurantProfile(database)).resolves.toEqual({
      name: "Tablehouse Demo",
      openTime: "10:00",
      closeTime: "23:00",
      timezone: "Europe/Moscow",
      maxPartySize: 12,
    });
    expect(database.restaurant.findFirst).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
      select: {
        name: true,
        openTime: true,
        closeTime: true,
        timezone: true,
        tables: {
          where: { isActive: true, zone: { isActive: true } },
          select: { capacity: true },
        },
      },
    });
  });

  it("never advertises more than the schema allows", async () => {
    const database = {
      restaurant: {
        findFirst: vi.fn().mockResolvedValue({
          name: "Big",
          openTime: "10:00",
          closeTime: "23:00",
          timezone: "UTC",
          tables: [{ capacity: 40 }],
        }),
      },
    } as unknown as NonNullable<
      Parameters<typeof getPublicRestaurantProfile>[0]
    >;

    await expect(getPublicRestaurantProfile(database)).resolves.toMatchObject({
      maxPartySize: 12,
    });
  });

  it("returns null when no active restaurant exists", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(null) },
    } as unknown as NonNullable<
      Parameters<typeof getPublicRestaurantProfile>[0]
    >;

    await expect(getPublicRestaurantProfile(database)).resolves.toBeNull();
  });
});
