import type {
  AdminDashboardData,
  AdminReservationsData,
  AdminReservationRow,
} from "@/server/services/admin-reservations";
import { apiClient } from "@/lib/api-client";
import type {
  AdminReservationsQuery,
  UpdateReservationStatusInput,
} from "@/schemas/admin";
import type { ApiResponse } from "@/types/api";

function unwrap<T>(response: ApiResponse<T>): T {
  if (response.success) return response.data;
  throw new Error(response.error.message);
}

export async function fetchAdminDashboard(
  date?: string,
): Promise<AdminDashboardData> {
  const response = await apiClient.get<ApiResponse<AdminDashboardData>>(
    "/admin/dashboard",
    { params: date ? { date } : undefined },
  );
  return unwrap(response.data);
}

export async function fetchAdminReservations(
  filters: AdminReservationsQuery,
): Promise<AdminReservationsData> {
  const response = await apiClient.get<ApiResponse<AdminReservationsData>>(
    "/admin/reservations",
    { params: filters },
  );
  return unwrap(response.data);
}

export async function updateAdminReservationStatus(
  reservationId: string,
  input: UpdateReservationStatusInput,
): Promise<AdminReservationRow> {
  const response = await apiClient.patch<ApiResponse<AdminReservationRow>>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/status`,
    input,
  );
  return unwrap(response.data);
}
