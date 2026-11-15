import { describe, expect, it } from "vitest";
import {
  getLocalDateParts,
  MAX_ANALYTICS_RANGE_DAYS,
  resolveLocalDateRange,
  resolveTrailingLocalDates,
} from "@/server/services/analytics-time";

describe("analytics period boundaries", () => {
  it("converts local dates to a half-open instant interval", () => {
    const range = resolveLocalDateRange(
      "2026-11-01",
      "2026-11-03",
      "Europe/Moscow",
    );

    expect(range.from).toBe("2026-11-01");
    expect(range.to).toBe("2026-11-03");
    expect(range.days).toBe(3);
    expect(range.dates).toEqual([
      "2026-11-01",
      "2026-11-02",
      "2026-11-03",
    ]);
    // Moscow is UTC+3 all year: local midnight is 21:00 UTC the day before.
    expect(range.start.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    expect(range.endExclusive.toISOString()).toBe("2026-11-03T21:00:00.000Z");
  });

  it("keeps the interval continuous across the spring DST transition", () => {
    const range = resolveLocalDateRange(
      "2026-03-28",
      "2026-03-30",
      "Europe/London",
    );

    // 28 March is still GMT, 30 March is already BST (UTC+1).
    expect(range.start.toISOString()).toBe("2026-03-28T00:00:00.000Z");
    expect(range.endExclusive.toISOString()).toBe("2026-03-30T23:00:00.000Z");
    expect(range.days).toBe(3);
  });

  it("keeps the interval continuous across the autumn DST transition", () => {
    const range = resolveLocalDateRange(
      "2026-10-24",
      "2026-10-26",
      "Europe/London",
    );

    expect(range.start.toISOString()).toBe("2026-10-23T23:00:00.000Z");
    expect(range.endExclusive.toISOString()).toBe("2026-10-27T00:00:00.000Z");
    expect(range.days).toBe(3);
  });

  it("rejects reversed dates and ranges longer than a year", () => {
    expect(() =>
      resolveLocalDateRange("2026-11-10", "2026-11-01", "Europe/Moscow"),
    ).toThrowError(
      expect.objectContaining({ code: "INVALID_ANALYTICS_RANGE", status: 400 }),
    );

    const tooLongStart = "2024-01-01";
    const tooLongEnd = "2025-01-02";
    expect(() =>
      resolveLocalDateRange(tooLongStart, tooLongEnd, "Europe/Moscow"),
    ).toThrowError(
      expect.objectContaining({
        code: "INVALID_ANALYTICS_RANGE",
        details: expect.objectContaining({
          maxDays: MAX_ANALYTICS_RANGE_DAYS,
        }),
      }),
    );
  });

  it("resolves trailing dates using the restaurant day, not the UTC day", () => {
    // 22:30 UTC is already the next day in Moscow (01:30).
    const now = new Date("2026-11-10T22:30:00.000Z");

    expect(resolveTrailingLocalDates(7, "Europe/Moscow", now)).toEqual({
      from: "2026-11-05",
      to: "2026-11-11",
    });
    expect(resolveTrailingLocalDates(1, "Europe/Moscow", now)).toEqual({
      from: "2026-11-11",
      to: "2026-11-11",
    });
  });
});

describe("restaurant-local time buckets", () => {
  it("maps UTC instants to local date, weekday and hour", () => {
    // Wednesday, 4 November 2026, 12:00 in Moscow.
    expect(
      getLocalDateParts(new Date("2026-11-04T09:00:00.000Z"), "Europe/Moscow"),
    ).toEqual({ date: "2026-11-04", weekday: 2, hour: 12 });

    // Sunday, 8 November 2026, 10:30 in Moscow.
    expect(
      getLocalDateParts(new Date("2026-11-08T07:30:00.000Z"), "Europe/Moscow"),
    ).toEqual({ date: "2026-11-08", weekday: 6, hour: 10 });
  });

  it("uses the post-transition offset after the spring DST jump", () => {
    // 00:30 UTC is 00:30 GMT; 01:30 UTC is already 02:30 BST.
    expect(
      getLocalDateParts(new Date("2026-03-29T00:30:00.000Z"), "Europe/London"),
    ).toEqual({ date: "2026-03-29", weekday: 6, hour: 0 });
    expect(
      getLocalDateParts(new Date("2026-03-29T01:30:00.000Z"), "Europe/London"),
    ).toEqual({ date: "2026-03-29", weekday: 6, hour: 2 });
  });

  it("buckets both occurrences of an ambiguous autumn hour together", () => {
    // On 25 October 2026 London repeats 01:00–01:59. Both instants are the same
    // local date and hour, so the distribution counts them once per booking.
    expect(
      getLocalDateParts(new Date("2026-10-25T00:30:00.000Z"), "Europe/London"),
    ).toEqual({ date: "2026-10-25", weekday: 6, hour: 1 });
    expect(
      getLocalDateParts(new Date("2026-10-25T01:30:00.000Z"), "Europe/London"),
    ).toEqual({ date: "2026-10-25", weekday: 6, hour: 1 });
  });
});
