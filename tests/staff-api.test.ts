import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import staffHandler from "@/pages/api/admin/staff";
import staffMemberHandler from "@/pages/api/admin/staff/[id]";
import staffPasswordHandler from "@/pages/api/admin/staff/[id]/password";
import { ServiceError } from "@/server/services/errors";

const mocks = vi.hoisted(() => ({
  getCurrentStaffUser: vi.fn(),
  isSameOriginRequest: vi.fn(() => true),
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
    headers: { host: "tablehouse.test", origin: "https://tablehouse.test" },
    socket: {},
    ...input,
  } as unknown as NextApiRequest;
}

const staffId = "00000000-0000-4000-8000-000000000400";
const owner = {
  id: "owner-1",
  email: "owner@tablehouse.test",
  role: "OWNER" as const,
};
const row = {
  id: staffId,
  email: "host@tablehouse.test",
  role: "HOST" as const,
  isActive: true,
  isLastOwner: false,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
};

describe("staff admin API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isSameOriginRequest.mockReturnValue(true);
    mocks.getCurrentStaffUser.mockResolvedValue(owner);
  });

  it("rejects anonymous access with 401", async () => {
    mocks.getCurrentStaffUser.mockResolvedValue(null);

    const response = createResponse();
    await staffHandler(request({ method: "GET", query: {} }), response);

    expect(response.status).toHaveBeenCalledWith(401);
    expect(mocks.listAdminStaff).not.toHaveBeenCalled();
  });

  it.each(["HOST", "MANAGER"] as const)(
    "rejects %s staff with 403 on every staff endpoint",
    async (role) => {
      mocks.getCurrentStaffUser.mockResolvedValue({ ...owner, role });

      const listResponse = createResponse();
      await staffHandler(request({ method: "GET", query: {} }), listResponse);
      expect(listResponse.status).toHaveBeenCalledWith(403);

      const updateResponse = createResponse();
      await staffMemberHandler(
        request({ method: "PATCH", query: { id: staffId }, body: { role: "HOST" } }),
        updateResponse,
      );
      expect(updateResponse.status).toHaveBeenCalledWith(403);

      const passwordResponse = createResponse();
      await staffPasswordHandler(
        request({
          method: "PATCH",
          query: { id: staffId },
          body: { password: "another-long-password" },
        }),
        passwordResponse,
      );
      expect(passwordResponse.status).toHaveBeenCalledWith(403);

      expect(mocks.listAdminStaff).not.toHaveBeenCalled();
      expect(mocks.updateAdminStaff).not.toHaveBeenCalled();
      expect(mocks.updateAdminStaffPassword).not.toHaveBeenCalled();
    },
  );

  it("lists staff for an owner", async () => {
    mocks.listAdminStaff.mockResolvedValue([row]);
    const response = createResponse();

    await staffHandler(request({ method: "GET", query: {} }), response);

    expect(mocks.listAdminStaff).toHaveBeenCalledOnce();
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: [row],
    });
  });

  it("creates a staff member and validates the password length", async () => {
    mocks.createAdminStaff.mockResolvedValue(row);

    const invalidResponse = createResponse();
    await staffHandler(
      request({
        method: "POST",
        body: { email: "host@tablehouse.test", password: "short", role: "HOST" },
      }),
      invalidResponse,
    );
    expect(invalidResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.createAdminStaff).not.toHaveBeenCalled();

    const response = createResponse();
    await staffHandler(
      request({
        method: "POST",
        body: {
          email: "host@tablehouse.test",
          password: "a-long-enough-password",
          role: "HOST",
        },
      }),
      response,
    );
    expect(mocks.createAdminStaff).toHaveBeenCalledWith({
      email: "host@tablehouse.test",
      password: "a-long-enough-password",
      role: "HOST",
    });
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: row });
  });

  it("updates a role and maps last-owner protection to 409", async () => {
    mocks.updateAdminStaff.mockRejectedValue(
      new ServiceError("LAST_OWNER", "Нельзя понизить последнего владельца", 409),
    );

    const response = createResponse();
    await staffMemberHandler(
      request({
        method: "PATCH",
        query: { id: staffId },
        body: { role: "MANAGER" },
      }),
      response,
    );

    expect(mocks.updateAdminStaff).toHaveBeenCalledWith(staffId, {
      role: "MANAGER",
    });
    expect(response.status).toHaveBeenCalledWith(409);
    expect(response.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: "LAST_OWNER",
        message: "Нельзя понизить последнего владельца",
      },
    });
  });

  it("validates the id and the update payload", async () => {
    const badIdResponse = createResponse();
    await staffMemberHandler(
      request({ method: "PATCH", query: { id: "not-a-uuid" }, body: { role: "HOST" } }),
      badIdResponse,
    );
    expect(badIdResponse.status).toHaveBeenCalledWith(400);

    const emptyBodyResponse = createResponse();
    await staffMemberHandler(
      request({ method: "PATCH", query: { id: staffId }, body: {} }),
      emptyBodyResponse,
    );
    expect(emptyBodyResponse.status).toHaveBeenCalledWith(400);
    expect(mocks.updateAdminStaff).not.toHaveBeenCalled();
  });

  it("updates a password for an owner", async () => {
    mocks.updateAdminStaffPassword.mockResolvedValue({ id: staffId });
    const response = createResponse();

    await staffPasswordHandler(
      request({
        method: "PATCH",
        query: { id: staffId },
        body: { password: "another-long-password" },
      }),
      response,
    );

    expect(mocks.updateAdminStaffPassword).toHaveBeenCalledWith(
      staffId,
      "another-long-password",
    );
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { id: staffId },
    });
  });

  it("rejects unsupported methods", async () => {
    const listResponse = createResponse();
    await staffHandler(request({ method: "DELETE", query: {} }), listResponse);
    expect(listResponse.status).toHaveBeenCalledWith(405);

    const memberResponse = createResponse();
    await staffMemberHandler(
      request({ method: "GET", query: { id: staffId } }),
      memberResponse,
    );
    expect(memberResponse.status).toHaveBeenCalledWith(405);
  });
});
