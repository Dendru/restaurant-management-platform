import { Temporal } from "@js-temporal/polyfill";
import { ServiceError } from "@/server/services/errors";

/**
 * Maximum length of an analytics range. The floor is deliberately generous
 * (a full year plus a day) while still protecting the server from a customer
 * asking for "all history" and from rendering thousands of chart points.
 */
export const MAX_ANALYTICS_RANGE_DAYS = 366;

export interface LocalDateRange {
  /** First local date, inclusive, as YYYY-MM-DD. */
  from: string;
  /** Last local date, inclusive, as YYYY-MM-DD. */
  to: string;
  /** Instant of `from` at 00:00 in the restaurant timezone. */
  start: Date;
  /** Instant of the day after `to` at 00:00 in the restaurant timezone. */
  endExclusive: Date;
  /** Number of calendar days in the range, inclusive. */
  days: number;
  /** Every local date in the range, ascending. */
  dates: string[];
}

export interface LocalDateParts {
  /** Local calendar date as YYYY-MM-DD. */
  date: string;
  /** 0 = Monday ... 6 = Sunday. */
  weekday: number;
  /** Local hour, 0..23. */
  hour: number;
}

function invalidRange(message: string, details?: unknown): ServiceError {
  return new ServiceError("INVALID_ANALYTICS_RANGE", message, 400, details);
}

function invalidTimezone(): ServiceError {
  return new ServiceError(
    "INVALID_RESTAURANT_CONFIGURATION",
    "Не удалось применить часовой пояс ресторана",
    500,
  );
}

/**
 * Resolves local midnight to an instant.
 *
 * Range boundaries use the "compatible" disambiguation on purpose: a few
 * timezones shift DST exactly at midnight, so one local midnight per year may
 * not exist or may happen twice. "Compatible" picks the earliest instant for
 * an ambiguous midnight and shifts a nonexistent one forward, which keeps the
 * half-open interval `[start, endExclusive)` continuous and non-overlapping.
 */
function localDayStart(date: Temporal.PlainDate, timezone: string): Date {
  try {
    const instant = date
      .toPlainDateTime(Temporal.PlainTime.from("00:00"))
      .toZonedDateTime(timezone, { disambiguation: "compatible" })
      .toInstant();

    return new Date(Number(instant.epochMilliseconds));
  } catch {
    throw invalidTimezone();
  }
}

/**
 * Builds a half-open instant interval `[start, endExclusive)` from two local
 * dates (both inclusive) in the restaurant timezone.
 *
 * Keeping the boundaries in the restaurant timezone is what makes a "day"
 * mean the restaurant's business day even across DST transitions.
 */
export function resolveLocalDateRange(
  from: string,
  to: string,
  timezone: string,
): LocalDateRange {
  let startDate: Temporal.PlainDate;
  let endDate: Temporal.PlainDate;

  try {
    startDate = Temporal.PlainDate.from(from);
    endDate = Temporal.PlainDate.from(to);
  } catch {
    throw invalidRange("Некорректный диапазон дат");
  }

  const difference = startDate.until(endDate, { largestUnit: "day" }).days;

  if (difference < 0) {
    throw invalidRange("Дата начала не может быть позже даты окончания");
  }

  const days = difference + 1;

  if (days > MAX_ANALYTICS_RANGE_DAYS) {
    throw invalidRange(
      `Диапазон не может превышать ${MAX_ANALYTICS_RANGE_DAYS} дней`,
      { days, maxDays: MAX_ANALYTICS_RANGE_DAYS },
    );
  }

  const dates: string[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    dates.push(startDate.add({ days: offset }).toString());
  }

  return {
    from: startDate.toString(),
    to: endDate.toString(),
    start: localDayStart(startDate, timezone),
    endExclusive: localDayStart(endDate.add({ days: 1 }), timezone),
    days,
    dates,
  };
}

/**
 * Converts a stored UTC instant to the restaurant-local calendar date, weekday
 * and hour. Weekday is zero-based from Monday.
 */
export function getLocalDateParts(
  instant: Date,
  timezone: string,
): LocalDateParts {
  try {
    const zoned = Temporal.Instant.fromEpochMilliseconds(
      instant.getTime(),
    ).toZonedDateTimeISO(timezone);

    return {
      date: zoned.toPlainDate().toString(),
      weekday: zoned.dayOfWeek - 1,
      hour: zoned.hour,
    };
  } catch {
    throw invalidTimezone();
  }
}

/**
 * Returns the last `days` local calendar dates, ending today in the restaurant
 * timezone. `days: 7` means today and the six preceding days.
 */
export function resolveTrailingLocalDates(
  days: number,
  timezone: string,
  now: Date,
): { from: string; to: string } {
  if (!Number.isInteger(days) || days < 1) {
    throw invalidRange("Некорректная длина периода");
  }

  try {
    const today = Temporal.Instant.fromEpochMilliseconds(
      now.getTime(),
    )
      .toZonedDateTimeISO(timezone)
      .toPlainDate();

    return {
      from: today.subtract({ days: days - 1 }).toString(),
      to: today.toString(),
    };
  } catch {
    throw invalidTimezone();
  }
}
