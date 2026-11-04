import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import {
  reservationIdSchema,
  updateReservationStatusSchema,
} from "@/schemas/admin";
import { withAdminApiAuth } from "@/server/auth/guards";
import { updateAdminReservationStatus } from "@/server/services/admin-reservations";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      | ApiSuccess<Awaited<ReturnType<typeof updateAdminReservationStatus>>>
      | ApiError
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

    const id = reservationIdSchema.safeParse(request.query.id);
    if (!id.success) return sendValidationError(response, id.error);

    const body = updateReservationStatusSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(response, body.error);

    try {
      const data = await updateAdminReservationStatus(
        id.data,
        body.data.status,
      );
      return sendSuccess(response, data);
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
);
