import { compare, hash } from "bcryptjs";
import { createPrismaClient } from "../src/lib/create-prisma-client";
import { normalizePhoneNumber } from "../src/lib/phone";

const prisma = createPrismaClient();
const idPrefix = "00000000-0000-4000-8000-";
const restaurantId = `${idPrefix}000000000001`;

function stableId(value: number): string {
  return `${idPrefix}${String(value).padStart(12, "0")}`;
}

const zoneDefinitions = [
  { id: 10, name: "Основной зал" },
  { id: 11, name: "У окна" },
  { id: 12, name: "Терраса" },
];

const tableDefinitions = Array.from({ length: 18 }, (_, index) => {
  const zone = zoneDefinitions[Math.floor(index / 6)];
  const capacities = [2, 2, 2, 4, 4, 6];

  return {
    id: stableId(100 + index),
    name: `Стол ${String(index + 1).padStart(2, "0")}`,
    capacity: capacities[index % capacities.length],
    zoneId: stableId(zone.id),
    restaurantId,
    isActive: true,
  };
});

const customerDefinitions = [
  ["Анна Смирнова", "+7 999 123-45-01"],
  ["Иван Петров", "+7 999 123-45-02"],
  ["Мария Иванова", "+7 999 123-45-03"],
  ["Алексей Соколов", "+7 999 123-45-04"],
  ["Елена Кузнецова", "+7 999 123-45-05"],
  ["Дмитрий Попов", "+7 999 123-45-06"],
  ["Ольга Васильева", "+7 999 123-45-07"],
  ["Сергей Павлов", "+7 999 123-45-08"],
  ["Наталья Морозова", "+7 999 123-45-09"],
  ["Михаил Новиков", "+7 999 123-45-10"],
  ["Татьяна Фёдорова", "+7 999 123-45-11"],
  ["Андрей Волков", "+7 999 123-45-12"],
];

const reservationStatuses = [
  "COMPLETED",
  "COMPLETED",
  "COMPLETED",
  "COMPLETED",
  "COMPLETED",
  "COMPLETED",
  "NO_SHOW",
  "NO_SHOW",
  "NO_SHOW",
  "CANCELLED",
  "CANCELLED",
  "CANCELLED",
  "CONFIRMED",
  "CONFIRMED",
  "CONFIRMED",
  "CONFIRMED",
  "CONFIRMED",
  "CONFIRMED",
  "PENDING",
  "PENDING",
  "PENDING",
  "PENDING",
  "PENDING",
  "PENDING",
] as const;

const daysFromToday = [
  -12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8, 9,
  10, 11, 12,
];

async function main() {
  const staffEmail = "manager@tablehouse.test";
  const seedStaffPassword = process.env.SEED_STAFF_PASSWORD;
  const existingStaffUser = await prisma.staffUser.findUnique({
    where: { email: staffEmail },
    select: { id: true, passwordHash: true },
  });

  if (!existingStaffUser && !seedStaffPassword) {
    throw new Error(
      "Set SEED_STAFF_PASSWORD (at least 16 characters) to create the first staff account.",
    );
  }

  if (
    seedStaffPassword &&
    (seedStaffPassword.length < 16 || seedStaffPassword.length > 128)
  ) {
    throw new Error(
      "SEED_STAFF_PASSWORD must contain between 16 and 128 characters.",
    );
  }

  await prisma.restaurant.upsert({
    where: { id: restaurantId },
    create: {
      id: restaurantId,
      name: "Tablehouse Demo",
      openTime: "10:00",
      closeTime: "23:00",
      slotIntervalMinutes: 30,
      defaultDurationMinutes: 120,
      timezone: "Europe/Moscow",
      isActive: true,
    },
    update: {},
  });

  for (const zone of zoneDefinitions) {
    await prisma.zone.upsert({
      where: { id: stableId(zone.id) },
      create: {
        id: stableId(zone.id),
        name: zone.name,
        restaurantId,
      },
      update: {},
    });
  }

  for (const table of tableDefinitions) {
    await prisma.table.upsert({
      where: { id: table.id },
      create: table,
      update: {},
    });
  }

  const customerIds: string[] = [];

  for (const [index, [name, phone]] of customerDefinitions.entries()) {
    const normalizedPhone = normalizePhoneNumber(phone);

    if (!normalizedPhone) {
      throw new Error(`Seed customer "${name}" has an invalid phone number.`);
    }

    // Upsert by the normalized phone: the app and the seed must agree on a
    // single E.164 representation, otherwise repeat bookings create duplicates.
    const customer = await prisma.customer.upsert({
      where: { normalizedPhone },
      create: {
        id: stableId(200 + index),
        name,
        phone,
        normalizedPhone,
      },
      update: { phone },
      select: { id: true },
    });

    customerIds[index] = customer.id;
  }

  const startOfToday = process.env.SEED_BASE_DATE
    ? new Date(`${process.env.SEED_BASE_DATE}T00:00:00.000Z`)
    : new Date();

  if (Number.isNaN(startOfToday.getTime())) {
    throw new Error("SEED_BASE_DATE must be a valid YYYY-MM-DD date.");
  }

  startOfToday.setUTCHours(0, 0, 0, 0);

  // Demo PENDING bookings get a real hold deadline so they behave like
  // bookings created through the public API. They stop blocking their tables
  // 10 minutes after seeding unless a manager confirms them first.
  const demoPendingHoldExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

  for (const [index, daysOffset] of daysFromToday.entries()) {
    const table = tableDefinitions[index % tableDefinitions.length];
    const customerIndex = index % customerDefinitions.length;
    const startsAt = new Date(startOfToday);
    startsAt.setUTCDate(startsAt.getUTCDate() + daysOffset);
    startsAt.setUTCHours(14 + (index % 5), (index % 2) * 30, 0, 0);

    const reservation = {
      id: stableId(300 + index),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 120 * 60 * 1000),
      guestCount: Math.min(table.capacity, 1 + (index % 4)),
      status: reservationStatuses[index],
      holdExpiresAt:
        reservationStatuses[index] === "PENDING"
          ? demoPendingHoldExpiresAt
          : null,
      comment: index % 4 === 0 ? "Тестовая бронь для демонстрации" : null,
      confirmationCode: `TH-DEMO-${String(index + 1).padStart(4, "0")}`,
      restaurantId,
      tableId: table.id,
      customerId: customerIds[customerIndex],
    };

    await prisma.reservation.upsert({
      where: { confirmationCode: reservation.confirmationCode },
      create: reservation,
      update: {},
    });
  }

  if (!existingStaffUser && seedStaffPassword) {
    await prisma.staffUser.create({
      data: {
        id: stableId(400),
        email: staffEmail,
        passwordHash: await hash(seedStaffPassword, 12),
        // The seeded account is the first login and must be able to manage
        // settings and staff, otherwise a fresh install would have no owner.
        role: "OWNER",
      },
    });
  } else if (existingStaffUser && seedStaffPassword) {
    const passwordMatches = await compare(
      seedStaffPassword,
      existingStaffUser.passwordHash,
    );

    if (!passwordMatches) {
      await prisma.staffUser.update({
        where: { id: existingStaffUser.id },
        data: { passwordHash: await hash(seedStaffPassword, 12) },
      });
    }
  }

  const [restaurants, zones, tables, customers, reservations, staffUsers] =
    await Promise.all([
      prisma.restaurant.count(),
      prisma.zone.count(),
      prisma.table.count(),
      prisma.customer.count(),
      prisma.reservation.count(),
      prisma.staffUser.count(),
    ]);

  console.info("Database row counts:", {
    restaurants,
    zones,
    tables,
    customers,
    reservations,
    staffUsers,
  });
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
