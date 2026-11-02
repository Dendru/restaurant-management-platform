import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import availabilityHandler from "@/pages/api/availability";
import reservationsHandler from "@/pages/api/reservations";
import { ServiceError } from "@/server/services/errors";

const serviceMocks = vi.hoisted(() => ({
  getAvailability: vi.fn(),
  createReservation: vi.fn(),
}));

vi.mock("@/server/services/availability", () => ({
  getAvailability: serviceMocks.getAvailability,
}));

vi.mock("@/server/services/reservations", () => ({
  createReservation: serviceMocks.createReservation,
}));

function createResponse() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
    setHeader: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

describe("public reservation API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates GET availability parameters and returns the standard envelope", async () => {
    const response = createResponse();
    serviceMocks.getAvailability.mockResolvedValue({
      date: "2026-11-02",
      guestCount: 2,
      slots: [{ time: "18:00" }],
    });

    await availabilityHandler(
      { method: "GET", query: { date: "2026-11-02", guests: "2" } } as unknown as NextApiRequest,
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { date: "2026-11-02", guestCount: 2, slots: [{ time: "18:00" }] },
    });
  });

  it("returns a validation error without calling the availability service", async () => {
    const response = createResponse();

    await availabilityHandler(
      { method: "GET", query: { date: "not-a-date", guests: "0" } } as unknown as NextApiRequest,
      response,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: "VALIDATION_ERROR" }),
      }),
    );
    expect(serviceMocks.getAvailability).not.toHaveBeenCalled();
  });

  it("creates a booking with 201 and maps domain errors", async () => {
    const response = createResponse();
    serviceMocks.createReservation.mockResolvedValue({
      id: "reservation-1",
      confirmationCode: "TH-0123456789ABCDEF",
      startsAt: "2026-11-02T18:00:00.000Z",
      endsAt: "2026-11-02T20:00:00.000Z",
      guestCount: 2,
      status: "PENDING",
    });

    await reservationsHandler(
      {
        method: "POST",
        body: {
          date: "2026-11-02",
          time: "21:00",
          guestCount: 2,
          customer: { name: "Анна Смирнова", phone: "+7 916 123-45-67" },
        },
      } as unknown as NextApiRequest,
      response,
    );

    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    );

    const conflictResponse = createResponse();
    serviceMocks.createReservation.mockRejectedValue(
      new ServiceError("BOOKING_CONFLICT", "Стол занят", 409),
    );

    await reservationsHandler(
      {
        method: "POST",
        body: {
          date: "2026-11-02",
          time: "21:00",
          guestCount: 2,
          customer: { name: "Анна Смирнова", phone: "+7 916 123-45-67" },
        },
      } as unknown as NextApiRequest,
      conflictResponse,
    );

    expect(conflictResponse.status).toHaveBeenCalledWith(409);
    expect(conflictResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({ code: "BOOKING_CONFLICT" }),
      }),
    );
  });

  it("rejects unsupported methods", async () => {
    const response = createResponse();

    await reservationsHandler(
      { method: "GET", body: {} } as unknown as NextApiRequest,
      response,
    );

    expect(response.setHeader).toHaveBeenCalledWith("Allow", "POST");
    expect(response.status).toHaveBeenCalledWith(405);
  });
});