import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { getStaffSession } from "@/server/auth/session";
import { isSameOriginRequest } from "@/server/auth/same-origin";
import { ServiceError } from "@/server/services/errors";

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<ApiSuccess<{ loggedOut: true }> | ApiError>,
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

  const session = await getStaffSession(request, response);
  session.destroy();
  return sendSuccess(response, { loggedOut: true });
}
