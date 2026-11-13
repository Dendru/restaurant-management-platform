import type { NextApiRequest, NextApiResponse } from "next";
import {
  sendRateLimitError,
  sendServiceError,
  sendSuccess,
  sendValidationError,
  type ApiError,
  type ApiSuccess,
} from "@/lib/api-response";
import { availabilityQuerySchema } from "@/schemas/reservation";
import { checkPublicRateLimit } from "@/server/rate-limit";
import { getAvailability } from "@/server/services/availability";

export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<
    ApiSuccess<Awaited<ReturnType<typeof getAvailability>>> | ApiError
  >,
) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({
      success: false,
      error: { code: "METHOD_NOT_ALLOWED", message: "Метод не поддерживается" },
    });
  }

  const limit = checkPublicRateLimit("availability", request);

  if (!limit.allowed) {
    return sendRateLimitError(response, limit.retryAfterSeconds);
  }

  const parsed = availabilityQuerySchema.safeParse(request.query);

  if (!parsed.success) {
    return sendValidationError(response, parsed.error);
  }

  try {
    const data = await getAvailability(parsed.data);
    return sendSuccess(response, data);
  } catch (error) {
    return sendServiceError(response, error);
  }
}
