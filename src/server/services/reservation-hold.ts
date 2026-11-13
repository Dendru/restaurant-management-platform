import {
  ReservationStatus,
  type Prisma,
  type PrismaClient,
} from "@/generated/prisma/client";

/**
 * How long an unconfirmed (PENDING) booking keeps its table reserved.
 * After this window the hold stops blocking availability and the booking is
 * lazily moved to CANCELLED by the next request that touches the same scope.
 */
export const PENDING_HOLD_MINUTES = 10;

const PENDING_HOLD_MS = PENDING_HOLD_MINUTES * 60 * 1000;

export interface HoldAwareReservation {
  status: ReservationStatus;
  holdExpiresAt: Date | null;
}

export type ReservationHoldDatabase = Pick<PrismaClient, "reservation">;

export function getPendingHoldExpiry(now: Date): Date {
  return new Date(now.getTime() + PENDING_HOLD_MS);
}

/**
 * A PENDING reservation blocks its table only while its hold is still active.
 * A missing `holdExpiresAt` is treated as expired on purpose: legacy PENDING
 * rows must never block a table indefinitely.
 */
export function isPendingHoldActive(
  reservation: HoldAwareReservation,
  now: Date,
): boolean {
  return (
    reservation.status === ReservationStatus.PENDING &&
    reservation.holdExpiresAt !== null &&
    reservation.holdExpiresAt.getTime() > now.getTime()
  );
}

/**
 * CONFIRMED reservations always block their table. PENDING ones block only
 * until the hold expires; every other status never blocks.
 */
export function isBlockingReservation(
  reservation: HoldAwareReservation,
  now: Date,
): boolean {
  return (
    reservation.status === ReservationStatus.CONFIRMED ||
    isPendingHoldActive(reservation, now)
  );
}

/** Prisma filter for reservations that still occupy a table at `now`. */
export function blockingReservationFilter(
  now: Date,
): Prisma.ReservationWhereInput {
  return {
    OR: [
      { status: ReservationStatus.CONFIRMED },
      {
        status: ReservationStatus.PENDING,
        holdExpiresAt: { gt: now },
      },
    ],
  };
}

function expiredPendingFilter(now: Date): Prisma.ReservationWhereInput {
  return {
    status: ReservationStatus.PENDING,
    OR: [{ holdExpiresAt: null }, { holdExpiresAt: { lte: now } }],
  };
}

/**
 * Lazily cancels PENDING reservations whose hold has expired.
 *
 * There is deliberately no cron/background worker: every read or write path
 * that relies on table occupancy calls this for its own scope. Cancelling
 * (instead of deleting) keeps the full booking history, and CONFIRMED or
 * terminal reservations are never touched.
 *
 * When called inside the serializable booking transaction, the UPDATE also
 * makes two concurrent requests that observed the same expired hold conflict
 * with each other, so the race is resolved by the existing retry loop.
 */
export async function expireStalePendingReservations(
  database: ReservationHoldDatabase,
  now: Date,
  scope: Prisma.ReservationWhereInput = {},
): Promise<number> {
  const result = await database.reservation.updateMany({
    where: { AND: [scope, expiredPendingFilter(now)] },
    data: { status: ReservationStatus.CANCELLED },
  });

  return result.count;
}
