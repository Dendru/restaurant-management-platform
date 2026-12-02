import {
  ReservationStatus,
  type Prisma,
  type PrismaClient,
} from "@/generated/prisma/client";

/**
 * How long an unconfirmed (PENDING) booking keeps its table reserved.
 * After this window the hold stops blocking availability and the booking is
 * lazily moved to CANCELLED by the next request that touches the same scope.
 *
 * The default is intentionally short for a real restaurant. Public demos that
 * cannot confirm bookings should raise it with `PENDING_HOLD_MINUTES` so a
 * guest request does not disappear a few minutes after it was created.
 */
export const PENDING_HOLD_MINUTES = 10;
export const DEFAULT_PENDING_HOLD_MINUTES = PENDING_HOLD_MINUTES;
export const MAX_PENDING_HOLD_MINUTES = 10_080;

type HoldEnvSource = Record<string, string | undefined>;

export function getPendingHoldMinutes(
  source: HoldEnvSource = process.env,
): number {
  const raw = source.PENDING_HOLD_MINUTES?.trim();

  if (!raw) return DEFAULT_PENDING_HOLD_MINUTES;

  const minutes = Number(raw);

  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > MAX_PENDING_HOLD_MINUTES
  ) {
    throw new Error(
      `PENDING_HOLD_MINUTES must be an integer between 1 and ${MAX_PENDING_HOLD_MINUTES}.`,
    );
  }

  return minutes;
}

export interface HoldAwareReservation {
  status: ReservationStatus;
  holdExpiresAt: Date | null;
}

export type ReservationHoldDatabase = Pick<PrismaClient, "reservation">;

export function getPendingHoldExpiry(
  now: Date,
  minutes = getPendingHoldMinutes(),
): Date {
  return new Date(now.getTime() + minutes * 60 * 1000);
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
