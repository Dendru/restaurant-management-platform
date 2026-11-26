import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { loginSchema } from "@/schemas/auth";
import { getStaffSession } from "@/server/auth/session";
import { isSameOriginRequest } from "@/server/auth/same-origin";
import {
  checkLoginRateLimit,
  recordFailedLogin,
} from "@/server/auth/login-rate-limit";
import { getClientAddress } from "@/server/rate-limit";
import { authenticateStaff } from "@/server/services/auth";
import { ServiceError } from "@/server/services/errors";

function sendRateLimitError(
  response: NextApiResponse<ApiSuccess<never> | ApiError>,
  retryAfterSeconds: number,
) {
  response.setHeader("Retry-After", String(retryAfterSeconds));
  return sendServiceError(
    response,
    new ServiceError(
      "AUTH_RATE_LIMITED",
      "Слишком много попыток входа. Попробуйте позже.",
      429,
      { retryAfterSeconds },
    ),
  );
}

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<
    | ApiSuccess<{
        user: { id: string; email: string; role: string; isDemo: boolean };
      }>
    | ApiError
  >,
) {
  response.setHeader("Cache-Control", "no-store, private");

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({
      success: false,
      error: { code: "METHOD_NOT_ALLOWED", message: "Метод не поддерживается" },
    });
  }

  if (!isSameOriginRequest(request)) {
    return sendServiceError(
      response,
      new ServiceError(
        "CSRF_REJECTED",
        "Источник запроса не прошёл проверку",
        403,
      ),
    );
  }

  // Staff often sit behind a reverse proxy. Reuse the same client-address
  // resolver as the public endpoints so TRUSTED_PROXY_HOPS is honoured and a
  // single proxy address does not put every employee into one bucket.
  const address =
    getClientAddress(request) ?? request.socket.remoteAddress ?? "unknown";
  const parsed = loginSchema.safeParse(request.body);

  if (!parsed.success) {
    const limit = checkLoginRateLimit(address, "<invalid>");
    if (!limit.allowed)
      return sendRateLimitError(response, limit.retryAfterSeconds);
    recordFailedLogin(address, "<invalid>");
    return sendValidationError(response, parsed.error);
  }

  const limit = checkLoginRateLimit(address, parsed.data.email);
  if (!limit.allowed)
    return sendRateLimitError(response, limit.retryAfterSeconds);

  try {
    const user = await authenticateStaff(parsed.data);
    const session = await getStaffSession(request, response);
    session.staffUserId = user.id;
    await session.save();
    return sendSuccess(response, { user });
  } catch (error) {
    if (
      error instanceof ServiceError &&
      error.code === "AUTH_INVALID_CREDENTIALS"
    ) {
      recordFailedLogin(address, parsed.data.email);
    }
    return sendServiceError(response, error);
  }
}
