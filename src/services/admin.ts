import type {
  AdminDashboardData,
  AdminReservationDetail,
  AdminReservationsData,
  AdminReservationRow,
} from "@/server/services/admin-reservations";
import type {
  AdminFloorData,
  AdminTableRow,
  AdminZoneSummary,
} from "@/server/services/admin-floor";
import type { AdminAnalyticsData } from "@/server/services/admin-analytics";
import type { AdminRestaurantSettings } from "@/server/services/restaurant-settings";
import { apiClient } from "@/lib/api-client";
import type {
  AdminAnalyticsQuery,
  AdminReservationsQuery,
  AssignReservationTableInput,
  UpdateReservationStatusInput,
} from "@/schemas/admin";
import type {
  CreateTableInput,
  CreateZoneInput,
  SaveFloorLayoutInput,
  UpdateTableInput,
  UpdateZoneInput,
} from "@/schemas/floor";
import type { UpdateRestaurantSettingsInput } from "@/schemas/restaurant-settings";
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

export async function fetchAdminAnalytics(
  query: AdminAnalyticsQuery,
): Promise<AdminAnalyticsData> {
  const response = await apiClient.get<ApiResponse<AdminAnalyticsData>>(
    "/admin/analytics",
    { params: query },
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

export async function fetchAdminReservation(
  reservationId: string,
): Promise<AdminReservationDetail> {
  const response = await apiClient.get<ApiResponse<AdminReservationDetail>>(
    `/admin/reservations/${encodeURIComponent(reservationId)}`,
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

export async function reassignAdminReservationTable(
  reservationId: string,
  input: AssignReservationTableInput,
): Promise<AdminReservationRow> {
  const response = await apiClient.patch<ApiResponse<AdminReservationRow>>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/table`,
    input,
  );
  return unwrap(response.data);
}

export async function fetchAdminSettings(): Promise<AdminRestaurantSettings> {
  const response =
    await apiClient.get<ApiResponse<AdminRestaurantSettings>>("/admin/settings");
  return unwrap(response.data);
}

export async function updateAdminSettings(
  input: UpdateRestaurantSettingsInput,
): Promise<AdminRestaurantSettings> {
  const response = await apiClient.patch<ApiResponse<AdminRestaurantSettings>>(
    "/admin/settings",
    input,
  );
  return unwrap(response.data);
}

export async function fetchAdminFloor(): Promise<AdminFloorData> {
  const response =
    await apiClient.get<ApiResponse<AdminFloorData>>("/admin/floor");
  return unwrap(response.data);
}

export async function saveAdminFloorLayout(
  input: SaveFloorLayoutInput,
): Promise<AdminFloorData> {
  const response = await apiClient.patch<ApiResponse<AdminFloorData>>(
    "/admin/floor/layout",
    input,
  );
  return unwrap(response.data);
}

export async function createAdminZone(
  input: CreateZoneInput,
): Promise<AdminZoneSummary> {
  const response = await apiClient.post<ApiResponse<AdminZoneSummary>>(
    "/admin/zones",
    input,
  );
  return unwrap(response.data);
}

export async function updateAdminZone(
  zoneId: string,
  input: UpdateZoneInput,
): Promise<AdminZoneSummary> {
  const response = await apiClient.patch<ApiResponse<AdminZoneSummary>>(
    `/admin/zones/${encodeURIComponent(zoneId)}`,
    input,
  );
  return unwrap(response.data);
}

export async function deleteAdminZone(zoneId: string): Promise<{ id: string }> {
  const response = await apiClient.delete<ApiResponse<{ id: string }>>(
    `/admin/zones/${encodeURIComponent(zoneId)}`,
  );
  return unwrap(response.data);
}

export async function createAdminTable(
  input: CreateTableInput,
): Promise<AdminTableRow> {
  const response = await apiClient.post<ApiResponse<AdminTableRow>>(
    "/admin/tables",
    input,
  );
  return unwrap(response.data);
}

export async function updateAdminTable(
  tableId: string,
  input: UpdateTableInput,
): Promise<AdminTableRow> {
  const response = await apiClient.patch<ApiResponse<AdminTableRow>>(
    `/admin/tables/${encodeURIComponent(tableId)}`,
    input,
  );
  return unwrap(response.data);
}

export async function deleteAdminTable(
  tableId: string,
): Promise<{ id: string }> {
  const response = await apiClient.delete<ApiResponse<{ id: string }>>(
    `/admin/tables/${encodeURIComponent(tableId)}`,
  );
  return unwrap(response.data);
}