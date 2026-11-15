import type { ApiResponse } from "@/types/api";
import { apiClient } from "@/lib/api-client";
import type {
  CreateStaffInput,
  UpdateStaffInput,
} from "@/schemas/staff";
import type { AdminStaffRow } from "@/server/services/staff";

function unwrap<T>(response: ApiResponse<T>): T {
  if (response.success) return response.data;
  throw new Error(response.error.message);
}

export async function fetchAdminStaff(): Promise<AdminStaffRow[]> {
  const response =
    await apiClient.get<ApiResponse<AdminStaffRow[]>>("/admin/staff");
  return unwrap(response.data);
}

export async function createAdminStaff(
  input: CreateStaffInput,
): Promise<AdminStaffRow> {
  const response = await apiClient.post<ApiResponse<AdminStaffRow>>(
    "/admin/staff",
    input,
  );
  return unwrap(response.data);
}

export async function updateAdminStaff(
  staffId: string,
  input: UpdateStaffInput,
): Promise<AdminStaffRow> {
  const response = await apiClient.patch<ApiResponse<AdminStaffRow>>(
    `/admin/staff/${encodeURIComponent(staffId)}`,
    input,
  );
  return unwrap(response.data);
}

export async function updateAdminStaffPassword(
  staffId: string,
  password: string,
): Promise<{ id: string }> {
  const response = await apiClient.patch<ApiResponse<{ id: string }>>(
    `/admin/staff/${encodeURIComponent(staffId)}/password`,
    { password },
  );
  return unwrap(response.data);
}
