import { ReservationStatus } from "@/types/reservation";

export const reservationStatusLabels: Record<ReservationStatus, string> = {
  PENDING: "Ожидает",
  CONFIRMED: "Подтверждена",
  CANCELLED: "Отменена",
  COMPLETED: "Завершена",
  NO_SHOW: "Неявка",
};

export const reservationStatusOptions: Array<{
  value: ReservationStatus | "";
  label: string;
}> = [
  { value: "", label: "Все статусы" },
  { value: ReservationStatus.PENDING, label: reservationStatusLabels.PENDING },
  {
    value: ReservationStatus.CONFIRMED,
    label: reservationStatusLabels.CONFIRMED,
  },
  {
    value: ReservationStatus.CANCELLED,
    label: reservationStatusLabels.CANCELLED,
  },
  {
    value: ReservationStatus.COMPLETED,
    label: reservationStatusLabels.COMPLETED,
  },
  { value: ReservationStatus.NO_SHOW, label: reservationStatusLabels.NO_SHOW },
];

export type ActionStatus = Exclude<ReservationStatus, "PENDING">;

/**
 * Mirrors the transitions allowed by `updateAdminReservationStatus` on the
 * server. The server stays authoritative; this only decides which buttons to
 * render.
 */
export function availableReservationActions(
  status: ReservationStatus,
): ActionStatus[] {
  if (status === ReservationStatus.PENDING) {
    return [ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED];
  }
  if (status === ReservationStatus.CONFIRMED) {
    return [
      ReservationStatus.COMPLETED,
      ReservationStatus.NO_SHOW,
      ReservationStatus.CANCELLED,
    ];
  }
  return [];
}

export function formatReservationDateTime(
  value: string,
  timezone: string,
): string {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

export function formatReservationTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

/**
 * Returns a confirmation prompt for actions that cannot be undone through the
 * UI, or null when the action is safe to apply directly.
 */
export function reservationActionConfirmation(
  status: ActionStatus,
): string | null {
  if (status === ReservationStatus.CANCELLED) {
    return "Отменить бронирование? Стол будет освобождён, действие необратимо.";
  }
  if (status === ReservationStatus.NO_SHOW) {
    return "Отметить неявку гостя? Изменить это решение через интерфейс будет нельзя.";
  }
  if (status === ReservationStatus.COMPLETED) {
    return "Завершить бронирование? Статус нельзя будет изменить.";
  }
  return null;
}

export function isActionStatus(value: string): value is ActionStatus {
  return value !== ReservationStatus.PENDING && value in reservationStatusLabels;
}