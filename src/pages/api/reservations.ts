import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendRateLimitError,
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { createReservationSchema } from "@/schemas/reservation";
import { checkPublicRateLimit } from "@/server/rate-limit";
import { createReservation } from "@/server/services/reservations";

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<
    ApiSuccess<Awaited<ReturnType<typeof createReservation>>> | ApiError
  >,
) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({
      success: false,
      error: { code: "METHOD_NOT_ALLOWED", message: "Метод не поддерживается" },
    });
  }

  const limit = checkPublicRateLimit("reservations", request);

  if (!limit.allowed) {
    return sendRateLimitError(response, limit.retryAfterSeconds);
  }

  const parsed = createReservationSchema.safeParse(request.body);

  if (!parsed.success) {
    return sendValidationError(response, parsed.error);
  }

  try {
    const data = await createReservation(parsed.data);
    return sendSuccess(response, data, 201);
  } catch (error) {
    return sendServiceError(response, error);
  }
}
