import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { adminReservationsQuerySchema } from "@/schemas/admin";
import { withAdminApiAuth } from "@/server/auth/guards";
import { listAdminReservations } from "@/server/services/admin-reservations";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      ApiSuccess<Awaited<ReturnType<typeof listAdminReservations>>> | ApiError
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

    const parsed = adminReservationsQuerySchema.safeParse(request.query);
    if (!parsed.success) return sendValidationError(response, parsed.error);

    try {
      return sendSuccess(response, await listAdminReservations(parsed.data));
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
);
