import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentStaffUser, getStaffSession } from "@/server/auth/session";
import type { StaffSession } from "@/server/auth/session";

const sessionMocks = vi.hoisted(() => ({ getIronSession: vi.fn() }));

vi.mock("iron-session", () => ({
  getIronSession: sessionMocks.getIronSession,
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const request = {} as IncomingMessage;
const response = {} as ServerResponse;

describe("iron-session configuration", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses an encrypted cookie with the required browser security flags", async () => {
    sessionMocks.getIronSession.mockResolvedValue({});

    await getStaffSession(request, response);

    const options = sessionMocks.getIronSession.mock.calls[0][2];
    expect(options.password.length).toBeGreaterThanOrEqual(32);
    expect(options.cookieName).toBe("tablehouse_staff_session");
    expect(options.ttl).toBe(8 * 60 * 60);
    expect(options.cookieOptions).toMatchObject({
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 8 * 60 * 60,
    });
  });

  it("resolves the current role from the database without exposing hashes", async () => {
    sessionMocks.getIronSession.mockResolvedValue({
      staffUserId: "staff-1",
    } satisfies StaffSession);
    const database = {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue({
          id: "staff-1",
          email: "manager@tablehouse.test",
          role: "OWNER",
          isActive: true,
          isDemo: false,
        }),
      },
    } as unknown as NonNullable<Parameters<typeof getCurrentStaffUser>[2]>;

    await expect(
      getCurrentStaffUser(request, response, database),
    ).resolves.toEqual({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "OWNER",
      isDemo: false,
    });
    expect(database.staffUser.findUnique).toHaveBeenCalledWith({
      where: { id: "staff-1" },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        isDemo: true,
      },
    });
  });

  it("destroys stale session cookies when the employee no longer exists", async () => {
    const destroy = vi.fn();
    sessionMocks.getIronSession.mockResolvedValue({
      staffUserId: "missing-user",
      destroy,
    });
    const database = {
      staffUser: { findUnique: vi.fn().mockResolvedValue(null) },
    } as unknown as NonNullable<Parameters<typeof getCurrentStaffUser>[2]>;

    await expect(
      getCurrentStaffUser(request, response, database),
    ).resolves.toBeNull();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("destroys the session of a deactivated employee so stale rights stop working", async () => {
    const destroy = vi.fn();
    sessionMocks.getIronSession.mockResolvedValue({
      staffUserId: "staff-1",
      destroy,
    });
    const database = {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue({
          id: "staff-1",
          email: "manager@tablehouse.test",
          role: "OWNER",
          isActive: false,
          isDemo: false,
        }),
      },
    } as unknown as NonNullable<Parameters<typeof getCurrentStaffUser>[2]>;

    await expect(
      getCurrentStaffUser(request, response, database),
    ).resolves.toBeNull();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("destroys a demo session when demo mode is not configured", async () => {
    const destroy = vi.fn();
    sessionMocks.getIronSession.mockResolvedValue({
      staffUserId: "staff-demo",
      destroy,
    });
    const database = {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue({
          id: "staff-demo",
          email: "demo@tablehouse.test",
          role: "MANAGER",
          isActive: true,
          isDemo: true,
        }),
      },
    } as unknown as NonNullable<Parameters<typeof getCurrentStaffUser>[2]>;

    await expect(
      getCurrentStaffUser(request, response, database),
    ).resolves.toBeNull();
    expect(destroy).toHaveBeenCalledOnce();
  });
});
