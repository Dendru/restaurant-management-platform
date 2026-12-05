import type { StaffRole } from "@/lib/staff-roles";
import { apiClient } from "@/lib/api-client";
import type { ApiResponse } from "@/types/api";

export interface AuthenticatedStaff {
  id: string;
  email: string;
  role: StaffRole;
  isDemo: boolean;
}

export async function loginStaff(credentials: {
  email: string;
  password: string;
}) {
  const response = await apiClient.post<
    ApiResponse<{ user: AuthenticatedStaff }>
  >("/auth/login", credentials);

  if (!response.data.success) {
    throw new Error(response.data.error.message);
  }

  return response.data.data.user;
}

/**
 * Signs in with the server-configured demo account. The browser never sees the
 * demo password; the endpoint re-checks demo mode and the database guard before
 * creating a normal staff session.
 */
export async function loginAsDemo(): Promise<AuthenticatedStaff> {
  const response =
    await apiClient.post<ApiResponse<{ user: AuthenticatedStaff }>>(
      "/auth/demo-login",
    );

  if (!response.data.success) {
    throw new Error(response.data.error.message);
  }

  return response.data.data.user;
}

export async function logoutStaff(): Promise<void> {
  const response =
    await apiClient.post<ApiResponse<{ loggedOut: true }>>("/auth/logout");

  if (!response.data.success) {
    throw new Error(response.data.error.message);
  }
}

export async function getCurrentStaff(): Promise<AuthenticatedStaff> {
  const response =
    await apiClient.get<ApiResponse<{ user: AuthenticatedStaff }>>("/auth/me");

  if (!response.data.success) {
    throw new Error(response.data.error.message);
  }

  return response.data.data.user;
}
