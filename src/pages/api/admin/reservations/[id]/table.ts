import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import {
  assignReservationTableSchema,
  reservationIdSchema,
} from "@/schemas/admin";
import { withAdminApiAuth } from "@/server/auth/guards";
import { reassignAdminReservationTable } from "@/server/services/admin-reservations";

export default withAdminApiAuth(
  async (
    request: NextApiRequest,
    response: NextApiResponse<
      | ApiSuccess<Awaited<ReturnType<typeof reassignAdminReservationTable>>>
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

    const body = assignReservationTableSchema.safeParse(request.body);
    if (!body.success) return sendValidationError(response, body.error);

    try {
      return sendSuccess(
        response,
        await reassignAdminReservationTable(id.data, body.data.tableId),
      );
    } catch (error) {
      return sendServiceError(response, error);
    }
  },
);