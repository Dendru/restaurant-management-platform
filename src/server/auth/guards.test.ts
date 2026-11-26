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
  return { id: "staff-1", email: "manager@tablehouse.test", role, isDemo: false };
}

function demoStaff(role: "OWNER" | "MANAGER" | "HOST" = "MANAGER") {
  return {
    id: "staff-demo",
    email: "demo@tablehouse.test",
    role,
    isDemo: true,
  };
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

  it("allows demo reads and blocks demo mutations by default", async () => {
    const handler = vi.fn(
      (_request: NextApiRequest, response: NextApiResponse) => {
        response.status(200);
      },
    );
    const protectedHandler = withAdminApiAuth(handler);
    sessionMocks.getCurrentStaffUser.mockResolvedValue(demoStaff());

    const readResponse = createResponse();
    await protectedHandler(apiRequest("GET"), readResponse);
    expect(readResponse.status).toHaveBeenCalledWith(200);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ method: "GET" }),
      readResponse,
      demoStaff(),
    );

    const writeResponse = createResponse();
    await protectedHandler(apiRequest("POST"), writeResponse);
    expect(writeResponse.status).toHaveBeenCalledWith(403);
    expect(writeResponse.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "DEMO_READ_ONLY",
        message: "Демонстрационный режим: изменения недоступны",
      },
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("denies demo reads when the route opts into deny", async () => {
    const handler = vi.fn();
    sessionMocks.getCurrentStaffUser.mockResolvedValue(demoStaff());

    const response = createResponse();
    await withAdminApiAuth(handler, { demo: "deny" })(
      apiRequest("GET"),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "DEMO_READ_ONLY" }),
      }),
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it("allows an explicitly reviewed demo exception", async () => {
    const handler = vi.fn(
      (_request: NextApiRequest, response: NextApiResponse) => {
        response.status(200);
      },
    );
    sessionMocks.getCurrentStaffUser.mockResolvedValue(demoStaff());

    const response = createResponse();
    await withAdminApiAuth(handler, { demo: "allow" })(
      apiRequest("POST"),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("applies the demo policy before the role check", async () => {
    const handler = vi.fn();
    sessionMocks.getCurrentStaffUser.mockResolvedValue(demoStaff("HOST"));

    const response = createResponse();
    await withAdminApiAuth(handler, { roles: ["OWNER"] })(
      apiRequest("POST"),
      response,
    );

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "DEMO_READ_ONLY" }),
      }),
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects cross-origin demo mutations before the demo policy", async () => {
    const handler = vi.fn();
    sessionMocks.getCurrentStaffUser.mockResolvedValue(demoStaff());

    const response = createResponse();
    await withAdminApiAuth(handler)({
      method: "POST",
      headers: {
        host: "tablehouse.test",
        origin: "https://attacker.example",
      },
      socket: {},
    } as unknown as NextApiRequest,
    response);

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: "CSRF_REJECTED" }),
      }),
    );
    expect(handler).not.toHaveBeenCalled();
  });
});
