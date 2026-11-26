import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { rolesForPermission } from "@/lib/staff-roles";
import { createStaffSchema } from "@/schemas/staff";
import { withAdminApiAuth } from "@/server/auth/guards";
import {
  createAdminStaff,
  listAdminStaff,
  type AdminStaffRow,
} from "@/server/services/staff";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      ApiSuccess<AdminStaffRow[] | AdminStaffRow> | ApiError
    >,
  ) => {
    response.setHeader("Cache-Control", "no-store, private");

    if (request.method === "GET") {
      try {
        return sendSuccess(response, await listAdminStaff());
      } catch (error) {
        return sendServiceError(response, error);
      }
    }

    if (request.method === "POST") {
      const parsed = createStaffSchema.safeParse(request.body);
      if (!parsed.success) return sendValidationError(response, parsed.error);

      try {
        return sendSuccess(response, await createAdminStaff(parsed.data), 201);
      } catch (error) {
        return sendServiceError(response, error);
      }
    }

    response.setHeader("Allow", "GET, POST");
    return response.status(405).json({
      success: false,
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Метод не поддерживается",
      },
    });
  },
  { roles: rolesForPermission("staff"), demo: "deny" },
);
