import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import loginHandler from "@/pages/api/auth/login";
import logoutHandler from "@/pages/api/auth/logout";
import meHandler from "@/pages/api/auth/me";
import { ServiceError } from "@/server/services/errors";

const authMocks = vi.hoisted(() => ({
  authenticateStaff: vi.fn(),
  getStaffSession: vi.fn(),
  getCurrentStaffUser: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
  checkLoginRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
  recordFailedLogin: vi.fn(),
}));

vi.mock("@/server/services/auth", () => ({
  authenticateStaff: authMocks.authenticateStaff,
}));
vi.mock("@/server/auth/session", () => ({
  getStaffSession: authMocks.getStaffSession,
  getCurrentStaffUser: authMocks.getCurrentStaffUser,
}));
vi.mock("@/server/auth/same-origin", () => ({
  isSameOriginRequest: authMocks.isSameOriginRequest,
}));
vi.mock("@/server/auth/login-rate-limit", () => ({
  checkLoginRateLimit: authMocks.checkLoginRateLimit,
  recordFailedLogin: authMocks.recordFailedLogin,
}));

function createResponse() {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

function loginRequest(
  body: unknown = {
    email: "manager@tablehouse.test",
    password: "staff-password",
  },
) {
  return {
    method: "POST",
    body,
    headers: { host: "tablehouse.test", origin: "https://tablehouse.test" },
    socket: { remoteAddress: "192.0.2.1" },
  } as unknown as NextApiRequest;
}

describe("staff auth API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.isSameOriginRequest.mockReturnValue(true);
    authMocks.checkLoginRateLimit.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
  });

  it("logs in with a session cookie and returns only safe identity fields", async () => {
    const save = vi.fn();
    authMocks.authenticateStaff.mockResolvedValue({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "OWNER",
      isDemo: false,
    });
    authMocks.getStaffSession.mockResolvedValue({
      save,
      staffUserId: undefined,
    });
    const response = createResponse();

    await loginHandler(loginRequest(), response);

    expect(authMocks.authenticateStaff).toHaveBeenCalledWith({
      email: "manager@tablehouse.test",
      password: "staff-password",
    });
    expect(save).toHaveBeenCalledOnce();
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: {
        user: {
          id: "staff-1",
          email: "manager@tablehouse.test",
          role: "OWNER",
          isDemo: false,
        },
      },
    });
  });

  it("returns the demo flag for a demo login without credentials", async () => {
    authMocks.authenticateStaff.mockResolvedValue({
      id: "staff-demo",
      email: "demo@tablehouse.test",
      role: "MANAGER",
      isDemo: true,
    });
    authMocks.getStaffSession.mockResolvedValue({
      save: vi.fn(),
      staffUserId: undefined,
    });
    const response = createResponse();

    await loginHandler(loginRequest(), response);

    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: {
        user: {
          id: "staff-demo",
          email: "demo@tablehouse.test",
          role: "MANAGER",
          isDemo: true,
        },
      },
    });
    expect(response.json).not.toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: expect.anything() }),
    );
  });

  it("returns validation and CSRF errors before authenticating", async () => {
    const invalidResponse = createResponse();
    await loginHandler(
      loginRequest({ email: "not-an-email", password: "x" }),
      invalidResponse,
    );
    expect(invalidResponse.status).toHaveBeenCalledWith(400);
    expect(authMocks.authenticateStaff).not.toHaveBeenCalled();

    authMocks.isSameOriginRequest.mockReturnValue(false);
    const csrfResponse = createResponse();
    await loginHandler(loginRequest(), csrfResponse);
    expect(csrfResponse.status).toHaveBeenCalledWith(403);
    expect(authMocks.authenticateStaff).not.toHaveBeenCalled();
  });

  it("returns a generic 401 and records failed credentials without revealing the email", async () => {
    authMocks.authenticateStaff.mockRejectedValue(
      new ServiceError(
        "AUTH_INVALID_CREDENTIALS",
        "Email или пароль указаны неверно",
        401,
      ),
    );
    const response = createResponse();

    await loginHandler(loginRequest(), response);

    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "AUTH_INVALID_CREDENTIALS",
        message: "Email или пароль указаны неверно",
      },
    });
    expect(authMocks.recordFailedLogin).toHaveBeenCalledOnce();
  });

  it("returns 429 with Retry-After when the limiter blocks login", async () => {
    authMocks.checkLoginRateLimit.mockReturnValue({
      allowed: false,
      retryAfterSeconds: 600,
    });
    const response = createResponse();

    await loginHandler(loginRequest(), response);

    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "600");
    expect(response.status).toHaveBeenCalledWith(429);
    expect(authMocks.authenticateStaff).not.toHaveBeenCalled();
  });

  it("uses the forwarded client address when a trusted proxy is configured", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    authMocks.authenticateStaff.mockResolvedValue({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "OWNER",
      isDemo: false,
    });
    authMocks.getStaffSession.mockResolvedValue({
      save: vi.fn(),
      staffUserId: undefined,
    });

    try {
      await loginHandler(
        {
          ...loginRequest(),
          headers: {
            host: "tablehouse.test",
            origin: "https://tablehouse.test",
            "x-forwarded-for": "203.0.113.7",
          },
        } as unknown as NextApiRequest,
        createResponse(),
      );

      expect(authMocks.checkLoginRateLimit).toHaveBeenCalledWith(
        "203.0.113.7",
        "manager@tablehouse.test",
      );

      // A spoofed left-most entry must not override the address appended by
      // the trusted proxy. With one trusted hop the right-most entry wins.
      await loginHandler(
        {
          ...loginRequest(),
          headers: {
            host: "tablehouse.test",
            origin: "https://tablehouse.test",
            "x-forwarded-for": "203.0.113.7, 198.51.100.9",
          },
        } as unknown as NextApiRequest,
        createResponse(),
      );

      expect(authMocks.checkLoginRateLimit).toHaveBeenLastCalledWith(
        "198.51.100.9",
        "manager@tablehouse.test",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("returns current identity or 401 and does not include credentials", async () => {
    const response = createResponse();
    authMocks.getCurrentStaffUser.mockResolvedValue({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "OWNER",
      isDemo: false,
    });

    await meHandler({ method: "GET" } as NextApiRequest, response);

    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: {
        user: {
          id: "staff-1",
          email: "manager@tablehouse.test",
          role: "OWNER",
          isDemo: false,
        },
      },
    });

    const unauthorizedResponse = createResponse();
    authMocks.getCurrentStaffUser.mockResolvedValue(null);
    await meHandler({ method: "GET" } as NextApiRequest, unauthorizedResponse);
    expect(unauthorizedResponse.status).toHaveBeenCalledWith(401);
  });

  it("destroys the session on logout and rejects cross-origin requests", async () => {
    const destroy = vi.fn();
    authMocks.getStaffSession.mockResolvedValue({ destroy });
    const response = createResponse();

    await logoutHandler(
      {
        method: "POST",
        headers: { host: "tablehouse.test", origin: "https://tablehouse.test" },
      } as unknown as NextApiRequest,
      response,
    );
    expect(destroy).toHaveBeenCalledOnce();
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { loggedOut: true },
    });

    authMocks.isSameOriginRequest.mockReturnValue(false);
    const csrfResponse = createResponse();
    await logoutHandler({ method: "POST" } as NextApiRequest, csrfResponse);
    expect(csrfResponse.status).toHaveBeenCalledWith(403);
    expect(destroy).toHaveBeenCalledOnce();
  });
});