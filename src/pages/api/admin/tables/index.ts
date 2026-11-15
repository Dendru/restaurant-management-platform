import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { createTableSchema } from "@/schemas/floor";
import { rolesForPermission } from "@/lib/staff-roles";
import { withAdminApiAuth } from "@/server/auth/guards";
import { createAdminTable } from "@/server/services/admin-floor";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      ApiSuccess<Awaited<ReturnType<typeof createAdminTable>>> | ApiError
    >,
  ) => {
    response.setHeader("Cache-Control", "no-store, private");

    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      return response.status(405).json({
        success: false,
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "Метод не поддерживается",
        },
      });
    }

    const parsed = createTableSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(response, parsed.error);

    try {
      return sendSuccess(response, await createAdminTable(parsed.data));
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
  { roles: rolesForPermission("floorManage") },
);