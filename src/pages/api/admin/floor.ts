import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { rolesForPermission } from "@/lib/staff-roles";
import { withAdminApiAuth } from "@/server/auth/guards";
import { getAdminFloor } from "@/server/services/admin-floor";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      ApiSuccess<Awaited<ReturnType<typeof getAdminFloor>>> | ApiError
    >,
  ) => {
    response.setHeader("Cache-Control", "no-store, private");

    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      return response.status(405).json({
        success: false,
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "Метод не поддерживается",
        },
      });
    }

    try {
      return sendSuccess(response, await getAdminFloor());
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
  { roles: rolesForPermission("floor") },
);