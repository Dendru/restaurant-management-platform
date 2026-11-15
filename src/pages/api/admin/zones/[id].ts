import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { updateZoneSchema, zoneIdSchema } from "@/schemas/floor";
import { rolesForPermission } from "@/lib/staff-roles";
import { withAdminApiAuth } from "@/server/auth/guards";
import {
  deleteAdminZone,
  updateAdminZone,
} from "@/server/services/admin-floor";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      | ApiSuccess<Awaited<ReturnType<typeof updateAdminZone>> | { id: string }>
      | ApiError
    >,
  ) => {
    response.setHeader("Cache-Control", "no-store, private");

    if (request.method !== "PATCH" && request.method !== "DELETE") {
      response.setHeader("Allow", "PATCH, DELETE");
      return response.status(405).json({
        success: false,
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "Метод не поддерживается",
        },
      });
    }

    const id = zoneIdSchema.safeParse(request.query.id);
    if (!id.success) return sendValidationError(response, id.error);

    if (request.method === "DELETE") {
      try {
        return sendSuccess(response, await deleteAdminZone(id.data));
      } catch (error) {
        return sendServiceError(response, error);
      }
    }

    const parsed = updateZoneSchema.safeParse(request.body);
    if (!parsed.success) return sendValidationError(response, parsed.error);

    try {
      return sendSuccess(response, await updateAdminZone(id.data, parsed.data));
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
  { roles: rolesForPermission("floorManage") },
);