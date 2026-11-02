export type ServiceErrorCode =
  | "RESTAURANT_UNAVAILABLE"
  | "INVALID_RESTAURANT_CONFIGURATION"
  | "DATE_IN_PAST"
  | "TIME_IN_PAST"
  | "INVALID_LOCAL_TIME"
  | "OUTSIDE_OPENING_HOURS"
  | "NO_TABLE_AVAILABLE"
  | "BOOKING_CONFLICT";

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