import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import dashboardHandler from "@/pages/api/admin/dashboard";
import reservationsHandler from "@/pages/api/admin/reservations";
import statusHandler from "@/pages/api/admin/reservations/[id]/status";
import { ReservationStatus } from "@/generated/prisma/client";
import { ServiceError } from "@/server/services/errors";

const mocks = vi.hoisted(() => ({
  getCurrentStaffUser: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
  getAdminDashboard: vi.fn(),
  listAdminReservations: vi.fn(),
  updateAdminReservationStatus: vi.fn(),
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentStaffUser: mocks.getCurrentStaffUser,
}));
vi.mock("@/server/auth/same-origin", () => ({
  isSameOriginRequest: mocks.isSameOriginRequest,
}));
vi.mock("@/server/services/admin-reservations", () => ({
  getAdminDashboard: mocks.getAdminDashboard,
  listAdminReservations: mocks.listAdminReservations,
  updateAdminReservationStatus: mocks.updateAdminReservationStatus,
}));

function createResponse() {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

const staff = { id: "staff-1", email: "manager@tablehouse.test" };
const reservationId = "00000000-0000-4000-8000-000000000001";
const reservation = {
  id: reservationId,
  startsAt: "2026-11-03T15:00:00.000Z",
  endsAt: "2026-11-03T17:00:00.000Z",
  guestCount: 2,
  status: ReservationStatus.CONFIRMED,
  comment: null,
  customer: { name: "Анна Смирнова", phone: "+7 916 123-45-67" },
  table: { name: "Стол 01" },
};

function authenticatedRequest(input: Record<string, unknown>) {
  return {
    ...input,
    headers: {
      host: "tablehouse.test",
      origin: "https://tablehouse.test",
      ...(input.headers as Record<string, string> | undefined),
    },
    socket: {},
  } as unknown as NextApiRequest;
}

describe("admin reservation API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCurrentStaffUser.mockResolvedValue(staff);
    mocks.isSameOriginRequest.mockReturnValue(true);
  });

  it("rejects unauthenticated dashboard and list requests", async () => {
    mocks.getCurrentStaffUser.mockResolvedValue(null);

    const dashboardResponse = createResponse();
    await dashboardHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      dashboardResponse,
    );
    expect(dashboardResponse.status).toHaveBeenCalledWith(401);

    const listResponse = createResponse();
    await reservationsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      listResponse,
    );
    expect(listResponse.status).toHaveBeenCalledWith(401);
    expect(mocks.getAdminDashboard).not.toHaveBeenCalled();
    expect(mocks.listAdminReservations).not.toHaveBeenCalled();
  });

  it("validates and forwards reservation filters", async () => {
    mocks.listAdminReservations.mockResolvedValue({
      timezone: "Europe/Moscow",
      reservations: [reservation],
    });
    const response = createResponse();

    await reservationsHandler(
      authenticatedRequest({
        method: "GET",
        query: { status: "CONFIRMED", date: "2026-11-03", search: "Анна" },
      }),
      response,
    );

    expect(mocks.listAdminReservations).toHaveBeenCalledWith({
      status: "CONFIRMED",
      date: "2026-11-03",
      search: "Анна",
    });
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { timezone: "Europe/Moscow", reservations: [reservation] },
    });
  });

  it("returns a validation error for invalid filters and status bodies", async () => {
    const filterResponse = createResponse();
    await reservationsHandler(
      authenticatedRequest({ method: "GET", query: { status: "BOGUS" } }),
      filterResponse,
    );
    expect(filterResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.listAdminReservations).not.toHaveBeenCalled();

    const statusResponse = createResponse();
    await statusHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: "not-a-uuid" },
        body: { status: "CONFIRMED" },
      }),
      statusResponse,
    );
    expect(statusResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.updateAdminReservationStatus).not.toHaveBeenCalled();
  });

  it("updates status through the service and rejects cross-origin mutations", async () => {
    mocks.updateAdminReservationStatus.mockResolvedValue(reservation);
    const response = createResponse();

    await statusHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: reservationId },
        body: { status: "CONFIRMED" },
      }),
      response,
    );
    expect(mocks.updateAdminReservationStatus).toHaveBeenCalledWith(
      reservationId,
      "CONFIRMED",
    );
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: reservation,
    });

    mocks.isSameOriginRequest.mockReturnValue(false);
    const csrfResponse = createResponse();
    await statusHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: reservationId },
        body: { status: "CANCELLED" },
      }),
      csrfResponse,
    );
    expect(csrfResponse.status).toHaveBeenCalledWith(403);
    expect(mocks.updateAdminReservationStatus).toHaveBeenCalledOnce();
  });

  it("maps invalid status transitions to HTTP 409", async () => {
    mocks.updateAdminReservationStatus.mockRejectedValue(
      new ServiceError(
        "INVALID_STATUS_TRANSITION",
        "Этот переход статуса недопустим",
        409,
      ),
    );
    const response = createResponse();

    await statusHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: reservationId },
        body: { status: "CONFIRMED" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "INVALID_STATUS_TRANSITION" }),
      }),
    );
  });
});
