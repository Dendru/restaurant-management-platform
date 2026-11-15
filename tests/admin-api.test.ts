import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import dashboardHandler from "@/pages/api/admin/dashboard";
import analyticsHandler from "@/pages/api/admin/analytics";
import reservationsHandler from "@/pages/api/admin/reservations";
import reservationDetailHandler from "@/pages/api/admin/reservations/[id]/index";
import reservationTableHandler from "@/pages/api/admin/reservations/[id]/table";
import statusHandler from "@/pages/api/admin/reservations/[id]/status";
import settingsHandler from "@/pages/api/admin/settings";
import floorHandler from "@/pages/api/admin/floor";
import floorLayoutHandler from "@/pages/api/admin/floor/layout";
import zonesHandler from "@/pages/api/admin/zones/index";
import zoneHandler from "@/pages/api/admin/zones/[id]";
import tablesHandler from "@/pages/api/admin/tables/index";
import tableHandler from "@/pages/api/admin/tables/[id]";
import { ReservationStatus } from "@/generated/prisma/client";
import { ServiceError } from "@/server/services/errors";

const mocks = vi.hoisted(() => ({
  getCurrentStaffUser: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
  getAdminDashboard: vi.fn(),
  getAdminAnalytics: vi.fn(),
  listAdminReservations: vi.fn(),
  updateAdminReservationStatus: vi.fn(),
  getAdminReservationDetail: vi.fn(),
  reassignAdminReservationTable: vi.fn(),
  getRestaurantSettings: vi.fn(),
  updateRestaurantSettings: vi.fn(),
  getAdminFloor: vi.fn(),
  saveAdminFloorLayout: vi.fn(),
  createAdminZone: vi.fn(),
  updateAdminZone: vi.fn(),
  deleteAdminZone: vi.fn(),
  createAdminTable: vi.fn(),
  updateAdminTable: vi.fn(),
  deleteAdminTable: vi.fn(),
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
  getAdminReservationDetail: mocks.getAdminReservationDetail,
  reassignAdminReservationTable: mocks.reassignAdminReservationTable,
}));
vi.mock("@/server/services/restaurant-settings", () => ({
  getRestaurantSettings: mocks.getRestaurantSettings,
  updateRestaurantSettings: mocks.updateRestaurantSettings,
}));
vi.mock("@/server/services/admin-analytics", () => ({
  getAdminAnalytics: mocks.getAdminAnalytics,
}));
vi.mock("@/server/services/admin-floor", () => ({
  getAdminFloor: mocks.getAdminFloor,
  saveAdminFloorLayout: mocks.saveAdminFloorLayout,
  createAdminZone: mocks.createAdminZone,
  updateAdminZone: mocks.updateAdminZone,
  deleteAdminZone: mocks.deleteAdminZone,
  createAdminTable: mocks.createAdminTable,
  updateAdminTable: mocks.updateAdminTable,
  deleteAdminTable: mocks.deleteAdminTable,
}));

function createResponse() {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

const staff = {
  id: "staff-1",
  email: "manager@tablehouse.test",
  role: "OWNER" as const,
};
const reservationId = "00000000-0000-4000-8000-000000000001";
const zoneId = "00000000-0000-4000-8000-000000000030";
const tableId = "00000000-0000-4000-8000-000000000031";
const customerId = "00000000-0000-4000-8000-000000000032";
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

  it("forwards preset and custom analytics periods to the service", async () => {
    const analytics = {
      timezone: "Europe/Moscow",
      from: "2026-11-01",
      to: "2026-11-03",
      days: 3,
      asOf: "2026-11-10T12:00:00.000Z",
      totals: {
        bookings: 0,
        created: 0,
        guests: 0,
        averageGuests: 0,
        cancelRate: 0,
        noShowRate: 0,
        expectedBookings: 0,
      },
      statusCounts: {
        PENDING: 0,
        CONFIRMED: 0,
        CANCELLED: 0,
        COMPLETED: 0,
        NO_SHOW: 0,
      },
      daily: [],
      weekdays: [],
      hours: [],
    };
    mocks.getAdminAnalytics.mockResolvedValue(analytics);

    const presetResponse = createResponse();
    await analyticsHandler(
      authenticatedRequest({ method: "GET", query: { range: "30d" } }),
      presetResponse,
    );
    expect(mocks.getAdminAnalytics).toHaveBeenCalledWith({ range: "30d" });
    expect(presetResponse.json).toHaveBeenCalledWith({
      success: true,
      data: analytics,
    });

    const customResponse = createResponse();
    await analyticsHandler(
      authenticatedRequest({
        method: "GET",
        query: { from: "2026-11-01", to: "2026-11-03" },
      }),
      customResponse,
    );
    expect(mocks.getAdminAnalytics).toHaveBeenLastCalledWith({
      from: "2026-11-01",
      to: "2026-11-03",
    });
  });

  it("rejects malformed analytics periods before the service runs", async () => {
    const invalidQueries: Array<Record<string, string>> = [
      { range: "1y" },
      { from: "2026-11-01" },
      { to: "2026-11-01" },
      { from: "2026-11-05", to: "2026-11-01" },
      { range: "7d", from: "2026-11-01", to: "2026-11-02" },
      { from: "2026-02-30", to: "2026-03-01" },
    ];

    for (const query of invalidQueries) {
      const response = createResponse();
      await analyticsHandler(
        authenticatedRequest({ method: "GET", query }),
        response,
      );
      expect(response.status).toHaveBeenLastCalledWith(400);
    }

    expect(mocks.getAdminAnalytics).not.toHaveBeenCalled();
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

  it("reads and updates restaurant settings with server validation", async () => {
    const settings = {
      id: "restaurant-1",
      name: "Tablehouse",
      openTime: "10:00",
      closeTime: "23:00",
      timezone: "Europe/Moscow",
      slotIntervalMinutes: 30,
      defaultDurationMinutes: 120,
      isActive: true,
    };
    mocks.getRestaurantSettings.mockResolvedValue(settings);
    mocks.updateRestaurantSettings.mockResolvedValue({
      ...settings,
      openTime: "09:00",
    });

    const getResponse = createResponse();
    await settingsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      getResponse,
    );
    expect(getResponse.json).toHaveBeenCalledWith({
      success: true,
      data: settings,
    });

    const patchResponse = createResponse();
    await settingsHandler(
      authenticatedRequest({
        method: "PATCH",
        query: {},
        body: {
          openTime: "09:00",
          closeTime: "23:00",
          timezone: "Europe/Moscow",
          slotIntervalMinutes: 30,
          defaultDurationMinutes: 120,
          isActive: true,
        },
      }),
      patchResponse,
    );
    expect(mocks.updateRestaurantSettings).toHaveBeenCalledWith({
      openTime: "09:00",
      closeTime: "23:00",
      timezone: "Europe/Moscow",
      slotIntervalMinutes: 30,
      defaultDurationMinutes: 120,
      isActive: true,
    });
    expect(patchResponse.json).toHaveBeenCalledWith({
      success: true,
      data: { ...settings, openTime: "09:00" },
    });

    const invalidResponse = createResponse();
    await settingsHandler(
      authenticatedRequest({
        method: "PATCH",
        query: {},
        body: { ...settings, slotIntervalMinutes: 1 },
      }),
      invalidResponse,
    );
    expect(invalidResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.updateRestaurantSettings).toHaveBeenCalledOnce();
  });

  it("manages zones and tables through the floor API", async () => {
    const zone = { id: zoneId, name: "Основной зал", isActive: true };
    const table = {
      id: tableId,
      name: "Стол 01",
      capacity: 4,
      isActive: true,
      zone: { id: zoneId, name: "Основной зал", isActive: true },
    };
    mocks.getAdminFloor.mockResolvedValue({ zones: [zone], tables: [table] });
    mocks.createAdminZone.mockResolvedValue(zone);
    mocks.updateAdminZone.mockResolvedValue(zone);
    mocks.deleteAdminZone.mockResolvedValue({ id: zoneId });
    mocks.createAdminTable.mockResolvedValue(table);
    mocks.updateAdminTable.mockResolvedValue(table);
    mocks.deleteAdminTable.mockResolvedValue({ id: tableId });

    const floorResponse = createResponse();
    await floorHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      floorResponse,
    );
    expect(floorResponse.json).toHaveBeenCalledWith({
      success: true,
      data: { zones: [zone], tables: [table] },
    });

    const createZoneResponse = createResponse();
    await zonesHandler(
      authenticatedRequest({
        method: "POST",
        query: {},
        body: { name: "Основной зал" },
      }),
      createZoneResponse,
    );
    expect(mocks.createAdminZone).toHaveBeenCalledWith({
      name: "Основной зал",
      isActive: true,
    });

    const updateZoneResponse = createResponse();
    await zoneHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: zoneId },
        body: { name: "Основной зал", isActive: false },
      }),
      updateZoneResponse,
    );
    expect(mocks.updateAdminZone).toHaveBeenCalledWith(zoneId, {
      name: "Основной зал",
      isActive: false,
    });

    const deleteZoneResponse = createResponse();
    await zoneHandler(
      authenticatedRequest({ method: "DELETE", query: { id: zoneId } }),
      deleteZoneResponse,
    );
    expect(mocks.deleteAdminZone).toHaveBeenCalledWith(zoneId);

    const createTableResponse = createResponse();
    await tablesHandler(
      authenticatedRequest({
        method: "POST",
        query: {},
        body: { name: "Стол 01", capacity: 4, zoneId },
      }),
      createTableResponse,
    );
    expect(mocks.createAdminTable).toHaveBeenCalledWith({
      name: "Стол 01",
      capacity: 4,
      zoneId,
      isActive: true,
    });

    const updateTableResponse = createResponse();
    await tableHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: tableId },
        body: { name: "Стол 01", capacity: 4, zoneId, isActive: true },
      }),
      updateTableResponse,
    );
    expect(mocks.updateAdminTable).toHaveBeenCalledWith(tableId, {
      name: "Стол 01",
      capacity: 4,
      zoneId,
      isActive: true,
    });

    const deleteTableResponse = createResponse();
    await tableHandler(
      authenticatedRequest({ method: "DELETE", query: { id: tableId } }),
      deleteTableResponse,
    );
    expect(mocks.deleteAdminTable).toHaveBeenCalledWith(tableId);
  });

  it("saves the floor layout atomically through the layout endpoint", async () => {
    const layoutTableId = "00000000-0000-4000-8000-000000000041";
    const layoutZoneId = "00000000-0000-4000-8000-000000000042";
    const data = {
      timezone: "Europe/Moscow",
      asOf: "2026-11-03T10:00:00.000Z",
      zones: [],
      tables: [],
    };
    mocks.saveAdminFloorLayout.mockResolvedValue(data);

    const response = createResponse();
    await floorLayoutHandler(
      authenticatedRequest({
        method: "PATCH",
        query: {},
        body: {
          tables: [
            {
              id: layoutTableId,
              zoneId: layoutZoneId,
              posX: 120,
              posY: 80,
              width: 120,
              height: 96,
              shape: "RECT",
            },
          ],
        },
      }),
      response,
    );

    expect(mocks.saveAdminFloorLayout).toHaveBeenCalledWith({
      tables: [
        {
          id: layoutTableId,
          zoneId: layoutZoneId,
          posX: 120,
          posY: 80,
          width: 120,
          height: 96,
          shape: "RECT",
        },
      ],
    });
    expect(response.json).toHaveBeenCalledWith({ success: true, data });

    const invalidResponse = createResponse();
    await floorLayoutHandler(
      authenticatedRequest({
        method: "PATCH",
        query: {},
        body: {
          tables: [
            {
              id: layoutTableId,
              zoneId: layoutZoneId,
              posX: 1150,
              posY: 80,
              width: 120,
              height: 96,
              shape: "ROUND",
            },
          ],
        },
      }),
      invalidResponse,
    );
    expect(invalidResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.saveAdminFloorLayout).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid zone, table and assignment payloads", async () => {
    const zoneResponse = createResponse();
    await zonesHandler(
      authenticatedRequest({ method: "POST", query: {}, body: { name: " " } }),
      zoneResponse,
    );
    expect(zoneResponse.status).toHaveBeenCalledWith(400);

    const tableResponse = createResponse();
    await tablesHandler(
      authenticatedRequest({
        method: "POST",
        query: {},
        body: { name: "Стол", capacity: 0, zoneId },
      }),
      tableResponse,
    );
    expect(tableResponse.status).toHaveBeenCalledWith(400);

    const assignmentResponse = createResponse();
    await reservationTableHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: reservationId },
        body: { tableId: "table-1" },
      }),
      assignmentResponse,
    );
    expect(assignmentResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.createAdminZone).not.toHaveBeenCalled();
    expect(mocks.createAdminTable).not.toHaveBeenCalled();
    expect(mocks.reassignAdminReservationTable).not.toHaveBeenCalled();
  });

  it("returns reservation details and reassigns the table atomically", async () => {
    const detail = {
      ...reservation,
      confirmationCode: "TH-ABC123",
      createdAt: "2026-11-01T09:00:00.000Z",
      timezone: "Europe/Moscow",
      customer: { id: customerId, ...reservation.customer },
      table: {
        id: tableId,
        name: "Стол 02",
        capacity: 4,
        isActive: true,
        zone: { id: zoneId, name: "Основной зал" },
      },
    };
    mocks.getAdminReservationDetail.mockResolvedValue(detail);
    mocks.reassignAdminReservationTable.mockResolvedValue({
      ...reservation,
      table: { name: "Стол 02" },
    });

    const detailResponse = createResponse();
    await reservationDetailHandler(
      authenticatedRequest({ method: "GET", query: { id: reservationId } }),
      detailResponse,
    );
    expect(mocks.getAdminReservationDetail).toHaveBeenCalledWith(reservationId);
    expect(detailResponse.json).toHaveBeenCalledWith({
      success: true,
      data: detail,
    });

    const assignmentResponse = createResponse();
    await reservationTableHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: reservationId },
        body: { tableId },
      }),
      assignmentResponse,
    );
    expect(mocks.reassignAdminReservationTable).toHaveBeenCalledWith(
      reservationId,
      tableId,
    );
    expect(assignmentResponse.json).toHaveBeenCalledWith({
      success: true,
      data: { ...reservation, table: { name: "Стол 02" } },
    });
  });

  it("maps floor and reassignment domain errors to HTTP statuses", async () => {
    mocks.deleteAdminZone.mockRejectedValue(
      new ServiceError("ZONE_HAS_TABLES", "В зоне есть столы", 409),
    );
    const zoneResponse = createResponse();
    await zoneHandler(
      authenticatedRequest({ method: "DELETE", query: { id: zoneId } }),
      zoneResponse,
    );
    expect(zoneResponse.status).toHaveBeenCalledWith(409);
    expect(zoneResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "ZONE_HAS_TABLES" }),
      }),
    );

    mocks.reassignAdminReservationTable.mockRejectedValue(
      new ServiceError("TABLE_CAPACITY_TOO_SMALL", "Мало мест", 409),
    );
    const assignmentResponse = createResponse();
    await reservationTableHandler(
      authenticatedRequest({
        method: "PATCH",
        query: { id: reservationId },
        body: { tableId },
      }),
      assignmentResponse,
    );
    expect(assignmentResponse.status).toHaveBeenCalledWith(409);
    expect(assignmentResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "TABLE_CAPACITY_TOO_SMALL" }),
      }),
    );
  });

  it("rejects unsupported methods on the new admin routes", async () => {
    const analyticsResponse = createResponse();
    await analyticsHandler(
      authenticatedRequest({ method: "POST", query: {}, body: {} }),
      analyticsResponse,
    );
    expect(analyticsResponse.status).toHaveBeenCalledWith(405);

    const settingsResponse = createResponse();
    await settingsHandler(
      authenticatedRequest({ method: "DELETE", query: {} }),
      settingsResponse,
    );
    expect(settingsResponse.status).toHaveBeenCalledWith(405);

    const floorResponse = createResponse();
    await floorHandler(
      authenticatedRequest({ method: "POST", query: {}, body: {} }),
      floorResponse,
    );
    expect(floorResponse.status).toHaveBeenCalledWith(405);

    const zonesResponse = createResponse();
    await zonesHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      zonesResponse,
    );
    expect(zonesResponse.status).toHaveBeenCalledWith(405);

    const tablesResponse = createResponse();
    await tablesHandler(
      authenticatedRequest({ method: "DELETE", query: {} }),
      tablesResponse,
    );
    expect(tablesResponse.status).toHaveBeenCalledWith(405);
  });

  it("enforces the role matrix on settings, floor and reservations APIs", async () => {
    mocks.getRestaurantSettings.mockResolvedValue({ id: "restaurant-1" });
    mocks.getAdminFloor.mockResolvedValue({ zones: [], tables: [] });
    mocks.listAdminReservations.mockResolvedValue({
      timezone: "Europe/Moscow",
      reservations: [],
    });
    mocks.getAdminAnalytics.mockResolvedValue({ timezone: "Europe/Moscow" });

    mocks.getCurrentStaffUser.mockResolvedValue({
      ...staff,
      role: "HOST",
    });

    const hostSettings = createResponse();
    await settingsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      hostSettings,
    );
    expect(hostSettings.status).toHaveBeenCalledWith(403);

    const hostFloor = createResponse();
    await floorHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      hostFloor,
    );
    expect(hostFloor.status).toHaveBeenCalledWith(200);

    const hostLayout = createResponse();
    await floorLayoutHandler(
      authenticatedRequest({
        method: "PATCH",
        query: {},
        body: { tables: [] },
      }),
      hostLayout,
    );
    expect(hostLayout.status).toHaveBeenCalledWith(403);
    expect(mocks.saveAdminFloorLayout).not.toHaveBeenCalled();

    const hostZone = createResponse();
    await zonesHandler(
      authenticatedRequest({
        method: "POST",
        query: {},
        body: { name: "Новая зона" },
      }),
      hostZone,
    );
    expect(hostZone.status).toHaveBeenCalledWith(403);
    expect(mocks.createAdminZone).not.toHaveBeenCalled();

    const hostReservations = createResponse();
    await reservationsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      hostReservations,
    );
    expect(hostReservations.status).toHaveBeenCalledWith(200);

    const hostAnalytics = createResponse();
    await analyticsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      hostAnalytics,
    );
    expect(hostAnalytics.status).toHaveBeenCalledWith(403);
    expect(mocks.getAdminAnalytics).not.toHaveBeenCalled();

    mocks.getCurrentStaffUser.mockResolvedValue({
      ...staff,
      role: "MANAGER",
    });

    const managerSettings = createResponse();
    await settingsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      managerSettings,
    );
    expect(managerSettings.status).toHaveBeenCalledWith(403);

    const managerFloor = createResponse();
    await floorHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      managerFloor,
    );
    expect(managerFloor.status).toHaveBeenCalledWith(200);

    const managerReservations = createResponse();
    await reservationsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      managerReservations,
    );
    expect(managerReservations.status).toHaveBeenCalledWith(200);

    const managerAnalytics = createResponse();
    await analyticsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      managerAnalytics,
    );
    expect(managerAnalytics.status).toHaveBeenCalledWith(200);

    mocks.getCurrentStaffUser.mockResolvedValue(staff);

    const ownerSettings = createResponse();
    await settingsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      ownerSettings,
    );
    expect(ownerSettings.status).toHaveBeenCalledWith(200);

    const ownerFloor = createResponse();
    await floorHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      ownerFloor,
    );
    expect(ownerFloor.status).toHaveBeenCalledWith(200);

    const ownerAnalytics = createResponse();
    await analyticsHandler(
      authenticatedRequest({ method: "GET", query: {} }),
      ownerAnalytics,
    );
    expect(ownerAnalytics.status).toHaveBeenCalledWith(200);
  });
});
