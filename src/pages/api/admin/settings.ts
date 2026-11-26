import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { rolesForPermission } from "@/lib/staff-roles";
import { updateRestaurantSettingsSchema } from "@/schemas/restaurant-settings";
import { withAdminApiAuth } from "@/server/auth/guards";
import {
  getRestaurantSettings,
  updateRestaurantSettings,
} from "@/server/services/restaurant-settings";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      | ApiSuccess<Awaited<ReturnType<typeof getRestaurantSettings>>>
      | ApiError
    >,
  ) => {
    response.setHeader("Cache-Control", "no-store, private");

    if (request.method === "GET") {
      try {
        return sendSuccess(response, await getRestaurantSettings());
      } catch (error) {
        return sendServiceError(response, error);
      }
    }

    if (request.method === "PATCH") {
      const parsed = updateRestaurantSettingsSchema.safeParse(request.body);
      if (!parsed.success) return sendValidationError(response, parsed.error);

      try {
        return sendSuccess(
          response,
          await updateRestaurantSettings(parsed.data),
        );
      } catch (error) {
        return sendServiceError(response, error);
      }
    }

    response.setHeader("Allow", "GET, PATCH");
    return response.status(405).json({
      success: false,
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Метод не поддерживается",
      },
    });
  },
  { roles: rolesForPermission("settings"), demo: "deny" },
);