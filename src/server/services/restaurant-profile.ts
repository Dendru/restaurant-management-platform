import type { PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export interface PublicRestaurantProfile {
  name: string;
  openTime: string;
  closeTime: string;
  timezone: string;
}

type RestaurantProfileDatabase = Pick<PrismaClient, "restaurant">;

export async function getPublicRestaurantProfile(
  database: RestaurantProfileDatabase = prisma,
): Promise<PublicRestaurantProfile | null> {
  return database.restaurant.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
    select: {
      name: true,
      openTime: true,
      closeTime: true,
      timezone: true,
    },
  });
}
