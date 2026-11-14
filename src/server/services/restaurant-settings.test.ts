import { describe, expect, it, vi } from "vitest";
import {
  getRestaurantSettings,
  updateRestaurantSettings,
  type RestaurantSettingsDatabase,
} from "@/server/services/restaurant-settings";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const restaurant = {
  id: "restaurant-1",
  name: "Tablehouse",
  openTime: "10:00",
  closeTime: "23:00",
  timezone: "Europe/Moscow",
  slotIntervalMinutes: 30,
  defaultDurationMinutes: 120,
  isActive: false,
};

describe("restaurant settings service", () => {
  it("returns settings even when the restaurant is deactivated", async () => {
    const database = {
      restaurant: { findFirst: vi.fn().mockResolvedValue(restaurant) },
    } as unknown as RestaurantSettingsDatabase;

    const result = await getRestaurantSettings(database);

    expect(result).toEqual({
      id: "restaurant-1",
      name: "Tablehouse",
      openTime: "10:00",
      closeTime: "23:00",
      timezone: "Europe/Moscow",
      slotIntervalMinutes: 30,
      defaultDurationMinutes: 120,
      isActive: false,
    });
    expect(database.restaurant.findFirst).toHaveBeenCalledWith({
      orderBy: { createdAt: "asc" },
    });
  });

  it("persists validated settings on the managed restaurant", async () => {
    const updated = {
      ...restaurant,
      openTime: "09:00",
      closeTime: "22:00",
      timezone: "Asia/Yekaterinburg",
      slotIntervalMinutes: 15,
      defaultDurationMinutes: 90,
      isActive: true,
    };
    const update = vi.fn().mockResolvedValue(updated);
    const database = {
      restaurant: {
        findFirst: vi.fn().mockResolvedValue(restaurant),
        update,
      },
    } as unknown as RestaurantSettingsDatabase;

    const result = await updateRestaurantSettings(
      {
        openTime: "09:00",
        closeTime: "22:00",
        timezone: "Asia/Yekaterinburg",
        slotIntervalMinutes: 15,
        defaultDurationMinutes: 90,
        isActive: true,
      },
      database,
    );

    expect(result).toMatchObject({
      openTime: "09:00",
      closeTime: "22:00",
      isActive: true,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "restaurant-1" },
      data: {
        openTime: "09:00",
        closeTime: "22:00",
        timezone: "Asia/Yekaterinburg",
        slotIntervalMinutes: 15,
        defaultDurationMinutes: 90,
        isActive: true,
      },
    });
  });
});