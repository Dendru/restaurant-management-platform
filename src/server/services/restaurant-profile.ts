import type { PrismaClient } from "@/generated/prisma/client";
import { MAX_PARTY_SIZE } from "@/schemas/reservation";
import { prisma } from "@/lib/prisma";

export interface PublicRestaurantProfile {
  name: string;
  openTime: string;
  closeTime: string;
  timezone: string;
  /**
   * Largest party the public form should offer. It is derived from the largest
   * active table so the form never promises a party size the floor cannot seat.
   */
  maxPartySize: number;
}

type RestaurantProfileDatabase = Pick<PrismaClient, "restaurant">;

export async function getPublicRestaurantProfile(
  database: RestaurantProfileDatabase = prisma,
): Promise<PublicRestaurantProfile | null> {
  const restaurant = await database.restaurant.findFirst({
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

  if (!restaurant) return null;

  const largestTable = restaurant.tables.reduce(
    (largest, table) => Math.max(largest, table.capacity),
    0,
  );

  return {
    name: restaurant.name,
    openTime: restaurant.openTime,
    closeTime: restaurant.closeTime,
    timezone: restaurant.timezone,
    // Fall back to the form's hard ceiling when the floor plan is empty: an
    // empty profile cannot offer a smaller number without hiding the form.
    maxPartySize: Math.max(
      1,
      Math.min(MAX_PARTY_SIZE, largestTable || MAX_PARTY_SIZE),
    ),
  };
}
