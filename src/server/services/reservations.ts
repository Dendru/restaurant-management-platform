import { randomBytes } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import {
  Prisma,
  ReservationStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { CreateReservationInput } from "@/schemas/reservation";
import { ServiceError } from "@/server/services/errors";
import {
  databaseErrorCode,
  isRetryableTransactionError,
} from "@/server/services/prisma-errors";
import {
  blockingReservationFilter,
  expireStalePendingReservations,
  getPendingHoldExpiry,
  isBlockingReservation,
} from "@/server/services/reservation-hold";
import {
  getDailyTimeWindows,
  getLocalDateTimeInstant,
  isDateInRestaurantPast,
} from "@/server/services/restaurant-time";

const MAX_TRANSACTION_ATTEMPTS = 3;

export type ReservationDatabase = Pick<PrismaClient, "$transaction">;

export interface CreatedReservation {
  id: string;
  confirmationCode: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  status: ReservationStatus;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }

  return typeof error.code === "string" ? error.code : undefined;
}

function isForeignKeyConstraintError(error: unknown): boolean {
  // A table can be deleted between the availability read and the insert. The
  // restrictive foreign key rejects the insert; retrying re-evaluates the
  // table list instead of surfacing a raw database error.
  const code = databaseErrorCode(error);
  return code === "P2003" || code === "23503";
}

function isUniqueConstraintCollision(
  error: unknown,
  fields: readonly string[],
): boolean {
  if (
    errorCode(error) !== "P2002" ||
    typeof error !== "object" ||
    error === null
  ) {
    return false;
  }

  const target = "meta" in error ? error.meta : undefined;
  const targetText = JSON.stringify(target ?? "");
  return fields.some((field) => targetText.includes(field));
}

function createConfirmationCode(): string {
  return `TH-${randomBytes(8).toString("hex").toUpperCase()}`;
}

export async function createReservation(
  input: CreateReservationInput,
  database: ReservationDatabase = prisma,
  now: Temporal.Instant = Temporal.Now.instant(),
): Promise<CreatedReservation> {
  const nowDate = new Date(Number(now.epochMilliseconds));

  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await database.$transaction(
        async (transaction) => {
          const restaurant = await transaction.restaurant.findFirst({
            where: { isActive: true },
            orderBy: { createdAt: "asc" },
          });

          if (!restaurant) {
            throw new ServiceError(
              "RESTAURANT_UNAVAILABLE",
              "Ресторан временно не принимает бронирования",
              503,
            );
          }

          if (isDateInRestaurantPast(input.date, restaurant.timezone, now)) {
            throw new ServiceError(
              "DATE_IN_PAST",
              "Нельзя создать бронь за прошедшую дату",
              400,
            );
          }

          const requestedInstant = getLocalDateTimeInstant(
            input.date,
            input.time,
            restaurant.timezone,
          );

          if (!requestedInstant) {
            throw new ServiceError(
              "INVALID_LOCAL_TIME",
              "Это время отсутствует или неоднозначно из-за перехода часового пояса",
              400,
            );
          }

          const start = new Date(Number(requestedInstant.epochMilliseconds));

          if (start.getTime() <= Number(now.epochMilliseconds)) {
            throw new ServiceError(
              "TIME_IN_PAST",
              "Выбранное время уже прошло",
              400,
            );
          }

          const requestedWindow = getDailyTimeWindows(
            restaurant,
            input.date,
          ).find(
            (window) =>
              window.time === input.time &&
              window.startsAt.getTime() === start.getTime(),
          );

          if (!requestedWindow) {
            throw new ServiceError(
              "OUTSIDE_OPENING_HOURS",
              "Время не соответствует графику работы или интервалу бронирования",
              400,
            );
          }

          const tables = await transaction.table.findMany({
            where: {
              restaurantId: restaurant.id,
              isActive: true,
              zone: { isActive: true },
              capacity: { gte: input.guestCount },
            },
            orderBy: [{ capacity: "asc" }, { id: "asc" }],
            select: { id: true },
          });

          if (tables.length === 0) {
            throw new ServiceError(
              "NO_TABLE_AVAILABLE",
              "Нет активного стола подходящей вместимости",
              409,
            );
          }

          const tableIds = tables.map((table) => table.id);

          // Expire stale holds for exactly the requested window before looking
          // for a free table. Doing it inside the serializable transaction
          // also serializes two guests that both observed the same expired
          // hold: the loser retries and re-evaluates availability.
          await expireStalePendingReservations(transaction, nowDate, {
            restaurantId: restaurant.id,
            tableId: { in: tableIds },
            startsAt: { lt: requestedWindow.endsAt },
            endsAt: { gt: requestedWindow.startsAt },
          });

          const overlappingReservations =
            await transaction.reservation.findMany({
              where: {
                AND: [
                  {
                    restaurantId: restaurant.id,
                    tableId: { in: tableIds },
                    startsAt: { lt: requestedWindow.endsAt },
                    endsAt: { gt: requestedWindow.startsAt },
                  },
                  blockingReservationFilter(nowDate),
                ],
              },
              select: {
                tableId: true,
                status: true,
                holdExpiresAt: true,
              },
            });
          const occupiedTableIds = new Set(
            overlappingReservations
              .filter((reservation) =>
                isBlockingReservation(reservation, nowDate),
              )
              .map((reservation) => reservation.tableId),
          );
          const table = tables.find(
            (candidate) => !occupiedTableIds.has(candidate.id),
          );

          if (!table) {
            throw new ServiceError(
              "BOOKING_CONFLICT",
              "Все подходящие столы на это время только что заняли",
              409,
            );
          }

          // An atomic upsert on the normalized phone keeps two simultaneous
          // bookings with the same number from creating duplicate customers.
          // The unique index backs this up; a P2002 is retried as well.
          const customer = await transaction.customer.upsert({
            where: { normalizedPhone: input.customer.normalizedPhone },
            create: {
              name: input.customer.name,
              phone: input.customer.phone,
              normalizedPhone: input.customer.normalizedPhone,
            },
            update: {
              name: input.customer.name,
            },
            select: { id: true },
          });

          const reservation = await transaction.reservation.create({
            data: {
              startsAt: requestedWindow.startsAt,
              endsAt: requestedWindow.endsAt,
              guestCount: input.guestCount,
              status: ReservationStatus.PENDING,
              holdExpiresAt: getPendingHoldExpiry(nowDate),
              comment: input.comment,
              confirmationCode: createConfirmationCode(),
              restaurantId: restaurant.id,
              tableId: table.id,
              customerId: customer.id,
            },
            select: {
              id: true,
              confirmationCode: true,
              startsAt: true,
              endsAt: true,
              guestCount: true,
              status: true,
            },
          });

          return {
            ...reservation,
            startsAt: reservation.startsAt.toISOString(),
            endsAt: reservation.endsAt.toISOString(),
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5_000,
          timeout: 10_000,
        },
      );
    } catch (error) {
      const retryable =
        isRetryableTransactionError(error) ||
        isForeignKeyConstraintError(error) ||
        isUniqueConstraintCollision(error, [
          "confirmationCode",
          "normalizedPhone",
        ]);

      if (!retryable) {
        throw error;
      }

      if (attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw new ServiceError(
          "BOOKING_CONFLICT",
          "Не удалось подтвердить стол из-за одновременного бронирования. Попробуйте ещё раз",
          409,
        );
      }
    }
  }

  throw new ServiceError(
    "BOOKING_CONFLICT",
    "Не удалось создать бронирование",
    409,
  );
}
