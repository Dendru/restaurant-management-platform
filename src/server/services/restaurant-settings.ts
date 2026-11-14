import type { PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { UpdateRestaurantSettingsInput } from "@/schemas/restaurant-settings";
import { getAdminRestaurant } from "@/server/services/admin-restaurant";

export type RestaurantSettingsDatabase = Pick<PrismaClient, "restaurant">;

export interface AdminRestaurantSettings {
  id: string;
  name: string;
  openTime: string;
  closeTime: string;
  timezone: string;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  isActive: boolean;
}

type RestaurantSettingsRecord = {
  id: string;
  name: string;
  openTime: string;
  closeTime: string;
  timezone: string;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  isActive: boolean;
};

function serializeSettings(
  restaurant: RestaurantSettingsRecord,
): AdminRestaurantSettings {
  return {
    id: restaurant.id,
    name: restaurant.name,
    openTime: restaurant.openTime,
    closeTime: restaurant.closeTime,
    timezone: restaurant.timezone,
    slotIntervalMinutes: restaurant.slotIntervalMinutes,
    defaultDurationMinutes: restaurant.defaultDurationMinutes,
    isActive: restaurant.isActive,
  };
}

export async function getRestaurantSettings(
  database: RestaurantSettingsDatabase = prisma,
): Promise<AdminRestaurantSettings> {
  return serializeSettings(await getAdminRestaurant(database));
}

export async function updateRestaurantSettings(
  input: UpdateRestaurantSettingsInput,
  database: RestaurantSettingsDatabase = prisma,
): Promise<AdminRestaurantSettings> {
  const restaurant = await getAdminRestaurant(database);

  const updated = await database.restaurant.update({
    where: { id: restaurant.id },
    data: {
      openTime: input.openTime,
      closeTime: input.closeTime,
      timezone: input.timezone,
      slotIntervalMinutes: input.slotIntervalMinutes,
      defaultDurationMinutes: input.defaultDurationMinutes,
      isActive: input.isActive,
    },
  });

  return serializeSettings(updated);
}