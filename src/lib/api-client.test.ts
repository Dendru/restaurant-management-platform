import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { normalizeApiError } from "@/lib/api-client";

describe("normalizeApiError", () => {
  it("maps a structured API failure to ApiRequestError", () => {
    const axiosError = new AxiosError("Request failed");
    axiosError.response = {
      status: 409,
      statusText: "Conflict",
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: {
        success: false,
        error: {
          code: "RESERVATION_CONFLICT",
          message: "Стол уже занят на выбранное время",
        },
      },
    };

    const normalized = normalizeApiError(axiosError);

    expect(normalized.name).toBe("ApiRequestError");
    expect(normalized.status).toBe(409);
    expect(normalized.code).toBe("RESERVATION_CONFLICT");
    expect(normalized.message).toBe("Стол уже занят на выбранное время");
  });
});
