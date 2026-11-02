import axios, { AxiosError, type AxiosInstance } from "axios";
import { ApiRequestError, type ApiFailure } from "@/types/api";

function isApiFailure(value: unknown): value is ApiFailure {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  if (!("success" in value) || value.success !== false) {
    return false;
  }

  if (!("error" in value) || typeof value.error !== "object" || value.error === null) {
    return false;
  }

  const error = value.error as Record<string, unknown>;

  return typeof error.code === "string" && typeof error.message === "string";
}

export function normalizeApiError(error: unknown): ApiRequestError {
  if (error instanceof ApiRequestError) {
    return error;
  }

  if (!axios.isAxiosError(error)) {
    return new ApiRequestError(
      0,
      "UNKNOWN_ERROR",
      error instanceof Error ? error.message : "Не удалось выполнить запрос",
    );
  }

  const axiosError = error as AxiosError;
  const payload = axiosError.response?.data;
  const status = axiosError.response?.status ?? 0;

  if (isApiFailure(payload)) {
    return new ApiRequestError(
      status,
      payload.error.code,
      payload.error.message,
      payload.error.details,
    );
  }

  return new ApiRequestError(
    status,
    "UNKNOWN_ERROR",
    axiosError.message || "Не удалось выполнить запрос",
  );
}

export const apiClient: AxiosInstance = axios.create({
  baseURL: "/api",
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: true,
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => Promise.reject(normalizeApiError(error)),
);
