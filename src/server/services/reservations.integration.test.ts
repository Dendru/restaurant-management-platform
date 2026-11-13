// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { ReservationStatus } from "@/generated/prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReservationSchema } from "@/schemas/reservation";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const integrationDescribe = testDatabaseUrl ? describe : describe.skip;
let prisma: typeof import("@/lib/prisma").prisma;
let createReservation: typeof import("@/server/services/reservations").createReservation;
let getAvailability: typeof import("@/server/services/availability").getAvailability;
let updateAdminReservationStatus: typeof import("@/server/services/admin-reservations").updateAdminReservationStatus;
let expireStalePendingReservations: typeof import("@/server/services/reservation-hold").expireStalePendingReservations;
const fixtureRestaurantId = "00000000-0000-4000-8000-000000000099";
const fixtureZoneId = "00000000-0000-4000-8000-000000000098";
const fixtureTableId = "00000000-0000-4000-8000-000000000097";
const phones = ["+7 916 123-45-67", "+7 916 123-45-68"];
const normalizedPhones = ["+79161234567", "+79161234568"];
const repeatPhone = "+7 916 123-45-69";
const repeatNormalizedPhone = "+79161234569";
const expiryPhone = "+7 916 123-45-70";
const expiryNormalizedPhone = "+79161234570";
const secondExpiryPhone = "+7 916 123-45-71";
const secondExpiryNormalizedPhone = "+79161234571";
const confirmedPhone = "+7 916 123-45-72";
const confirmedNormalizedPhone = "+79161234572";
const raceExpiredPhone = "+7 916 123-45-73";
const raceExpiredNormalizedPhone = "+79161234573";
const raceGuestAPhone = "+7 916 123-45-74";
const raceGuestANormalizedPhone = "+79161234574";
const raceGuestBPhone = "+7 916 123-45-75";
const raceGuestBNormalizedPhone = "+79161234575";
const cleanupPhones = [
  ...normalizedPhones,
  repeatNormalizedPhone,
  expiryNormalizedPhone,
  secondExpiryNormalizedPhone,
  confirmedNormalizedPhone,
  raceExpiredNormalizedPhone,
  raceGuestANormalizedPhone,
  raceGuestBNormalizedPhone,
];

async function removeFixture() {
  await prisma.reservation.deleteMany({
    where: { restaurantId: fixtureRestaurantId },
  });
  await prisma.customer.deleteMany({
    where: {
      normalizedPhone: { in: cleanupPhones },
    },
  });
  await prisma.table.deleteMany({ where: { id: fixtureTableId } });
  await prisma.zone.deleteMany({ where: { id: fixtureZoneId } });
  await prisma.restaurant.deleteMany({ where: { id: fixtureRestaurantId } });
}

integrationDescribe("reservation concurrency integration", () => {
  beforeAll(async () => {
    const [prismaModule, reservationService, availabilityService, adminService, holdService] =
      await Promise.all([
        import("@/lib/prisma"),
        import("@/server/services/reservations"),
        import("@/server/services/availability"),
        import("@/server/services/admin-reservations"),
        import("@/server/services/reservation-hold"),
      ]);
    prisma = prismaModule.prisma;
    createReservation = reservationService.createReservation;
    getAvailability = availabilityService.getAvailability;
    updateAdminReservationStatus = adminService.updateAdminReservationStatus;
    expireStalePendingReservations =
      holdService.expireStalePendingReservations;

    await removeFixture();
    await prisma.restaurant.create({
      data: {
        id: fixtureRestaurantId,
        name: `Concurrency test ${randomUUID()}`,
        openTime: "10:00",
        closeTime: "18:00",
        timezone: "UTC",
        createdAt: new Date("2000-01-01T00:00:00Z"),
      },
    });
    await prisma.zone.create({
      data: {
        id: fixtureZoneId,
        name: "Concurrency test",
        restaurantId: fixtureRestaurantId,
      },
    });
    await prisma.table.create({
      data: {
        id: fixtureTableId,
        name: "Concurrency test",
        capacity: 2,
        zoneId: fixtureZoneId,
        restaurantId: fixtureRestaurantId,
      },
    });
  });

  afterAll(async () => {
    if (!prisma) {
      return;
    }

    await removeFixture();
    await prisma.$disconnect();
  });

  it("allows only one of two concurrent requests to take the same table", async () => {
    const tomorrow = Temporal.Now.plainDateISO("UTC")
      .add({ days: 1 })
      .toString();
    const requests = phones.map((phone, index) =>
      createReservation(
        createReservationSchema.parse({
          date: tomorrow,
          time: "14:00",
          guestCount: 2,
          customer: { name: `Concurrency guest ${index + 1}`, phone },
        }),
      ),
    );

    const results = await Promise.allSettled(requests);
    const created = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      reason: { code: "BOOKING_CONFLICT", status: 409 },
    });
    expect(
      await prisma.reservation.count({
        where: { restaurantId: fixtureRestaurantId },
      }),
    ).toBe(1);
  });

  it("keeps one customer across repeat bookings and refreshes the name", async () => {
    const day = Temporal.Now.plainDateISO("UTC").add({ days: 2 }).toString();

    const first = await createReservation(
      createReservationSchema.parse({
        date: day,
        time: "10:00",
        guestCount: 2,
        customer: { name: "Первый Гость", phone: repeatPhone },
      }),
    );
    const second = await createReservation(
      createReservationSchema.parse({
        date: day,
        time: "16:00",
        guestCount: 2,
        customer: { name: "Второй Гость", phone: repeatPhone },
      }),
    );

    expect(first.id).not.toBe(second.id);

    const customers = await prisma.customer.findMany({
      where: { normalizedPhone: repeatNormalizedPhone },
      select: { id: true, name: true },
    });

    expect(customers).toHaveLength(1);
    expect(customers[0]?.name).toBe("Второй Гость");
  });

  it("releases the table when a PENDING hold expires and cancels the stale booking", async () => {
    await prisma.reservation.deleteMany({
      where: { restaurantId: fixtureRestaurantId },
    });
    const day = Temporal.Now.plainDateISO("UTC").add({ days: 3 }).toString();

    const first = await createReservation(
      createReservationSchema.parse({
        date: day,
        time: "12:00",
        guestCount: 2,
        customer: { name: "Истёкший Гость", phone: expiryPhone },
      }),
    );

    const blocked = await getAvailability({ date: day, guests: 2 });
    expect(blocked.slots.map(({ time }) => time)).not.toContain("12:00");

    await prisma.reservation.update({
      where: { id: first.id },
      data: { holdExpiresAt: new Date(Date.now() - 60_000) },
    });

    const released = await getAvailability({ date: day, guests: 2 });
    expect(released.slots.map(({ time }) => time)).toContain("12:00");

    const stale = await prisma.reservation.findUnique({
      where: { id: first.id },
      select: { status: true },
    });
    expect(stale?.status).toBe(ReservationStatus.CANCELLED);

    const second = await createReservation(
      createReservationSchema.parse({
        date: day,
        time: "12:00",
        guestCount: 2,
        customer: { name: "Новый Гость", phone: secondExpiryPhone },
      }),
    );
    expect(second.id).not.toBe(first.id);

    const occupied = await getAvailability({ date: day, guests: 2 });
    expect(occupied.slots.map(({ time }) => time)).not.toContain("12:00");
  });

  it("lets only one guest take a table released by an expired hold", async () => {
    await prisma.reservation.deleteMany({
      where: { restaurantId: fixtureRestaurantId },
    });
    const day = Temporal.Now.plainDateISO("UTC").add({ days: 5 }).toString();

    const stale = await createReservation(
      createReservationSchema.parse({
        date: day,
        time: "12:00",
        guestCount: 2,
        customer: { name: "Истёкший Гость", phone: raceExpiredPhone },
      }),
    );
    await prisma.reservation.update({
      where: { id: stale.id },
      data: { holdExpiresAt: new Date(Date.now() - 60_000) },
    });

    const requests = [raceGuestAPhone, raceGuestBPhone].map((phone, index) =>
      createReservation(
        createReservationSchema.parse({
          date: day,
          time: "12:00",
          guestCount: 2,
          customer: { name: `Гонка ${index + 1}`, phone },
        }),
      ),
    );

    const results = await Promise.allSettled(requests);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      reason: { code: "BOOKING_CONFLICT", status: 409 },
    });

    const active = await prisma.reservation.findMany({
      where: {
        restaurantId: fixtureRestaurantId,
        status: { in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED] },
      },
      select: { id: true },
    });
    expect(active).toHaveLength(1);
  });

  it("never expires a confirmed reservation after the original hold time", async () => {
    await prisma.reservation.deleteMany({
      where: { restaurantId: fixtureRestaurantId },
    });
    const day = Temporal.Now.plainDateISO("UTC").add({ days: 4 }).toString();

    const created = await createReservation(
      createReservationSchema.parse({
        date: day,
        time: "12:00",
        guestCount: 2,
        customer: { name: "Подтверждённый Гость", phone: confirmedPhone },
      }),
    );

    const confirmed = await updateAdminReservationStatus(
      created.id,
      ReservationStatus.CONFIRMED,
    );
    expect(confirmed.status).toBe(ReservationStatus.CONFIRMED);

    const stored = await prisma.reservation.findUnique({
      where: { id: created.id },
      select: { holdExpiresAt: true },
    });
    expect(stored?.holdExpiresAt).toBeNull();

    // Simulate a leftover deadline to prove CONFIRMED rows are never expired.
    await prisma.reservation.update({
      where: { id: created.id },
      data: { holdExpiresAt: new Date(Date.now() - 60_000) },
    });
    await expireStalePendingReservations(prisma, new Date());

    const afterExpiry = await prisma.reservation.findUnique({
      where: { id: created.id },
      select: { status: true },
    });
    expect(afterExpiry?.status).toBe(ReservationStatus.CONFIRMED);

    const availability = await getAvailability({ date: day, guests: 2 });
    expect(availability.slots.map(({ time }) => time)).not.toContain("12:00");
  });
});
