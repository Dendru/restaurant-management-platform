import { Temporal } from "@js-temporal/polyfill";
import { ServiceError } from "@/server/services/errors";

export interface RestaurantSchedule {
  openTime: string;
  closeTime: string;
  slotIntervalMinutes: number;
  defaultDurationMinutes: number;
  timezone: string;
}

export interface TimeWindow {
  time: string;
  startsAt: Date;
  endsAt: Date;
}

function parseTime(value: string): {
  hour: number;
  minute: number;
  total: number;
} {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  const hour = match ? Number(match[1]) : -1;
  const minute = match ? Number(match[2]) : -1;

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "В настройках ресторана указано некорректное время работы",
      500,
    );
  }

  return { hour, minute, total: hour * 60 + minute };
}

function toInstant(
  dateTime: Temporal.PlainDateTime,
  timezone: string,
): Temporal.Instant | undefined {
  try {
    return dateTime
      .toZonedDateTime(timezone, { disambiguation: "reject" })
      .toInstant();
  } catch {
    return undefined;
  }
}

export function getLocalDateTimeInstant(
  date: string,
  time: string,
  timezone: string,
): Temporal.Instant | undefined {
  try {
    const plainDateTime = Temporal.PlainDate.from(date).toPlainDateTime(
      Temporal.PlainTime.from(time),
    );
    return toInstant(plainDateTime, timezone);
  } catch {
    return undefined;
  }
}

export function getDailyTimeWindows(
  schedule: RestaurantSchedule,
  date: string,
): TimeWindow[] {
  const opening = parseTime(schedule.openTime);
  const closing = parseTime(schedule.closeTime);

  if (
    schedule.slotIntervalMinutes <= 0 ||
    schedule.defaultDurationMinutes <= 0
  ) {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "Интервал и длительность бронирования должны быть положительными",
      500,
    );
  }

  let localDate: Temporal.PlainDate;
  let closeInstant: Temporal.Instant | undefined;

  try {
    localDate = Temporal.PlainDate.from(date);
    const closeDate =
      closing.total <= opening.total ? localDate.add({ days: 1 }) : localDate;
    const closeDateTime = closeDate.toPlainDateTime(
      Temporal.PlainTime.from(schedule.closeTime),
    );
    closeInstant = toInstant(closeDateTime, schedule.timezone);
  } catch {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "Не удалось применить часовой пояс или время работы ресторана",
      500,
    );
  }

  if (!closeInstant) {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "Время закрытия неоднозначно или не существует в часовом поясе ресторана",
      500,
    );
  }

  const operatingMinutes =
    (closing.total <= opening.total ? closing.total + 1440 : closing.total) -
    opening.total;
  const openingTime = Temporal.PlainTime.from(schedule.openTime);
  const windows: TimeWindow[] = [];

  for (
    let offset = 0;
    offset + schedule.defaultDurationMinutes <= operatingMinutes;
    offset += schedule.slotIntervalMinutes
  ) {
    const localStart = localDate
      .toPlainDateTime(openingTime)
      .add({ minutes: offset });
    const startInstant = toInstant(localStart, schedule.timezone);

    if (!startInstant) {
      continue;
    }

    const endInstant = startInstant.add({
      minutes: schedule.defaultDurationMinutes,
    });

    if (Temporal.Instant.compare(endInstant, closeInstant) > 0) {
      continue;
    }

    windows.push({
      time: localStart.toPlainTime().toString({ smallestUnit: "minute" }),
      startsAt: new Date(Number(startInstant.epochMilliseconds)),
      endsAt: new Date(Number(endInstant.epochMilliseconds)),
    });
  }

  return windows;
}

export function isDateInRestaurantPast(
  date: string,
  timezone: string,
  now: Temporal.Instant = Temporal.Now.instant(),
): boolean {
  try {
    const requestedDate = Temporal.PlainDate.from(date);
    const restaurantDate = now.toZonedDateTimeISO(timezone).toPlainDate();
    return Temporal.PlainDate.compare(requestedDate, restaurantDate) < 0;
  } catch {
    throw new ServiceError(
      "INVALID_RESTAURANT_CONFIGURATION",
      "Не удалось определить текущую дату в часовом поясе ресторана",
      500,
    );
  }
}
