export type ServiceErrorCode =
  | "RESTAURANT_UNAVAILABLE"
  | "INVALID_RESTAURANT_CONFIGURATION"
  | "DATE_IN_PAST"
  | "TIME_IN_PAST"
  | "INVALID_LOCAL_TIME"
  | "OUTSIDE_OPENING_HOURS"
  | "NO_TABLE_AVAILABLE"
  | "BOOKING_CONFLICT"
  | "RATE_LIMITED"
  | "AUTH_INVALID_CREDENTIALS"
  | "AUTH_REQUIRED"
  | "AUTH_RATE_LIMITED"
  | "DEMO_LOGIN_UNAVAILABLE"
  | "FORBIDDEN"
  | "DEMO_READ_ONLY"
  | "CSRF_REJECTED"
  | "STAFF_NOT_FOUND"
  | "DUPLICATE_EMAIL"
  | "LAST_OWNER"
  | "STAFF_CONFLICT"
  | "RESERVATION_NOT_FOUND"
  | "INVALID_STATUS_TRANSITION"
  | "RESERVATION_NOT_EDITABLE"
  | "ZONE_NOT_FOUND"
  | "TABLE_NOT_FOUND"
  | "INVALID_ZONE"
  | "INVALID_LAYOUT"
  | "DUPLICATE_NAME"
  | "ZONE_HAS_TABLES"
  | "TABLE_HAS_RESERVATIONS"
  | "TABLE_CAPACITY_TOO_SMALL"
  | "INVALID_ANALYTICS_RANGE";

export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}
