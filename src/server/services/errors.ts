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
  | "CSRF_REJECTED"
  | "RESERVATION_NOT_FOUND"
  | "INVALID_STATUS_TRANSITION";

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
