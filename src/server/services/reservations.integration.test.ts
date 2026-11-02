// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReservationSchema } from "@/schemas/reservation";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const integrationDescribe = testDatabaseUrl ? describe : describe.skip;
let prisma: typeof import("@/lib/prisma").prisma;
let createReservation: typeof import("@/server/services/reservations").createReservation;
const fixtureRestaurantId = "00000000-0000-4000-8000-000000000099";
const fixtureZoneId = "00000000-0000-4000-8000-000000000098";
const fixtureTableId = "00000000-0000-4000-8000-000000000097";
const phones = ["+7 916 123-45-67", "+7 916 123-45-68"];
const normalizedPhones = ["+79161234567", "+79161234568"];

async function removeFixture() {
  await prisma.reservation.deleteMany({
    where: { restaurantId: fixtureRestaurantId },
  });
  await prisma.customer.deleteMany({
    where: { normalizedPhone: { in: normalizedPhones } },
  });
  await prisma.table.deleteMany({ where: { id: fixtureTableId } });
  await prisma.zone.deleteMany({ where: { id: fixtureZoneId } });
  await prisma.restaurant.deleteMany({ where: { id: fixtureRestaurantId } });
}

integrationDescribe("reservation concurrency integration", () => {
  beforeAll(async () => {
    const [prismaModule, reservationService] = await Promise.all([
      import("@/lib/prisma"),
      import("@/server/services/reservations"),
    ]);
    prisma = prismaModule.prisma;
    createReservation = reservationService.createReservation;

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
});
