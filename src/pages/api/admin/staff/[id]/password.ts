import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { rolesForPermission } from "@/lib/staff-roles";
import { staffIdSchema, updateStaffPasswordSchema } from "@/schemas/staff";
import { withAdminApiAuth } from "@/server/auth/guards";
import { updateAdminStaffPassword } from "@/server/services/staff";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<ApiSuccess<{ id: string }> | ApiError>,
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

    const id = staffIdSchema.safeParse(request.query.id);
    if (!id.success) return sendValidationError(response, id.error);

    const parsed = updateStaffPasswordSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(response, parsed.error);

    try {
      return sendSuccess(
        response,
        await updateAdminStaffPassword(id.data, parsed.data.password),
      );
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
  { roles: rolesForPermission("staff"), demo: "deny" },
);
