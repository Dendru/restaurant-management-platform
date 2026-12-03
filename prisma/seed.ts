import { compare, hash } from "bcryptjs";
import { createDirectPrismaClient } from "../src/lib/create-prisma-client";
import { defaultGridTablePosition } from "../src/lib/floor-layout";
import { normalizePhoneNumber } from "../src/lib/phone";
import {
  assertDemoModeReady,
  getDemoStaffEmail,
  isDemoModeEnabled,
} from "../src/server/auth/demo";
import { evaluateDemoResetSafety } from "../src/server/demo/reset-guard";

const idPrefix = "00000000-0000-4000-8000-";
const restaurantId = `${idPrefix}000000000001`;

function stableId(value: number): string {
  return `${idPrefix}${String(value).padStart(12, "0")}`;
}

interface SeedConfig {
  demoEnabled: boolean;
  isProduction: boolean;
  isDemoDeployment: boolean;
  resetDemo: boolean;
  restaurantName: string;
  staffEmail: string;
  demoStaffEmail: string;
  demoHoldMinutes: number;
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
 *
 * Demo Mode is a separate, stricter deployment: DEMO_MODE_ENABLED=true must be
 * paired with a direct database URL that points exactly at DEMO_DATABASE_NAME
 * (DATABASE_URL, or PREVIEW_DATABASE_URL in a Vercel Preview). Any mismatch
 * aborts before a database client is created. The demo database is always
 * seeded with demo rows, and the production interlock does not apply because
 * the database itself has been proven to be the demo database.
 */
function resolveSeedConfig(): SeedConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const isDemoDeployment = isDemoModeEnabled(process.env);

  if (isDemoDeployment) {
    assertDemoModeReady(process.env);
  }

  const resetDemo = readBoolean("SEED_RESET_DEMO", false);

  if (resetDemo && !isDemoDeployment) {
    throw new Error(
      "SEED_RESET_DEMO requires DEMO_MODE_ENABLED=true and the direct database " +
        "URL (DATABASE_URL or PREVIEW_DATABASE_URL) pointing at DEMO_DATABASE_NAME.",
    );
  }

  const demoEnabled = isDemoDeployment
    ? true
    : readBoolean("SEED_DEMO_DATA", !isProduction);

  if (
    !isDemoDeployment &&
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

  const demoStaffEmail = getDemoStaffEmail(process.env);
  const holdRaw = process.env.SEED_DEMO_HOLD_MINUTES?.trim();
  const demoHoldMinutes = holdRaw ? Number(holdRaw) : 10;

  if (
    !Number.isInteger(demoHoldMinutes) ||
    demoHoldMinutes < 1 ||
    demoHoldMinutes > 10_080
  ) {
    throw new Error(
      "SEED_DEMO_HOLD_MINUTES must be an integer between 1 and 10080.",
    );
  }

  return {
    demoEnabled,
    isProduction,
    isDemoDeployment,
    resetDemo,
    restaurantName,
    staffEmail,
    demoStaffEmail,
    demoHoldMinutes,
  };
}

const seedConfig = resolveSeedConfig();
const prisma = createDirectPrismaClient();

const zoneDefinitions = [
  { id: 10, name: "Основной зал" },
  { id: 11, name: "У окна" },
  { id: 12, name: "Терраса" },
];

const tableDefinitions = Array.from({ length: 18 }, (_, index) => {
  const zone = zoneDefinitions[Math.floor(index / 6)];
  // Per zone: two 2-seat tables, two 4-seat tables, one 6-seat and one
  // 12-seat table. The 12-seat table keeps the public form's full 1–12 party
  // range bookable in the demo instead of offering sizes the floor cannot seat.
  const capacities = [2, 2, 4, 4, 6, 12];
  const positionInZone = index % 6;
  const position = defaultGridTablePosition(positionInZone);

  return {
    id: stableId(100 + index),
    name: `Стол ${String(index + 1).padStart(2, "0")}`,
    capacity: capacities[index % capacities.length],
    zoneId: stableId(zone.id),
    restaurantId,
    isActive: true,
    // A reset deletes and recreates the demo tables, so the seed has to place
    // them again. A normal reseed only updates capacity and keeps any layout
    // changes made by a demo visitor.
    ...position,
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

/**
 * A few bookings for the current day. The admin dashboard opens on "today", so
 * a demo database without them would show an empty overview even though the
 * history and the coming two weeks are full of reservations. Times are UTC and
 * map to 12:00, 17:00 and 20:00 in the seeded Europe/Moscow restaurant.
 */
const todayReservations = [
  {
    tableIndex: 0,
    customerIndex: 0,
    guestCount: 2,
    hour: 9,
    status: "CONFIRMED",
    comment: null,
  },
  {
    tableIndex: 3,
    customerIndex: 1,
    guestCount: 4,
    hour: 14,
    status: "CONFIRMED",
    comment: "Столик у окна",
  },
  {
    tableIndex: 6,
    customerIndex: 2,
    guestCount: 2,
    hour: 17,
    status: "PENDING",
    comment: null,
  },
] as const;

async function seedRestaurant(): Promise<void> {
  const canonical = {
    name: seedConfig.restaurantName,
    openTime: "10:00",
    closeTime: "23:00",
    slotIntervalMinutes: 30,
    defaultDurationMinutes: 120,
    timezone: "Europe/Moscow",
    isActive: true,
  };

  await prisma.restaurant.upsert({
    where: { id: restaurantId },
    create: { id: restaurantId, ...canonical },
    // A reset restores the canonical demo settings. A normal seed keeps the
    // operator's existing configuration untouched.
    update: seedConfig.resetDemo ? canonical : {},
  });
}

async function readDemoResetSnapshot() {
  const [staff, reservations, customers, tables, zones] = await Promise.all([
    prisma.staffUser.findMany({
      select: { email: true, isDemo: true },
    }),
    prisma.reservation.count(),
    prisma.customer.count(),
    prisma.table.count(),
    prisma.zone.count(),
  ]);

  return {
    staff,
    counts: { reservations, customers, tables, zones },
  };
}

/**
 * Clears the demo database before the canonical seed runs. The shared safety
 * rules refuse to touch a database that contains non-demo staff or unexplained
 * rows, so an environment mistake cannot erase a real restaurant.
 */
async function resetDemoDatabase(): Promise<void> {
  const snapshot = await readDemoResetSnapshot();
  const plan = evaluateDemoResetSafety(snapshot, seedConfig.demoStaffEmail);

  if (!plan.allowed) {
    throw new Error(`Refusing to reset the demo database: ${plan.reason}.`);
  }

  if (plan.mode === "initialize") {
    return;
  }

  await prisma.$transaction([
    prisma.reservation.deleteMany({}),
    prisma.customer.deleteMany({}),
    prisma.table.deleteMany({}),
    prisma.zone.deleteMany({}),
    prisma.restaurant.deleteMany({ where: { id: { not: restaurantId } } }),
    prisma.staffUser.deleteMany({ where: { isDemo: true } }),
  ]);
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
      // Capacity is canonical demo data; the floor layout (position/shape) is
      // left untouched so a demo visitor's edits survive a reseed.
      update: { capacity: table.capacity },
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
  // bookings created through the public API. The default is 10 minutes for
  // local work; the public demo deployment sets a longer value because the
  // account is read-only and cannot confirm the pending bookings.
  const demoPendingHoldExpiresAt = new Date(
    Date.now() + seedConfig.demoHoldMinutes * 60 * 1000,
  );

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

  // Keep the default dashboard date useful. These rows are separate from the
  // day-offset series so the historical/future distribution stays stable.
  for (const [index, today] of todayReservations.entries()) {
    const table = tableDefinitions[today.tableIndex];
    const startsAt = new Date(startOfToday);
    startsAt.setUTCHours(today.hour, 0, 0, 0);

    const reservation = {
      id: stableId(500 + index),
      startsAt,
      endsAt: new Date(startsAt.getTime() + 120 * 60 * 1000),
      guestCount: today.guestCount,
      status: today.status,
      holdExpiresAt:
        today.status === "PENDING" ? demoPendingHoldExpiresAt : null,
      comment: today.comment,
      confirmationCode: `TH-DEMO-T${String(index + 1).padStart(2, "0")}`,
      restaurantId,
      tableId: table.id,
      customerId: customerIds[today.customerIndex],
    };

    await prisma.reservation.upsert({
      where: { confirmationCode: reservation.confirmationCode },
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

async function seedDemoStaff(): Promise<void> {
  const demoPassword = process.env.DEMO_STAFF_PASSWORD?.trim();

  if (!demoPassword) {
    throw new Error(
      `Set DEMO_STAFF_PASSWORD (at least 16 characters) to create the demo account (${seedConfig.demoStaffEmail}).`,
    );
  }

  if (demoPassword.length < 16 || demoPassword.length > 128) {
    throw new Error(
      "DEMO_STAFF_PASSWORD must contain between 16 and 128 characters.",
    );
  }

  const staffUsers = await prisma.staffUser.findMany({
    select: {
      id: true,
      email: true,
      isDemo: true,
      passwordHash: true,
    },
  });

  // A demo database must contain exactly one, explicitly flagged account.
  // Refusing here also guarantees that an existing normal employee can never
  // be converted into the public demo account by re-running the seed.
  const nonDemoStaff = staffUsers.filter((member) => !member.isDemo);

  if (nonDemoStaff.length > 0) {
    throw new Error(
      "Refusing to seed a demo database that contains non-demo staff accounts. " +
        "The demo database must only hold the demo account.",
    );
  }

  const unexpectedDemoStaff = staffUsers.filter(
    (member) =>
      member.isDemo &&
      member.email.toLowerCase() !== seedConfig.demoStaffEmail,
  );

  if (unexpectedDemoStaff.length > 0) {
    throw new Error(
      `Refusing to seed a demo database that contains demo accounts other than ${seedConfig.demoStaffEmail}.`,
    );
  }

  const existingStaffUser = staffUsers.find(
    (member) => member.email.toLowerCase() === seedConfig.demoStaffEmail,
  );

  if (!existingStaffUser) {
    await prisma.staffUser.create({
      data: {
        id: stableId(400),
        email: seedConfig.demoStaffEmail,
        passwordHash: await hash(demoPassword, 12),
        role: "MANAGER",
        isActive: true,
        isDemo: true,
      },
    });
    return;
  }

  const passwordMatches = await compare(
    demoPassword,
    existingStaffUser.passwordHash,
  );

  await prisma.staffUser.update({
    where: { id: existingStaffUser.id },
    data: {
      role: "MANAGER",
      isActive: true,
      isDemo: true,
      ...(passwordMatches
        ? {}
        : { passwordHash: await hash(demoPassword, 12) }),
    },
  });
}

async function seedStaff(): Promise<void> {
  if (seedConfig.isDemoDeployment) {
    await seedDemoStaff();
    return;
  }

  // A normal seed must never add an owner to a database that already holds
  // demo accounts, and it must not create a normal account with the reserved
  // demo email. Both cases would blur the boundary between demo and real data.
  const demoStaffCount = await prisma.staffUser.count({
    where: { isDemo: true },
  });

  if (demoStaffCount > 0) {
    throw new Error(
      "This database contains demo staff accounts. Set DEMO_MODE_ENABLED=true " +
        "and point the direct database URL (DATABASE_URL or PREVIEW_DATABASE_URL) " +
        "at DEMO_DATABASE_NAME to seed it as a demo database.",
    );
  }

  if (seedConfig.staffEmail === seedConfig.demoStaffEmail) {
    throw new Error(
      "SEED_STAFF_EMAIL must not use the demo account email. Use DEMO_STAFF_EMAIL for demo mode.",
    );
  }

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
  if (seedConfig.resetDemo) {
    await resetDemoDatabase();
  }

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
    demoMode: seedConfig.isDemoDeployment,
    resetDemo: seedConfig.resetDemo,
    configuredRestaurantName: seedConfig.restaurantName,
    staffEmail: seedConfig.isDemoDeployment
      ? seedConfig.demoStaffEmail
      : seedConfig.staffEmail,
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
