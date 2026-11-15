import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { rolesForPermission } from "@/lib/staff-roles";
import { adminAnalyticsQuerySchema } from "@/schemas/admin";
import { withAdminApiAuth } from "@/server/auth/guards";
import { getAdminAnalytics } from "@/server/services/admin-analytics";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      ApiSuccess<Awaited<ReturnType<typeof getAdminAnalytics>>> | ApiError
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

    const parsed = adminAnalyticsQuerySchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(response, parsed.error);

    try {
      return sendSuccess(response, await getAdminAnalytics(parsed.data));
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
  // Analytics exposes aggregated operational data for the whole restaurant,
  // so HOST is excluded.
  { roles: rolesForPermission("analytics") },
);
