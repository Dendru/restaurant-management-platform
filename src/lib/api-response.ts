import type { NextApiResponse } from "next";
import type { ZodError } from "zod";
import { ServiceError } from "@/server/services/errors";

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export function sendSuccess<T>(
  response: NextApiResponse<ApiSuccess<T> | ApiError>,
  data: T,
  status = 200,
) {
  return response.status(status).json({ success: true, data });
}

export function sendValidationError(
  response: NextApiResponse<ApiSuccess<never> | ApiError>,
  error: ZodError,
) {
  return response.status(400).json({
    success: false,
    error: {
      code: "VALIDATION_ERROR",
      message: "Проверьте корректность переданных данных",
      details: error.issues.map(({ code, message, path }) => ({
        code,
        message,
        path: path.join("."),
      })),
    },
  });
}

export function sendRateLimitError(
  response: NextApiResponse<ApiSuccess<never> | ApiError>,
  retryAfterSeconds: number,
) {
  response.setHeader("Retry-After", String(retryAfterSeconds));

  return sendServiceError(
    response,
    new ServiceError(
      "RATE_LIMITED",
      "Слишком много запросов. Попробуйте позже.",
      429,
      { retryAfterSeconds },
    ),
  );
}

export function sendServiceError(
  response: NextApiResponse<ApiSuccess<never> | ApiError>,
  error: unknown,
) {
  if (error instanceof ServiceError) {
    return response.status(error.status).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    });
  }

  console.error("Unhandled API error", {
    name: error instanceof Error ? error.name : "UnknownError",
  });

  return response.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "Не удалось обработать запрос",
    },
  });
}
