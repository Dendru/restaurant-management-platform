import { ApiRequestError, type ApiResponse } from "@/types/api";
import { apiClient } from "@/lib/api-client";
import type {
  AvailabilityQuery,
  CreateReservationRequest,
} from "@/schemas/reservation";

export interface AvailabilityResult {
  date: string;
  guestCount: number;
  slots: Array<{ time: string }>;
}

export interface ReservationReceipt {
  id: string;
  confirmationCode: string;
  startsAt: string;
  endsAt: string;
  guestCount: number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
}

function unwrapResponse<T>(response: ApiResponse<T>): T {
  if (response.success) {
    return response.data;
  }

  throw new ApiRequestError(
    0,
    response.error.code,
    response.error.message,
    response.error.details,
  );
}

export async function fetchAvailability(
  query: AvailabilityQuery,
  signal?: AbortSignal,
): Promise<AvailabilityResult> {
  const response = await apiClient.get<ApiResponse<AvailabilityResult>>(
    "/availability",
    {
      params: query,
      signal,
    },
  );

  return unwrapResponse(response.data);
}

export async function submitReservation(
  request: CreateReservationRequest,
): Promise<ReservationReceipt> {
  const response = await apiClient.post<ApiResponse<ReservationReceipt>>(
    "/reservations",
    request,
  );

  return unwrapResponse(response.data);
}
