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
  getDailyTimeWindows,
  getLocalDateTimeInstant,
  isDateInRestaurantPast,
} from "@/server/services/restaurant-time";

const BLOCKING_STATUSES = [
  ReservationStatus.PENDING,
  ReservationStatus.CONFIRMED,
] as const;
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

function isRetryableTransactionError(error: unknown): boolean {
  return ["P2034", "40001", "40P01"].includes(errorCode(error) ?? "");
}

function isConfirmationCodeCollision(error: unknown): boolean {
  if (
    errorCode(error) !== "P2002" ||
    typeof error !== "object" ||
    error === null
  ) {
    return false;
  }

  const target = "meta" in error ? error.meta : undefined;
  const targetText = JSON.stringify(target ?? "");
  return targetText.includes("confirmationCode");
}

function createConfirmationCode(): string {
  return `TH-${randomBytes(8).toString("hex").toUpperCase()}`;
}

export async function createReservation(
  input: CreateReservationInput,
  database: ReservationDatabase = prisma,
  now: Temporal.Instant = Temporal.Now.instant(),
): Promise<CreatedReservation> {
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

          const overlappingReservations =
            await transaction.reservation.findMany({
              where: {
                restaurantId: restaurant.id,
                tableId: { in: tables.map((table) => table.id) },
                status: { in: [...BLOCKING_STATUSES] },
                startsAt: { lt: requestedWindow.endsAt },
                endsAt: { gt: requestedWindow.startsAt },
              },
              select: { tableId: true },
            });
          const occupiedTableIds = new Set(
            overlappingReservations.map((reservation) => reservation.tableId),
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

          const existingCustomer = await transaction.customer.findFirst({
            where: { normalizedPhone: input.customer.normalizedPhone },
          });
          const customer =
            existingCustomer ??
            (await transaction.customer.create({
              data: {
                name: input.customer.name,
                phone: input.customer.phone,
                normalizedPhone: input.customer.normalizedPhone,
              },
            }));

          const reservation = await transaction.reservation.create({
            data: {
              startsAt: requestedWindow.startsAt,
              endsAt: requestedWindow.endsAt,
              guestCount: input.guestCount,
              status: ReservationStatus.PENDING,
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
        isConfirmationCodeCollision(error);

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
