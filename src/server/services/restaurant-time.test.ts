import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it } from "vitest";
import {
  getDailyTimeWindows,
  getLocalDateTimeInstant,
  isDateInRestaurantPast,
  type RestaurantSchedule,
} from "@/server/services/restaurant-time";

const baseSchedule: RestaurantSchedule = {
  openTime: "10:00",
  closeTime: "23:00",
  slotIntervalMinutes: 30,
  defaultDurationMinutes: 120,
  timezone: "Europe/Moscow",
};

describe("restaurant time windows", () => {
  it("generates slots on the configured interval and respects closing time", () => {
    const windows = getDailyTimeWindows(baseSchedule, "2026-11-02");

    expect(windows[0].time).toBe("10:00");
    expect(windows.at(-1)?.time).toBe("21:00");
    expect(windows.at(-1)?.endsAt.toISOString()).toBe(
      "2026-11-02T20:00:00.000Z",
    );
  });

  it("supports opening hours that pass midnight", () => {
    const windows = getDailyTimeWindows(
      {
        ...baseSchedule,
        openTime: "22:00",
        closeTime: "02:00",
        defaultDurationMinutes: 60,
      },
      "2026-11-02",
    );

    expect(windows.map(({ time }) => time)).toEqual([
      "22:00",
      "22:30",
      "23:00",
      "23:30",
      "00:00",
      "00:30",
      "01:00",
    ]);
  });

  it("skips nonexistent local slots during the spring DST transition", () => {
    const windows = getDailyTimeWindows(
      {
        ...baseSchedule,
        openTime: "00:00",
        closeTime: "04:00",
        defaultDurationMinutes: 30,
        timezone: "Europe/London",
      },
      "2026-03-29",
    );

    expect(windows.map(({ time }) => time)).not.toContain("01:30");
    expect(
      getLocalDateTimeInstant("2026-03-29", "01:30", "Europe/London"),
    ).toBeUndefined();
  });

  it("rejects ambiguous local slots during the autumn DST transition", () => {
    const windows = getDailyTimeWindows(
      {
        ...baseSchedule,
        openTime: "00:00",
        closeTime: "04:00",
        defaultDurationMinutes: 30,
        timezone: "Europe/London",
      },
      "2026-10-25",
    );

    expect(windows.map(({ time }) => time)).not.toContain("01:30");
    expect(
      getLocalDateTimeInstant("2026-10-25", "01:30", "Europe/London"),
    ).toBeUndefined();
  });

  it("compares the requested day in the restaurant timezone", () => {
    const now = Temporal.Instant.from("2026-11-02T01:00:00Z");

    expect(isDateInRestaurantPast("2026-11-01", "Europe/Moscow", now)).toBe(
      true,
    );
    expect(isDateInRestaurantPast("2026-11-02", "Europe/Moscow", now)).toBe(
      false,
    );
  });
});
