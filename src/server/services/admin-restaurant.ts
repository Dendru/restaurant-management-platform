import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { ServiceError } from "@/server/services/errors";

export type AdminRestaurantDatabase = Pick<PrismaClient, "restaurant">;

/**
 * Returns the managed restaurant regardless of its `isActive` flag.
 *
 * Admin screens must keep working when the restaurant is deactivated,
 * otherwise a manager could switch bookings off and never switch them back on.
 * Public availability/booking flows still require `isActive: true`.
 */
export async function getAdminRestaurant(
  database: AdminRestaurantDatabase | Prisma.TransactionClient,
) {
  const restaurant = await database.restaurant.findFirst({
    orderBy: { createdAt: "asc" },
  });

  if (!restaurant) {
    throw new ServiceError(
      "RESTAURANT_UNAVAILABLE",
      "Ресторан ещё не настроен",
      503,
    );
  }

  return restaurant;
}