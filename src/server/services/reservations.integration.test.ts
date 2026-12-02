// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Temporal } from "@js-temporal/polyfill";
import { ReservationStatus } from "@/generated/prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createReservationSchema } from "@/schemas/reservation";
import { normalizePhoneNumber } from "@/lib/phone";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const integrationDescribe = testDatabaseUrl ? describe : describe.skip;
let prisma: typeof import("@/lib/prisma").prisma;
let createReservation: typeof import("@/server/services/reservations").createReservation;
let getAvailability: typeof import("@/server/services/availability").getAvailability;
let updateAdminReservationStatus: typeof import("@/server/services/admin-reservations").updateAdminReservationStatus;
let getAdminReservationDetail: typeof import("@/server/services/admin-reservations").getAdminReservationDetail;
let reassignAdminReservationTable: typeof import("@/server/services/admin-reservations").reassignAdminReservationTable;
let getRestaurantSettings: typeof import("@/server/services/restaurant-settings").getRestaurantSettings;
let updateRestaurantSettings: typeof import("@/server/services/restaurant-settings").updateRestaurantSettings;
let getAdminFloor: typeof import("@/server/services/admin-floor").getAdminFloor;
let createAdminZone: typeof import("@/server/services/admin-floor").createAdminZone;
let updateAdminZone: typeof import("@/server/services/admin-floor").updateAdminZone;
let deleteAdminZone: typeof import("@/server/services/admin-floor").deleteAdminZone;
let createAdminTable: typeof import("@/server/services/admin-floor").createAdminTable;
let updateAdminTable: typeof import("@/server/services/admin-floor").updateAdminTable;
let deleteAdminTable: typeof import("@/server/services/admin-floor").deleteAdminTable;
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
const block3Phones = [
  "+7 916 200-00-01",
  "+7 916 200-00-02",
  "+7 916 200-00-03",
  "+7 916 200-00-04",
  "+7 916 200-00-05",
  "+7 916 200-00-06",
  "+7 916 200-00-07",
  "+7 916 200-00-08",
  "+7 916 200-00-09",
  "+7 916 200-00-10",
];
const foreignRestaurantId = "00000000-0000-4000-8000-000000000096";
const block3NormalizedPhones = block3Phones.map(
  (phone) => normalizePhoneNumber(phone) as string,
);
const cleanupPhones = [
  ...normalizedPhones,
  repeatNormalizedPhone,
  expiryNormalizedPhone,
  secondExpiryNormalizedPhone,
  confirmedNormalizedPhone,
  raceExpiredNormalizedPhone,
  raceGuestANormalizedPhone,
  raceGuestBNormalizedPhone,
  ...block3NormalizedPhones,
];

async function removeFixture() {
  // This function runs from beforeAll/afterAll. Some Vitest versions still
  // execute hooks for a skipped suite, so without this guard a run without
  // TEST_DATABASE_URL would delete fixtures from the development database that
  // the default Prisma client points at.
  if (!prisma) return;

  await prisma.reservation.deleteMany({
    where: {
      restaurantId: { in: [fixtureRestaurantId, foreignRestaurantId] },
    },
  });
  await prisma.customer.deleteMany({
    where: {
      normalizedPhone: { in: cleanupPhones },
    },
  });
  await prisma.table.deleteMany({
    where: { restaurantId: fixtureRestaurantId },
  });
  await prisma.zone.deleteMany({
    where: { restaurantId: fixtureRestaurantId },
  });
  await prisma.restaurant.deleteMany({
    where: { id: { in: [fixtureRestaurantId, foreignRestaurantId] } },
  });
}

integrationDescribe("reservation concurrency integration", () => {
  beforeAll(async () => {
    if (!testDatabaseUrl) return;

    // vitest.config.mts points DATABASE_URL at TEST_DATABASE_URL for this run.
    // Refuse anything else so a misconfigured invocation can never create or
    // delete fixtures in the development or production database.
    if (process.env.DATABASE_URL !== testDatabaseUrl) {
      throw new Error(
        "Refusing to run integration tests: DATABASE_URL must equal TEST_DATABASE_URL.",
      );
    }

    const [
      prismaModule,
      reservationService,
      availabilityService,
      adminService,
      holdService,
      settingsService,
      floorService,
    ] = await Promise.all([
      import("@/lib/prisma"),
      import("@/server/services/reservations"),
      import("@/server/services/availability"),
      import("@/server/services/admin-reservations"),
      import("@/server/services/reservation-hold"),
      import("@/server/services/restaurant-settings"),
      import("@/server/services/admin-floor"),
    ]);
    prisma = prismaModule.prisma;
    createReservation = reservationService.createReservation;
    getAvailability = availabilityService.getAvailability;
    updateAdminReservationStatus = adminService.updateAdminReservationStatus;
    getAdminReservationDetail = adminService.getAdminReservationDetail;
    reassignAdminReservationTable = adminService.reassignAdminReservationTable;
    expireStalePendingReservations =
      holdService.expireStalePendingReservations;
    getRestaurantSettings = settingsService.getRestaurantSettings;
    updateRestaurantSettings = settingsService.updateRestaurantSettings;
    getAdminFloor = floorService.getAdminFloor;
    createAdminZone = floorService.createAdminZone;
    updateAdminZone = floorService.updateAdminZone;
    deleteAdminZone = floorService.deleteAdminZone;
    createAdminTable = floorService.createAdminTable;
    updateAdminTable = floorService.updateAdminTable;
    deleteAdminTable = floorService.deleteAdminTable;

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
    if (!testDatabaseUrl || !prisma) {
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

  integrationDescribe("block 3 operating features", () => {
    async function insertConfirmedReservation(input: {
      tableId: string;
      phone: string;
      name: string;
      startsAt: Date;
      endsAt: Date;
      guestCount: number;
    }) {
      const normalizedPhone = normalizePhoneNumber(input.phone);
      if (!normalizedPhone) throw new Error("Invalid test phone");

      const customer = await prisma.customer.upsert({
        where: { normalizedPhone },
        create: {
          name: input.name,
          phone: input.phone,
          normalizedPhone,
        },
        update: { name: input.name },
      });

      return prisma.reservation.create({
        data: {
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          guestCount: input.guestCount,
          status: ReservationStatus.CONFIRMED,
          confirmationCode: `TH-${randomUUID().replace(/-/g, "").toUpperCase().slice(0, 16)}`,
          restaurantId: fixtureRestaurantId,
          tableId: input.tableId,
          customerId: customer.id,
        },
      });
    }

    it("applies saved settings to availability and new bookings", async () => {
      const original = await getRestaurantSettings();
      const day = Temporal.Now.plainDateISO("UTC").add({ days: 6 }).toString();

      try {
        await updateRestaurantSettings({
          openTime: "09:00",
          closeTime: "12:00",
          timezone: "UTC",
          slotIntervalMinutes: 60,
          defaultDurationMinutes: 60,
          isActive: true,
        });

        const availability = await getAvailability({ date: day, guests: 2 });
        expect(availability.slots.map(({ time }) => time)).toEqual([
          "09:00",
          "10:00",
          "11:00",
        ]);

        await expect(
          createReservation(
            createReservationSchema.parse({
              date: day,
              time: "13:00",
              guestCount: 2,
              customer: {
                name: "Вне графика",
                phone: block3Phones[0],
              },
            }),
          ),
        ).rejects.toMatchObject({
          code: "OUTSIDE_OPENING_HOURS",
          status: 400,
        });

        const created = await createReservation(
          createReservationSchema.parse({
            date: day,
            time: "09:00",
            guestCount: 2,
            customer: {
              name: "Утренний Гость",
              phone: block3Phones[0],
            },
          }),
        );
        expect(created.status).toBe(ReservationStatus.PENDING);

        const detail = await getAdminReservationDetail(created.id);
        expect(detail).toMatchObject({
          id: created.id,
          confirmationCode: created.confirmationCode,
          guestCount: 2,
          timezone: "UTC",
        });
        expect(detail.startsAt).toBe(created.startsAt);

        await updateRestaurantSettings({
          openTime: "09:00",
          closeTime: "12:00",
          timezone: "UTC",
          slotIntervalMinutes: 60,
          defaultDurationMinutes: 60,
          isActive: false,
        });

        // The test database may contain the seeded demo restaurant; it must not
        // stay active while we assert that deactivating the managed restaurant
        // disables public availability.
        const otherActiveRestaurants = await prisma.restaurant.findMany({
          where: { id: { not: fixtureRestaurantId }, isActive: true },
          select: { id: true },
        });
        await prisma.restaurant.updateMany({
          where: { id: { in: otherActiveRestaurants.map((row) => row.id) } },
          data: { isActive: false },
        });

        try {
          await expect(
            getAvailability({ date: day, guests: 2 }),
          ).rejects.toMatchObject({
            code: "RESTAURANT_UNAVAILABLE",
            status: 503,
          });
        } finally {
          await prisma.restaurant.updateMany({
            where: { id: { in: otherActiveRestaurants.map((row) => row.id) } },
            data: { isActive: true },
          });
        }

        const inactive = await getRestaurantSettings();
        expect(inactive.isActive).toBe(false);
      } finally {
        await updateRestaurantSettings({
          openTime: original.openTime,
          closeTime: original.closeTime,
          timezone: original.timezone,
          slotIntervalMinutes: original.slotIntervalMinutes,
          defaultDurationMinutes: original.defaultDurationMinutes,
          isActive: true,
        });
      }

      const restored = await getRestaurantSettings();
      expect(restored.openTime).toBe(original.openTime);
      expect(restored.isActive).toBe(true);
    });

    it("creates, updates and deletes zones and tables while protecting dependencies", async () => {
      const zoneName = `Блок 3 ${randomUUID().slice(0, 8)}`;
      const zone = await createAdminZone({ name: zoneName, isActive: true });
      const table = await createAdminTable({
        name: `T-${randomUUID().slice(0, 8)}`,
        capacity: 4,
        zoneId: zone.id,
        isActive: true,
      });
      const spareTable = await createAdminTable({
        name: `T-${randomUUID().slice(0, 8)}`,
        capacity: 1,
        zoneId: zone.id,
        isActive: true,
      });

      const floor = await getAdminFloor();
      expect(floor.zones.find((row) => row.id === zone.id)).toMatchObject({
        name: zoneName,
        tableCount: 2,
        activeTableCount: 2,
      });
      expect(floor.tables.some((row) => row.id === table.id)).toBe(true);

      await expect(
        createAdminZone({ name: zoneName, isActive: true }),
      ).rejects.toMatchObject({ code: "DUPLICATE_NAME", status: 409 });

      const renamed = await updateAdminZone(zone.id, {
        name: `${zoneName} обновлена`,
        isActive: true,
      });
      expect(renamed.name).toBe(`${zoneName} обновлена`);

      await expect(deleteAdminZone(zone.id)).rejects.toMatchObject({
        code: "ZONE_HAS_TABLES",
        status: 409,
        details: { tableCount: 2 },
      });

      const day = Temporal.Now.plainDateISO("UTC").add({ days: 7 }).toString();
      const booking = await createReservation(
        createReservationSchema.parse({
          date: day,
          time: "15:00",
          guestCount: 3,
          customer: {
            name: "Гость зала",
            phone: block3Phones[1],
          },
        }),
      );
      // The only table with capacity >= 3 is the 4-seat one just created.
      expect(booking.id).toBeTruthy();
      const stored = await prisma.reservation.findUnique({
        where: { id: booking.id },
        select: { tableId: true },
      });
      expect(stored?.tableId).toBe(table.id);

      await expect(
        updateAdminTable(table.id, {
          name: table.name,
          capacity: 2,
          zoneId: zone.id,
          isActive: true,
        }),
      ).rejects.toMatchObject({
        code: "TABLE_CAPACITY_TOO_SMALL",
        status: 409,
        details: { capacity: 2, requiredCapacity: 3 },
      });

      await expect(deleteAdminTable(table.id)).rejects.toMatchObject({
        code: "TABLE_HAS_RESERVATIONS",
        status: 409,
      });

      await prisma.reservation.delete({ where: { id: booking.id } });

      const shrunk = await updateAdminTable(table.id, {
        name: table.name,
        capacity: 2,
        zoneId: zone.id,
        isActive: false,
      });
      expect(shrunk).toMatchObject({ capacity: 2, isActive: false });

      await expect(deleteAdminTable(table.id)).resolves.toEqual({
        id: table.id,
      });
      await expect(deleteAdminTable(spareTable.id)).resolves.toEqual({
        id: spareTable.id,
      });
      await expect(deleteAdminZone(zone.id)).resolves.toEqual({ id: zone.id });
    });

    it("reassigns tables with capacity, conflict and terminal-status checks", async () => {
      const zone = await createAdminZone({
        name: `Переназначение ${randomUUID().slice(0, 8)}`,
        isActive: true,
      });
      const tableA = await createAdminTable({
        name: `A-${randomUUID().slice(0, 8)}`,
        capacity: 4,
        zoneId: zone.id,
        isActive: true,
      });
      const tableB = await createAdminTable({
        name: `B-${randomUUID().slice(0, 8)}`,
        capacity: 4,
        zoneId: zone.id,
        isActive: true,
      });
      const smallTable = await createAdminTable({
        name: `C-${randomUUID().slice(0, 8)}`,
        capacity: 1,
        zoneId: zone.id,
        isActive: true,
      });

      const day = Temporal.Now.plainDateISO("UTC").add({ days: 8 }).toString();
      const created = await createReservation(
        createReservationSchema.parse({
          date: day,
          time: "15:00",
          guestCount: 3,
          customer: {
            name: "Гость переназначения",
            phone: block3Phones[2],
          },
        }),
      );

      const atA = await reassignAdminReservationTable(created.id, tableA.id);
      expect(atA.table?.name).toBe(tableA.name);
      const atB = await reassignAdminReservationTable(created.id, tableB.id);
      expect(atB.table?.name).toBe(tableB.name);

      const detail = await getAdminReservationDetail(created.id);
      expect(detail.table).toMatchObject({
        id: tableB.id,
        capacity: 4,
        zone: { id: zone.id },
      });
      expect(detail.customer.name).toBe("Гость переназначения");

      await expect(
        reassignAdminReservationTable(created.id, smallTable.id),
      ).rejects.toMatchObject({
        code: "TABLE_CAPACITY_TOO_SMALL",
        status: 409,
      });

      const startsAt = new Date(`${day}T15:00:00.000Z`);
      const endsAt = new Date(`${day}T17:00:00.000Z`);
      await insertConfirmedReservation({
        tableId: tableA.id,
        phone: block3Phones[3],
        name: "Занятый стол",
        startsAt,
        endsAt,
        guestCount: 2,
      });

      await expect(
        reassignAdminReservationTable(created.id, tableA.id),
      ).rejects.toMatchObject({ code: "BOOKING_CONFLICT", status: 409 });

      await updateAdminReservationStatus(
        created.id,
        ReservationStatus.CANCELLED,
      );
      await expect(
        reassignAdminReservationTable(created.id, tableB.id),
      ).rejects.toMatchObject({ code: "RESERVATION_NOT_EDITABLE", status: 409 });

      const cancelled = await getAdminReservationDetail(created.id);
      expect(cancelled.status).toBe(ReservationStatus.CANCELLED);
    });

    it("allows only one concurrent reassignment onto the same table", async () => {
      const zone = await createAdminZone({
        name: `Гонка ${randomUUID().slice(0, 8)}`,
        isActive: true,
      });
      const left = await createAdminTable({
        name: `L-${randomUUID().slice(0, 8)}`,
        capacity: 4,
        zoneId: zone.id,
        isActive: true,
      });
      const right = await createAdminTable({
        name: `R-${randomUUID().slice(0, 8)}`,
        capacity: 4,
        zoneId: zone.id,
        isActive: true,
      });
      const target = await createAdminTable({
        name: `T-${randomUUID().slice(0, 8)}`,
        capacity: 4,
        zoneId: zone.id,
        isActive: true,
      });

      const day = Temporal.Now.plainDateISO("UTC").add({ days: 9 }).toString();
      const startsAt = new Date(`${day}T15:00:00.000Z`);
      const endsAt = new Date(`${day}T17:00:00.000Z`);
      const first = await insertConfirmedReservation({
        tableId: left.id,
        phone: block3Phones[4],
        name: "Гость A",
        startsAt,
        endsAt,
        guestCount: 2,
      });
      const second = await insertConfirmedReservation({
        tableId: right.id,
        phone: block3Phones[5],
        name: "Гость B",
        startsAt,
        endsAt,
        guestCount: 2,
      });

      const results = await Promise.allSettled([
        reassignAdminReservationTable(first.id, target.id),
        reassignAdminReservationTable(second.id, target.id),
      ]);
      const fulfilled = results.filter(
        (result) => result.status === "fulfilled",
      );
      const rejected = results.filter((result) => result.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]).toMatchObject({
        reason: { code: "BOOKING_CONFLICT", status: 409 },
      });

      const onTarget = await prisma.reservation.count({
        where: {
          restaurantId: fixtureRestaurantId,
          tableId: target.id,
          status: {
            in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED],
          },
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
      });
      expect(onTarget).toBe(1);
    });

    it("keeps a table when a booking for it is created during deletion", async () => {
      const zone = await createAdminZone({
        name: `Удаление ${randomUUID().slice(0, 8)}`,
        isActive: true,
      });
      const table = await createAdminTable({
        name: `D-${randomUUID().slice(0, 8)}`,
        capacity: 5,
        zoneId: zone.id,
        isActive: true,
      });
      const day = Temporal.Now.plainDateISO("UTC").add({ days: 10 }).toString();

      try {
        const results = await Promise.allSettled([
          deleteAdminTable(table.id),
          createReservation(
            createReservationSchema.parse({
              date: day,
              time: "15:00",
              guestCount: 5,
              customer: {
                name: "Гость во время удаления",
                phone: block3Phones[6],
              },
            }),
          ),
        ]);
        const fulfilled = results.filter(
          (result) => result.status === "fulfilled",
        );
        const rejected = results.filter((result) => result.status === "rejected");

        // Either the delete wins (and the booking is rejected) or the booking
        // wins (and the delete is rejected). Both operations must never commit.
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);

        const storedTable = await prisma.table.findUnique({
          where: { id: table.id },
          select: { id: true },
        });
        const storedReservation = await prisma.reservation.findFirst({
          where: { restaurantId: fixtureRestaurantId, tableId: table.id },
          select: { id: true },
        });

        if (storedTable) {
          expect(storedReservation).not.toBeNull();
          expect(rejected[0]).toMatchObject({
            reason: { code: "TABLE_HAS_RESERVATIONS", status: 409 },
          });
        } else {
          expect(storedReservation).toBeNull();
        }
      } finally {
        await prisma.reservation.deleteMany({
          where: { restaurantId: fixtureRestaurantId, tableId: table.id },
        });
        await prisma.table.deleteMany({ where: { id: table.id } });
        await prisma.zone.deleteMany({ where: { id: zone.id } });
      }
    });

    it("does not shrink capacity when a booking competes for the old capacity", async () => {
      const zone = await createAdminZone({
        name: `Вместимость ${randomUUID().slice(0, 8)}`,
        isActive: true,
      });
      const table = await createAdminTable({
        name: `C-${randomUUID().slice(0, 8)}`,
        capacity: 5,
        zoneId: zone.id,
        isActive: true,
      });
      const day = Temporal.Now.plainDateISO("UTC").add({ days: 11 }).toString();

      try {
        const results = await Promise.allSettled([
          updateAdminTable(table.id, {
            name: table.name,
            capacity: 2,
            zoneId: zone.id,
            isActive: true,
          }),
          createReservation(
            createReservationSchema.parse({
              date: day,
              time: "15:00",
              guestCount: 5,
              customer: {
                name: "Гость во время изменения",
                phone: block3Phones[7],
              },
            }),
          ),
        ]);
        const fulfilled = results.filter(
          (result) => result.status === "fulfilled",
        );

        expect(fulfilled).toHaveLength(1);

        const storedTable = await prisma.table.findUnique({
          where: { id: table.id },
          select: { capacity: true },
        });
        const activeReservations = await prisma.reservation.findMany({
          where: {
            restaurantId: fixtureRestaurantId,
            tableId: table.id,
            status: {
              in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED],
            },
          },
          select: { guestCount: true },
        });

        if (storedTable?.capacity === 2) {
          expect(activeReservations).toHaveLength(0);
        } else {
          expect(storedTable?.capacity).toBe(5);
          expect(activeReservations).toHaveLength(1);
          expect(activeReservations[0]?.guestCount).toBe(5);
        }
      } finally {
        await prisma.reservation.deleteMany({
          where: { restaurantId: fixtureRestaurantId, tableId: table.id },
        });
        await prisma.table.deleteMany({ where: { id: table.id } });
        await prisma.zone.deleteMany({ where: { id: zone.id } });
      }
    });

    it("refuses confirmation when table capacity is below the guest count", async () => {
      const zone = await createAdminZone({
        name: `Подтверждение ${randomUUID().slice(0, 8)}`,
        isActive: true,
      });
      const table = await createAdminTable({
        name: `K-${randomUUID().slice(0, 8)}`,
        capacity: 3,
        zoneId: zone.id,
        isActive: true,
      });
      const day = Temporal.Now.plainDateISO("UTC").add({ days: 12 }).toString();

      try {
        const created = await createReservation(
          createReservationSchema.parse({
            date: day,
            time: "15:00",
            guestCount: 3,
            customer: {
              name: "Гость подтверждения",
              phone: block3Phones[8],
            },
          }),
        );
        const stored = await prisma.reservation.findUnique({
          where: { id: created.id },
          select: { tableId: true },
        });
        expect(stored?.tableId).toBe(table.id);

        // Simulate a legacy/direct database edit that violates the invariant.
        await prisma.table.update({
          where: { id: table.id },
          data: { capacity: 2 },
        });

        await expect(
          updateAdminReservationStatus(created.id, ReservationStatus.CONFIRMED),
        ).rejects.toMatchObject({
          code: "TABLE_CAPACITY_TOO_SMALL",
          status: 409,
          details: { capacity: 2, guestCount: 3 },
        });

        const unchanged = await prisma.reservation.findUnique({
          where: { id: created.id },
          select: { status: true },
        });
        expect(unchanged?.status).toBe(ReservationStatus.PENDING);
      } finally {
        await prisma.reservation.deleteMany({
          where: { restaurantId: fixtureRestaurantId, tableId: table.id },
        });
        await prisma.table.deleteMany({ where: { id: table.id } });
        await prisma.zone.deleteMany({ where: { id: zone.id } });
      }
    });

    it("does not update reservations owned by another restaurant", async () => {
      const normalizedPhone = normalizePhoneNumber(block3Phones[9]) as string;
      const customer = await prisma.customer.upsert({
        where: { normalizedPhone },
        create: {
          name: "Чужой Гость",
          phone: block3Phones[9],
          normalizedPhone,
        },
        update: { name: "Чужой Гость" },
      });
      await prisma.restaurant.create({
        data: {
          id: foreignRestaurantId,
          name: `Foreign ${randomUUID()}`,
          openTime: "10:00",
          closeTime: "18:00",
          timezone: "UTC",
          createdAt: new Date("2030-01-01T00:00:00Z"),
        },
      });
      const startsAt = new Date("2030-02-01T15:00:00.000Z");
      const foreignReservation = await prisma.reservation.create({
        data: {
          startsAt,
          endsAt: new Date("2030-02-01T17:00:00.000Z"),
          guestCount: 2,
          status: ReservationStatus.PENDING,
          holdExpiresAt: new Date(Date.now() + 600_000),
          confirmationCode: `TH-${randomUUID().replace(/-/g, "").toUpperCase().slice(0, 16)}`,
          restaurantId: foreignRestaurantId,
          tableId: null,
          customerId: customer.id,
        },
      });

      await expect(
        updateAdminReservationStatus(
          foreignReservation.id,
          ReservationStatus.CANCELLED,
        ),
      ).rejects.toMatchObject({
        code: "RESERVATION_NOT_FOUND",
        status: 404,
      });
      await expect(
        reassignAdminReservationTable(foreignReservation.id, fixtureTableId),
      ).rejects.toMatchObject({
        code: "RESERVATION_NOT_FOUND",
        status: 404,
      });

      const unchanged = await prisma.reservation.findUnique({
        where: { id: foreignReservation.id },
        select: { status: true, tableId: true },
      });
      expect(unchanged).toEqual({
        status: ReservationStatus.PENDING,
        tableId: null,
      });
    });
  });
});
