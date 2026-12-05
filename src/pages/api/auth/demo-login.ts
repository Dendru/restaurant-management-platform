import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import {
  getDemoStaffEmail,
  getDemoStaffPassword,
  isDemoLoginAvailable,
} from "@/server/auth/demo";
import { getStaffSession } from "@/server/auth/session";
import { isSameOriginRequest } from "@/server/auth/same-origin";
import {
  checkLoginRateLimit,
  recordFailedLogin,
} from "@/server/auth/login-rate-limit";
import { getClientAddress } from "@/server/rate-limit";
import { authenticateStaff } from "@/server/services/auth";
import { ServiceError } from "@/server/services/errors";

type DemoLoginResponse =
  | ApiSuccess<{ user: { id: string; email: string; role: string; isDemo: boolean } }>
  | ApiError;

function demoUnavailableError(): ServiceError {
  return new ServiceError(
    "DEMO_LOGIN_UNAVAILABLE",
    "Демо-вход сейчас недоступен",
    404,
  );
}

/**
 * One-click entry into the public demo. It reuses the regular credential check
 * and session creation, but the credentials come from server-only environment
 * variables. Every guard is fail-closed: without a valid demo deployment the
 * endpoint behaves as if it does not exist, so it can never authenticate
 * against production data.
 */
export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<DemoLoginResponse>,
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

  if (!isDemoLoginAvailable()) {
    return sendServiceError(response, demoUnavailableError());
  }

  const email = getDemoStaffEmail();
  const password = getDemoStaffPassword();

  if (!password) {
    return sendServiceError(response, demoUnavailableError());
  }

  const address =
    getClientAddress(request) ?? request.socket.remoteAddress ?? "unknown";
  const limit = checkLoginRateLimit(address, email);

  if (!limit.allowed) {
    response.setHeader("Retry-After", String(limit.retryAfterSeconds));
    return sendServiceError(
      response,
      new ServiceError(
        "AUTH_RATE_LIMITED",
        "Слишком много попыток входа. Попробуйте позже.",
        429,
        { retryAfterSeconds: limit.retryAfterSeconds },
      ),
    );
  }

  try {
    const user = await authenticateStaff({ email, password });

    // The configured account must actually be the demo identity. Otherwise the
    // shortcut would silently sign visitors into a regular staff account.
    if (!user.isDemo) {
      recordFailedLogin(address, email);
      return sendServiceError(response, demoUnavailableError());
    }

    const session = await getStaffSession(request, response);
    session.staffUserId = user.id;
    await session.save();

    return sendSuccess(response, { user });
  } catch {
    recordFailedLogin(address, email);
    return sendServiceError(response, demoUnavailableError());
  }
}
