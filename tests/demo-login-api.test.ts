import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import demoLoginHandler from "@/pages/api/auth/demo-login";
import { ServiceError } from "@/server/services/errors";

const mocks = vi.hoisted(() => ({
  isDemoLoginAvailable: vi.fn(() => true),
  getDemoStaffEmail: vi.fn(() => "demo@tablehouse.test"),
  getDemoStaffPassword: vi.fn(() => "demo-password-with-enough-length"),
  authenticateStaff: vi.fn(),
  getStaffSession: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
  checkLoginRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0 })),
  recordFailedLogin: vi.fn(),
}));

vi.mock("@/server/auth/demo", () => ({
  isDemoLoginAvailable: mocks.isDemoLoginAvailable,
  getDemoStaffEmail: mocks.getDemoStaffEmail,
  getDemoStaffPassword: mocks.getDemoStaffPassword,
}));
vi.mock("@/server/services/auth", () => ({
  authenticateStaff: mocks.authenticateStaff,
}));
vi.mock("@/server/auth/session", () => ({
  getStaffSession: mocks.getStaffSession,
}));
vi.mock("@/server/auth/same-origin", () => ({
  isSameOriginRequest: mocks.isSameOriginRequest,
}));
vi.mock("@/server/auth/login-rate-limit", () => ({
  checkLoginRateLimit: mocks.checkLoginRateLimit,
  recordFailedLogin: mocks.recordFailedLogin,
}));

function createResponse() {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

function demoRequest(): NextApiRequest {
  return {
    method: "POST",
    body: {},
    headers: { host: "tablehouse.test", origin: "https://tablehouse.test" },
    socket: { remoteAddress: "192.0.2.10" },
  } as unknown as NextApiRequest;
}

const demoUser = {
  id: "staff-demo",
  email: "demo@tablehouse.test",
  role: "MANAGER" as const,
  isDemo: true,
};

describe("one-click demo login API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isDemoLoginAvailable.mockReturnValue(true);
    mocks.getDemoStaffEmail.mockReturnValue("demo@tablehouse.test");
    mocks.getDemoStaffPassword.mockReturnValue(
      "demo-password-with-enough-length",
    );
    mocks.isSameOriginRequest.mockReturnValue(true);
    mocks.checkLoginRateLimit.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
    });
    mocks.getStaffSession.mockResolvedValue({
      save: vi.fn(),
      staffUserId: undefined,
    });
  });

  it("rejects non-POST methods", async () => {
    const response = createResponse();

    await demoLoginHandler(
      { ...demoRequest(), method: "GET" } as NextApiRequest,
      response,
    );

    expect(response.status).toHaveBeenCalledWith(405);
    expect(mocks.authenticateStaff).not.toHaveBeenCalled();
  });

  it("rejects cross-origin requests before touching demo credentials", async () => {
    mocks.isSameOriginRequest.mockReturnValue(false);
    const response = createResponse();

    await demoLoginHandler(demoRequest(), response);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(mocks.authenticateStaff).not.toHaveBeenCalled();
  });

  it("fails closed when demo mode is unavailable", async () => {
    mocks.isDemoLoginAvailable.mockReturnValue(false);
    const response = createResponse();

    await demoLoginHandler(demoRequest(), response);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "DEMO_LOGIN_UNAVAILABLE",
        message: "Демо-вход сейчас недоступен",
      },
    });
    expect(mocks.authenticateStaff).not.toHaveBeenCalled();
  });

  it("creates a normal session for the configured demo account", async () => {
    const save = vi.fn();
    mocks.getStaffSession.mockResolvedValue({ save, staffUserId: undefined });
    mocks.authenticateStaff.mockResolvedValue(demoUser);
    const response = createResponse();

    await demoLoginHandler(demoRequest(), response);

    expect(mocks.authenticateStaff).toHaveBeenCalledWith({
      email: "demo@tablehouse.test",
      password: "demo-password-with-enough-length",
    });
    expect(save).toHaveBeenCalledOnce();
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { user: demoUser },
    });
  });

  it("refuses to sign in when the configured account is not the demo identity", async () => {
    mocks.authenticateStaff.mockResolvedValue({
      ...demoUser,
      isDemo: false,
    });
    const response = createResponse();

    await demoLoginHandler(demoRequest(), response);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(mocks.recordFailedLogin).toHaveBeenCalledOnce();
    expect(mocks.getStaffSession).not.toHaveBeenCalled();
  });

  it("returns a generic unavailable response when credential verification fails", async () => {
    mocks.authenticateStaff.mockRejectedValue(
      new ServiceError(
        "AUTH_INVALID_CREDENTIALS",
        "Email или пароль указаны неверно",
        401,
      ),
    );
    const response = createResponse();

    await demoLoginHandler(demoRequest(), response);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "DEMO_LOGIN_UNAVAILABLE",
        message: "Демо-вход сейчас недоступен",
      },
    });
    expect(mocks.recordFailedLogin).toHaveBeenCalledOnce();
  });

  it("returns 429 with Retry-After when the login limiter blocks the shortcut", async () => {
    mocks.checkLoginRateLimit.mockReturnValue({
      allowed: false,
      retryAfterSeconds: 300,
    });
    const response = createResponse();

    await demoLoginHandler(demoRequest(), response);

    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "300");
    expect(response.status).toHaveBeenCalledWith(429);
    expect(mocks.authenticateStaff).not.toHaveBeenCalled();
  });
});
