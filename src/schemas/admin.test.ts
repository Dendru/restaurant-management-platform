import { describe, expect, it } from "vitest";
import {
  adminAnalyticsQuerySchema,
  assignReservationTableSchema,
  reservationIdSchema,
} from "@/schemas/admin";
import {
  createTableSchema,
  createZoneSchema,
  updateTableSchema,
  updateZoneSchema,
  zoneIdSchema,
} from "@/schemas/floor";
import { updateRestaurantSettingsSchema } from "@/schemas/restaurant-settings";

const zoneId = "00000000-0000-4000-8000-000000000030";

const validSettings = {
  openTime: "10:00",
  closeTime: "23:00",
  timezone: "Europe/Moscow",
  slotIntervalMinutes: 30,
  defaultDurationMinutes: 120,
  isActive: true,
};

describe("restaurant settings schema", () => {
  it("accepts a valid settings payload", () => {
    expect(updateRestaurantSettingsSchema.parse(validSettings)).toEqual(
      validSettings,
    );
  });

  it("rejects malformed times, unknown timezones and out-of-range values", () => {
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        openTime: "9:00",
      }).success,
    ).toBe(false);
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        timezone: "Mars/Olympus",
      }).success,
    ).toBe(false);
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        slotIntervalMinutes: 4,
      }).success,
    ).toBe(false);
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        slotIntervalMinutes: 30.5,
      }).success,
    ).toBe(false);
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        defaultDurationMinutes: 6000,
      }).success,
    ).toBe(false);
  });

  it("rejects equal opening and closing times and unknown fields", () => {
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        closeTime: "10:00",
      }).success,
    ).toBe(false);
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        admin: true,
      }).success,
    ).toBe(false);
  });

  it("allows an overnight shift where closing time is before opening", () => {
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        openTime: "18:00",
        closeTime: "02:00",
      }).success,
    ).toBe(true);
  });

  it("accepts a visit duration that exactly fits the operating window", () => {
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        openTime: "10:00",
        closeTime: "12:00",
        slotIntervalMinutes: 30,
        defaultDurationMinutes: 120,
      }).success,
    ).toBe(true);
    expect(
      updateRestaurantSettingsSchema.safeParse({
        ...validSettings,
        openTime: "22:00",
        closeTime: "00:00",
        slotIntervalMinutes: 30,
        defaultDurationMinutes: 120,
      }).success,
    ).toBe(true);
  });

  it("rejects a visit duration longer than a normal operating window", () => {
    const result = updateRestaurantSettingsSchema.safeParse({
      ...validSettings,
      openTime: "10:00",
      closeTime: "12:00",
      defaultDurationMinutes: 121,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["defaultDurationMinutes"],
        }),
      );
    }
  });

  it("rejects a visit duration longer than an overnight operating window", () => {
    const result = updateRestaurantSettingsSchema.safeParse({
      ...validSettings,
      openTime: "18:00",
      closeTime: "02:00",
      defaultDurationMinutes: 481,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["defaultDurationMinutes"],
        }),
      );
    }
  });
});

describe("floor schemas", () => {
  it("trims zone names and defaults isActive for creation", () => {
    expect(createZoneSchema.parse({ name: "  Терраса  " })).toEqual({
      name: "Терраса",
      isActive: true,
    });
    expect(updateZoneSchema.parse({ name: "Зал", isActive: false })).toEqual({
      name: "Зал",
      isActive: false,
    });
  });

  it("rejects empty zone names and unknown fields", () => {
    expect(createZoneSchema.safeParse({ name: " " }).success).toBe(false);
    expect(
      createZoneSchema.safeParse({ name: "Зал", restaurantId: "other" }).success,
    ).toBe(false);
  });

  it("validates table capacity and zone identifiers", () => {
    const table = {
      name: "Стол 01",
      capacity: 4,
      zoneId,
      isActive: true,
    };

    expect(createTableSchema.parse(table)).toEqual(table);
    expect(
      createTableSchema.safeParse({ ...table, capacity: 0 }).success,
    ).toBe(false);
    expect(
      createTableSchema.safeParse({ ...table, capacity: 2.5 }).success,
    ).toBe(false);
    expect(
      createTableSchema.safeParse({ ...table, capacity: 51 }).success,
    ).toBe(false);
    expect(
      createTableSchema.safeParse({ ...table, zoneId: "zone-1" }).success,
    ).toBe(false);
    expect(updateTableSchema.safeParse(table).success).toBe(true);
  });

  it("requires a UUID for zone identifiers", () => {
    expect(zoneIdSchema.safeParse(zoneId).success).toBe(true);
    expect(zoneIdSchema.safeParse("zone-1").success).toBe(false);
  });
});

describe("analytics query schema", () => {
  it("accepts a preset range", () => {
    expect(adminAnalyticsQuerySchema.parse({ range: "30d" })).toEqual({
      range: "30d",
    });
    expect(adminAnalyticsQuerySchema.parse({})).toEqual({});
  });

  it("accepts a custom inclusive date range", () => {
    expect(
      adminAnalyticsQuerySchema.parse({
        from: "2026-11-01",
        to: "2026-11-30",
      }),
    ).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("rejects unknown presets and malformed dates", () => {
    expect(
      adminAnalyticsQuerySchema.safeParse({ range: "1y" }).success,
    ).toBe(false);
    expect(
      adminAnalyticsQuerySchema.safeParse({
        from: "2026-02-30",
        to: "2026-03-01",
      }).success,
    ).toBe(false);
    expect(
      adminAnalyticsQuerySchema.safeParse({ range: "7d", extra: true }).success,
    ).toBe(false);
    expect(
      adminAnalyticsQuerySchema.safeParse({
        range: "7d",
        restaurantId: "restaurant-other",
      }).success,
    ).toBe(false);
  });

  it("requires both custom dates and forbids mixing them with a preset", () => {
    expect(
      adminAnalyticsQuerySchema.safeParse({ from: "2026-11-01" }).success,
    ).toBe(false);
    expect(
      adminAnalyticsQuerySchema.safeParse({ to: "2026-11-01" }).success,
    ).toBe(false);
    expect(
      adminAnalyticsQuerySchema.safeParse({
        range: "7d",
        from: "2026-11-01",
        to: "2026-11-07",
      }).success,
    ).toBe(false);
  });

  it("rejects a range whose start is after its end", () => {
    expect(
      adminAnalyticsQuerySchema.safeParse({
        from: "2026-11-30",
        to: "2026-11-01",
      }).success,
    ).toBe(false);
  });
});

describe("reservation assignment schemas", () => {
  it("requires a UUID table identifier", () => {
    expect(
      assignReservationTableSchema.parse({ tableId: zoneId }),
    ).toEqual({ tableId: zoneId });
    expect(
      assignReservationTableSchema.safeParse({ tableId: "table-1" }).success,
    ).toBe(false);
    expect(
      assignReservationTableSchema.safeParse({ tableId: zoneId, force: true })
        .success,
    ).toBe(false);
  });

  it("validates reservation identifiers", () => {
    expect(reservationIdSchema.safeParse(zoneId).success).toBe(true);
    expect(reservationIdSchema.safeParse("reservation-1").success).toBe(false);
  });
});