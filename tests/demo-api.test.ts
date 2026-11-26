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
import staffHandler from "@/pages/api/admin/staff";
import staffMemberHandler from "@/pages/api/admin/staff/[id]";
import staffPasswordHandler from "@/pages/api/admin/staff/[id]/password";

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
  listAdminStaff: vi.fn(),
  createAdminStaff: vi.fn(),
  updateAdminStaff: vi.fn(),
  updateAdminStaffPassword: vi.fn(),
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
vi.mock("@/server/services/staff", () => ({
  listAdminStaff: mocks.listAdminStaff,
  createAdminStaff: mocks.createAdminStaff,
  updateAdminStaff: mocks.updateAdminStaff,
  updateAdminStaffPassword: mocks.updateAdminStaffPassword,
}));

function createResponse() {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

function request(input: Record<string, unknown>): NextApiRequest {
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

const demoStaff = {
  id: "staff-demo",
  email: "demo@tablehouse.test",
  role: "MANAGER" as const,
  isDemo: true,
};

const normalManager = {
  id: "staff-manager",
  email: "manager@tablehouse.test",
  role: "MANAGER" as const,
  isDemo: false,
};

const reservationId = "00000000-0000-4000-8000-000000000001";
const zoneId = "00000000-0000-4000-8000-000000000030";
const tableId = "00000000-0000-4000-8000-000000000031";
const staffId = "00000000-0000-4000-8000-000000000400";

function expectDemoReadOnly(response: NextApiResponse) {
  expect(response.status).toHaveBeenCalledWith(403);
  expect(response.json).toHaveBeenCalledWith({
    success: false,
    error: {
      code: "DEMO_READ_ONLY",
      message: "Демонстрационный режим: изменения недоступны",
    },
  });
}

describe("demo admin API policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOriginRequest.mockReturnValue(true);
    mocks.getCurrentStaffUser.mockResolvedValue(demoStaff);
    mocks.getAdminDashboard.mockResolvedValue({});
    mocks.getAdminAnalytics.mockResolvedValue({});
    mocks.listAdminReservations.mockResolvedValue({
      timezone: "Europe/Moscow",
      reservations: [],
    });
    mocks.getAdminReservationDetail.mockResolvedValue({});
    mocks.getAdminFloor.mockResolvedValue({ zones: [], tables: [] });
    mocks.getRestaurantSettings.mockResolvedValue({});
    mocks.listAdminStaff.mockResolvedValue([]);
  });

  it("allows read-only access to dashboard, reservations, floor and analytics", async () => {
    const dashboardResponse = createResponse();
    await dashboardHandler(
      request({ method: "GET", query: {} }),
      dashboardResponse,
    );
    expect(dashboardResponse.status).toHaveBeenCalledWith(200);
    expect(mocks.getAdminDashboard).toHaveBeenCalledOnce();

    const analyticsResponse = createResponse();
    await analyticsHandler(
      request({ method: "GET", query: {} }),
      analyticsResponse,
    );
    expect(analyticsResponse.status).toHaveBeenCalledWith(200);
    expect(mocks.getAdminAnalytics).toHaveBeenCalledOnce();

    const listResponse = createResponse();
    await reservationsHandler(
      request({ method: "GET", query: {} }),
      listResponse,
    );
    expect(listResponse.status).toHaveBeenCalledWith(200);
    expect(mocks.listAdminReservations).toHaveBeenCalledOnce();

    const detailResponse = createResponse();
    await reservationDetailHandler(
      request({ method: "GET", query: { id: reservationId } }),
      detailResponse,
    );
    expect(detailResponse.status).toHaveBeenCalledWith(200);
    expect(mocks.getAdminReservationDetail).toHaveBeenCalledWith(reservationId);

    const floorResponse = createResponse();
    await floorHandler(request({ method: "GET", query: {} }), floorResponse);
    expect(floorResponse.status).toHaveBeenCalledWith(200);
    expect(mocks.getAdminFloor).toHaveBeenCalledOnce();
  });

  it("blocks every reservation mutation with DEMO_READ_ONLY", async () => {
    const statusResponse = createResponse();
    await statusHandler(
      request({
        method: "PATCH",
        query: { id: reservationId },
        body: { status: "CONFIRMED" },
      }),
      statusResponse,
    );
    expectDemoReadOnly(statusResponse);

    const tableResponse = createResponse();
    await reservationTableHandler(
      request({
        method: "PATCH",
        query: { id: reservationId },
        body: { tableId },
      }),
      tableResponse,
    );
    expectDemoReadOnly(tableResponse);

    expect(mocks.updateAdminReservationStatus).not.toHaveBeenCalled();
    expect(mocks.reassignAdminReservationTable).not.toHaveBeenCalled();
  });

  it("blocks every floor and table mutation with DEMO_READ_ONLY", async () => {
    const layoutResponse = createResponse();
    await floorLayoutHandler(
      request({ method: "PATCH", query: {}, body: { tables: [] } }),
      layoutResponse,
    );
    expectDemoReadOnly(layoutResponse);

    const createZoneResponse = createResponse();
    await zonesHandler(
      request({ method: "POST", query: {}, body: { name: "Новая зона" } }),
      createZoneResponse,
    );
    expectDemoReadOnly(createZoneResponse);

    const updateZoneResponse = createResponse();
    await zoneHandler(
      request({
        method: "PATCH",
        query: { id: zoneId },
        body: { name: "Основной зал", isActive: false },
      }),
      updateZoneResponse,
    );
    expectDemoReadOnly(updateZoneResponse);

    const deleteZoneResponse = createResponse();
    await zoneHandler(
      request({ method: "DELETE", query: { id: zoneId } }),
      deleteZoneResponse,
    );
    expectDemoReadOnly(deleteZoneResponse);

    const createTableResponse = createResponse();
    await tablesHandler(
      request({
        method: "POST",
        query: {},
        body: { name: "Стол 01", capacity: 4, zoneId },
      }),
      createTableResponse,
    );
    expectDemoReadOnly(createTableResponse);

    const updateTableResponse = createResponse();
    await tableHandler(
      request({
        method: "PATCH",
        query: { id: tableId },
        body: { name: "Стол 01", capacity: 4, zoneId, isActive: true },
      }),
      updateTableResponse,
    );
    expectDemoReadOnly(updateTableResponse);

    const deleteTableResponse = createResponse();
    await tableHandler(
      request({ method: "DELETE", query: { id: tableId } }),
      deleteTableResponse,
    );
    expectDemoReadOnly(deleteTableResponse);

    expect(mocks.saveAdminFloorLayout).not.toHaveBeenCalled();
    expect(mocks.createAdminZone).not.toHaveBeenCalled();
    expect(mocks.updateAdminZone).not.toHaveBeenCalled();
    expect(mocks.deleteAdminZone).not.toHaveBeenCalled();
    expect(mocks.createAdminTable).not.toHaveBeenCalled();
    expect(mocks.updateAdminTable).not.toHaveBeenCalled();
    expect(mocks.deleteAdminTable).not.toHaveBeenCalled();
  });

  it("denies settings reads and writes even though the demo role could pass RBAC", async () => {
    const getResponse = createResponse();
    await settingsHandler(
      request({ method: "GET", query: {} }),
      getResponse,
    );
    expectDemoReadOnly(getResponse);

    const patchResponse = createResponse();
    await settingsHandler(
      request({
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
    expectDemoReadOnly(patchResponse);

    expect(mocks.getRestaurantSettings).not.toHaveBeenCalled();
    expect(mocks.updateRestaurantSettings).not.toHaveBeenCalled();
  });

  it("denies every staff endpoint with DEMO_READ_ONLY", async () => {
    const listResponse = createResponse();
    await staffHandler(request({ method: "GET", query: {} }), listResponse);
    expectDemoReadOnly(listResponse);

    const createResponse_ = createResponse();
    await staffHandler(
      request({
        method: "POST",
        query: {},
        body: {
          email: "new@tablehouse.test",
          password: "another-long-password",
          role: "HOST",
        },
      }),
      createResponse_,
    );
    expectDemoReadOnly(createResponse_);

    const updateResponse = createResponse();
    await staffMemberHandler(
      request({
        method: "PATCH",
        query: { id: staffId },
        body: { role: "HOST" },
      }),
      updateResponse,
    );
    expectDemoReadOnly(updateResponse);

    const passwordResponse = createResponse();
    await staffPasswordHandler(
      request({
        method: "PATCH",
        query: { id: staffId },
        body: { password: "another-long-password" },
      }),
      passwordResponse,
    );
    expectDemoReadOnly(passwordResponse);

    expect(mocks.listAdminStaff).not.toHaveBeenCalled();
    expect(mocks.createAdminStaff).not.toHaveBeenCalled();
    expect(mocks.updateAdminStaff).not.toHaveBeenCalled();
    expect(mocks.updateAdminStaffPassword).not.toHaveBeenCalled();
  });

  it("does not change behaviour for a normal manager", async () => {
    mocks.getCurrentStaffUser.mockResolvedValue(normalManager);
    mocks.updateAdminReservationStatus.mockResolvedValue({ id: reservationId });

    const response = createResponse();
    await statusHandler(
      request({
        method: "PATCH",
        query: { id: reservationId },
        body: { status: "CONFIRMED" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(mocks.updateAdminReservationStatus).toHaveBeenCalledWith(
      reservationId,
      "CONFIRMED",
    );
  });
});
