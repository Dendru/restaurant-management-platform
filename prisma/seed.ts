import { compare, hash } from "bcryptjs";
import { createPrismaClient } from "../src/lib/create-prisma-client";
import { normalizePhoneNumber } from "../src/lib/phone";

const idPrefix = "00000000-0000-4000-8000-";
const restaurantId = `${idPrefix}000000000001`;

function stableId(value: number): string {
  return `${idPrefix}${String(value).padStart(12, "0")}`;
}

interface SeedConfig {
  demoEnabled: boolean;
  isProduction: boolean;
  restaurantName: string;
  staffEmail: string;
}

function readBoolean(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();

  if (!raw) return fallback;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;

  throw new Error(`${name} must be "true" or "false".`);
}

/**
 * Resolves seed modes before the database client is created.
 *
 * Demo data is enabled by default for local development, but a production
 * process must opt in twice: SEED_DEMO_DATA=true and
 * SEED_ALLOW_DEMO_IN_PRODUCTION=true. Without the second flag a deploy-time
 * seed can never silently inject demo zones, tables and reservations into a
 * real restaurant database.
 */
function resolveSeedConfig(): SeedConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const demoEnabled = readBoolean("SEED_DEMO_DATA", !isProduction);

  if (
    isProduction &&
    demoEnabled &&
    !readBoolean("SEED_ALLOW_DEMO_IN_PRODUCTION", false)
  ) {
    throw new Error(
      "Refusing to seed demo data with NODE_ENV=production. " +
        "Set SEED_DEMO_DATA=false for a production database, or explicitly " +
        "set SEED_ALLOW_DEMO_IN_PRODUCTION=true for an intentional staging demo.",
    );
  }

  const restaurantName =
    process.env.SEED_RESTAURANT_NAME?.trim() ||
    (demoEnabled ? "Tablehouse Demo" : "Tablehouse");

  const staffEmail = (
    process.env.SEED_STAFF_EMAIL?.trim() || "manager@tablehouse.test"
  ).toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(staffEmail)) {
    throw new Error("SEED_STAFF_EMAIL must be a valid email address.");
  }

  return { demoEnabled, isProduction, restaurantName, staffEmail };
}

const seedConfig = resolveSeedConfig();
const prisma = createPrismaClient();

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

async function seedRestaurant(): Promise<void> {
  await prisma.restaurant.upsert({
    where: { id: restaurantId },
    create: {
      id: restaurantId,
      name: seedConfig.restaurantName,
      openTime: "10:00",
      closeTime: "23:00",
      slotIntervalMinutes: 30,
      defaultDurationMinutes: 120,
      timezone: "Europe/Moscow",
      isActive: true,
    },
    update: {},
  });
}

async function seedDemoCatalog(): Promise<void> {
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
}

async function seedDemoReservations(): Promise<void> {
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
  // 10 minutes after seeding unless a manager confirms them first. Running the
  // seed again restores the demo rows, including their holds.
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
      // Demo rows are refreshed on every seed run so dates stay relative to
      // today and PENDING holds can be demonstrated again. Only rows with the
      // reserved TH-DEMO-* codes are touched; real bookings are never updated.
      create: reservation,
      update: {
        startsAt: reservation.startsAt,
        endsAt: reservation.endsAt,
        guestCount: reservation.guestCount,
        status: reservation.status,
        holdExpiresAt: reservation.holdExpiresAt,
        comment: reservation.comment,
        tableId: reservation.tableId,
        customerId: reservation.customerId,
      },
    });
  }
}

async function seedStaff(): Promise<void> {
  const seedStaffPassword = process.env.SEED_STAFF_PASSWORD;
  const existingStaffUser = await prisma.staffUser.findUnique({
    where: { email: seedConfig.staffEmail },
    select: { id: true, passwordHash: true },
  });

  if (!existingStaffUser && !seedStaffPassword) {
    throw new Error(
      `Set SEED_STAFF_PASSWORD (at least 16 characters) to create the first staff account (${seedConfig.staffEmail}).`,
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

  if (
    !existingStaffUser &&
    seedConfig.isProduction &&
    !process.env.SEED_STAFF_EMAIL?.trim()
  ) {
    throw new Error(
      "Set SEED_STAFF_EMAIL to the production owner email before creating the first staff account.",
    );
  }

  if (!existingStaffUser && seedStaffPassword) {
    await prisma.staffUser.create({
      data: {
        id: stableId(400),
        email: seedConfig.staffEmail,
        passwordHash: await hash(seedStaffPassword, 12),
        // The seeded account is the first login and must be able to manage
        // settings and staff, otherwise a fresh install would have no owner.
        role: "OWNER",
      },
    });
    return;
  }

  if (existingStaffUser && seedStaffPassword) {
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
}

async function main() {
  await seedRestaurant();
  await seedStaff();

  if (seedConfig.demoEnabled) {
    await seedDemoCatalog();
    await seedDemoReservations();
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

  console.info("Seed completed:", {
    demoData: seedConfig.demoEnabled,
    configuredRestaurantName: seedConfig.restaurantName,
    staffEmail: seedConfig.staffEmail,
    rows: {
      restaurants,
      zones,
      tables,
      customers,
      reservations,
      staffUsers,
    },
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
