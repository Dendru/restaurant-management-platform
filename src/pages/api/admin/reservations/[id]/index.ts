import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { reservationIdSchema } from "@/schemas/admin";
import { withAdminApiAuth } from "@/server/auth/guards";
import { getAdminReservationDetail } from "@/server/services/admin-reservations";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      | ApiSuccess<Awaited<ReturnType<typeof getAdminReservationDetail>>>
      | ApiError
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

    const id = reservationIdSchema.safeParse(request.query.id);
    if (!id.success) return sendValidationError(response, id.error);

    try {
      return sendSuccess(response, await getAdminReservationDetail(id.data));
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
);