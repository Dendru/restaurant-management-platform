import { ReservationStatus } from "@/generated/prisma/client";
import {
  blockingReservationFilter,
  DEFAULT_PENDING_HOLD_MINUTES,
  expireStalePendingReservations,
  getPendingHoldExpiry,
  getPendingHoldMinutes,
  isBlockingReservation,
  isPendingHoldActive,
  MAX_PENDING_HOLD_MINUTES,
  PENDING_HOLD_MINUTES,
} from "@/server/services/reservation-hold";
import { describe, expect, it, vi } from "vitest";

const now = new Date("2026-11-13T12:00:00.000Z");

describe("reservation hold", () => {
  it("gives PENDING bookings exactly the configured lifetime", () => {
    expect(getPendingHoldExpiry(now).toISOString()).toBe(
      new Date(
        now.getTime() + PENDING_HOLD_MINUTES * 60 * 1000,
      ).toISOString(),
    );
    expect(PENDING_HOLD_MINUTES).toBe(10);
    expect(DEFAULT_PENDING_HOLD_MINUTES).toBe(10);
  });

  it("reads a longer hold from the environment for demo deployments", () => {
    expect(getPendingHoldMinutes({})).toBe(10);
    expect(getPendingHoldMinutes({ PENDING_HOLD_MINUTES: "120" })).toBe(120);
    expect(
      getPendingHoldExpiry(now, getPendingHoldMinutes({
        PENDING_HOLD_MINUTES: "120",
      })).toISOString(),
    ).toBe("2026-11-13T14:00:00.000Z");

    for (const invalid of ["0", "-5", "1.5", "abc", String(10_081)]) {
      expect(() =>
        getPendingHoldMinutes({ PENDING_HOLD_MINUTES: invalid }),
      ).toThrow(/PENDING_HOLD_MINUTES/);
    }

    expect(MAX_PENDING_HOLD_MINUTES).toBe(10_080);
  });

  it("treats the expiry instant itself as expired", () => {
    const base = {
      status: ReservationStatus.PENDING,
      holdExpiresAt: now,
    };

    expect(isPendingHoldActive(base, now)).toBe(false);
    expect(
      isPendingHoldActive(
        { ...base, holdExpiresAt: new Date(now.getTime() + 1) },
        now,
      ),
    ).toBe(true);
    expect(isPendingHoldActive({ ...base, holdExpiresAt: null }, now)).toBe(
      false,
    );
  });

  it("never expires CONFIRMED and never blocks terminal statuses", () => {
    const confirmed = {
      status: ReservationStatus.CONFIRMED,
      holdExpiresAt: new Date(now.getTime() - 60_000),
    };

    expect(isBlockingReservation(confirmed, now)).toBe(true);
    expect(
      isBlockingReservation({ ...confirmed, holdExpiresAt: null }, now),
    ).toBe(true);

    for (const status of [
      ReservationStatus.CANCELLED,
      ReservationStatus.COMPLETED,
      ReservationStatus.NO_SHOW,
    ]) {
      expect(
        isBlockingReservation({ status, holdExpiresAt: null }, now),
      ).toBe(false);
    }
  });

  it("builds a filter that only keeps active CONFIRMED/PENDING reservations", () => {
    expect(blockingReservationFilter(now)).toEqual({
      OR: [
        { status: ReservationStatus.CONFIRMED },
        { status: ReservationStatus.PENDING, holdExpiresAt: { gt: now } },
      ],
    });
  });

  it("cancels expired PENDING rows inside the requested scope only", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const database = {
      reservation: { updateMany },
    } as unknown as Parameters<typeof expireStalePendingReservations>[0];

    await expect(
      expireStalePendingReservations(database, now, {
        restaurantId: "restaurant-1",
      }),
    ).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { restaurantId: "restaurant-1" },
          {
            status: ReservationStatus.PENDING,
            OR: [{ holdExpiresAt: null }, { holdExpiresAt: { lte: now } }],
          },
        ],
      },
      data: { status: ReservationStatus.CANCELLED },
    });
  });
});
