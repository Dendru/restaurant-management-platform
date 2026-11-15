import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { rolesForPermission } from "@/lib/staff-roles";
import { saveFloorLayoutSchema } from "@/schemas/floor";
import { withAdminApiAuth } from "@/server/auth/guards";
import { saveAdminFloorLayout } from "@/server/services/admin-floor";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      ApiSuccess<Awaited<ReturnType<typeof saveAdminFloorLayout>>> | ApiError
    >,
  ) => {
    response.setHeader("Cache-Control", "no-store, private");

    if (request.method !== "PATCH") {
      response.setHeader("Allow", "PATCH");
      return response.status(405).json({
        success: false,
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "Метод не поддерживается",
        },
      });
    }

    const parsed = saveFloorLayoutSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(response, parsed.error);

    try {
      return sendSuccess(
        response,
        await saveAdminFloorLayout(parsed.data),
      );
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
  { roles: rolesForPermission("floorManage") },
);
