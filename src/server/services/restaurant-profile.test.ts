import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublicRestaurantProfile } from "@/server/services/restaurant-profile";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

describe("getPublicRestaurantProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns only public fields from the active restaurant", async () => {
    const profile = {
      name: "Tablehouse Demo",
      openTime: "10:00",
      closeTime: "23:00",
      timezone: "Europe/Moscow",
    };
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(profile) },
    } as unknown as NonNullable<
      Parameters<typeof getPublicRestaurantProfile>[0]
    >;

    await expect(getPublicRestaurantProfile(database)).resolves.toEqual(
      profile,
    );
    expect(database.restaurant.findFirst).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
      select: {
        name: true,
        openTime: true,
        closeTime: true,
        timezone: true,
      },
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
