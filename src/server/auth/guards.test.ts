import type {
  GetServerSidePropsContext,
  NextApiRequest,
  NextApiResponse,
} from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasAnyStaffRole,
  requireAdminPage,
  safeAdminRedirect,
  withAdminApiAuth,
} from "@/server/auth/guards";

const sessionMocks = vi.hoisted(() => ({ getCurrentStaffUser: vi.fn() }));

vi.mock("@/server/auth/session", () => ({
  getCurrentStaffUser: sessionMocks.getCurrentStaffUser,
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

function staff(role: "OWNER" | "MANAGER" | "HOST") {
  return { id: "staff-1", email: "manager@tablehouse.test", role };
}

function apiRequest(method: string): NextApiRequest {
  return {
    method,
    headers: { host: "tablehouse.test", origin: "https://tablehouse.test" },
    socket: {},
  } as unknown as NextApiRequest;
}

describe("admin auth guards", () => {
  beforeEach(() => vi.clearAllMocks());

  it("only accepts local admin redirect paths", () => {
    expect(safeAdminRedirect("/admin/reservations?day=today")).toBe(
      "/admin/reservations?day=today",
    );
    expect(safeAdminRedirect("https://attacker.example/admin")).toBe("/admin");
    expect(safeAdminRedirect("//attacker.example/admin")).toBe("/admin");
    expect(safeAdminRedirect("/admin/login")).toBe("/admin");
    expect(safeAdminRedirect("/administrator")).toBe("/admin");
  });

  it("redirects anonymous page access to login with a safe return target", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(null);
    const result = await requireAdminPage({
      req: {},
      res: {},
      resolvedUrl: "/admin/reservations?status=PENDING",
    } as GetServerSidePropsContext);

    expect(result).toEqual({
      authorized: false,
      destination:
        "/admin/login?returnTo=%2Fadmin%2Freservations%3Fstatus%3DPENDING",
    });
  });

  it("allows a session-backed page request", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(staff("MANAGER"));
    const result = await requireAdminPage({
      req: {},
      res: {},
      resolvedUrl: "/admin",
    } as GetServerSidePropsContext);

    expect(result).toEqual({
      authorized: true,
      staffUser: staff("MANAGER"),
    });
  });

  it("redirects signed-in staff away from pages their role cannot open", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(staff("MANAGER"));
    const result = await requireAdminPage(
      {
        req: {},
        res: {},
        resolvedUrl: "/admin/settings",
      } as GetServerSidePropsContext,
      ["OWNER"],
    );

    expect(result).toEqual({
      authorized: false,
      destination: "/admin?forbidden=1",
    });
  });

  it("allows a role that is on the page allow-list", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(staff("OWNER"));
    const result = await requireAdminPage(
      {
        req: {},
        res: {},
        resolvedUrl: "/admin/settings",
      } as GetServerSidePropsContext,
      ["OWNER"],
    );

    expect(result).toEqual({
      authorized: true,
      staffUser: staff("OWNER"),
    });
  });

  it("matches roles by exact membership", () => {
    expect(hasAnyStaffRole(staff("OWNER"), ["OWNER", "MANAGER"])).toBe(true);
    expect(hasAnyStaffRole(staff("HOST"), ["OWNER", "MANAGER"])).toBe(false);
  });

  it("rejects unauthenticated API access and cross-origin mutations", async () => {
    const handler = vi.fn();
    const protectedHandler = withAdminApiAuth(handler);
    const response = createResponse();

    sessionMocks.getCurrentStaffUser.mockResolvedValue(null);
    await protectedHandler(apiRequest("GET"), response);
    expect(response.status).toHaveBeenCalledWith(401);
    expect(handler).not.toHaveBeenCalled();

    const csrfResponse = createResponse();
    sessionMocks.getCurrentStaffUser.mockResolvedValue(staff("OWNER"));
    await protectedHandler(
      {
        method: "POST",
        headers: {
          host: "tablehouse.test",
          origin: "https://attacker.example",
        },
        socket: {},
      } as unknown as NextApiRequest,
      csrfResponse,
    );
    expect(csrfResponse.status).toHaveBeenCalledWith(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects signed-in staff whose role is not allowed by the API", async () => {
    const handler = vi.fn();
    const response = createResponse();
    sessionMocks.getCurrentStaffUser.mockResolvedValue(staff("HOST"));

    await withAdminApiAuth(handler, { roles: ["OWNER"] })(
      apiRequest("GET"),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "FORBIDDEN",
        message: "Недостаточно прав для этого действия",
      },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("allows same-origin authenticated API mutations", async () => {
    const handler = vi.fn().mockResolvedValue(undefined);
    const response = createResponse();
    sessionMocks.getCurrentStaffUser.mockResolvedValue(staff("MANAGER"));

    await withAdminApiAuth(handler)(
      apiRequest("POST"),
      response,
    );

    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ method: "POST" }),
      response,
      staff("MANAGER"),
    );
  });
});
