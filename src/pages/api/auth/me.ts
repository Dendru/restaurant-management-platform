import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { getCurrentStaffUser } from "@/server/auth/session";
import { ServiceError } from "@/server/services/errors";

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

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({
      success: false,
      error: { code: "METHOD_NOT_ALLOWED", message: "Метод не поддерживается" },
    });
  }

  try {
    const user = await getCurrentStaffUser(request, response);

    if (!user) {
      throw new ServiceError("AUTH_REQUIRED", "Требуется вход сотрудника", 401);
    }

    return sendSuccess(response, { user });
  } catch (error) {
    return sendServiceError(response, error);
  }
}
