import type { NextApiRequest, NextApiResponse } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import healthHandler from "@/pages/api/health";

const prismaMocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: prismaMocks.queryRaw },
}));

function createResponse() {
  const response = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response as unknown as NextApiResponse;
}

function createRequest(method = "GET") {
  return { method } as unknown as NextApiRequest;
}

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMocks.queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  });

  it("reports a healthy database", async () => {
    const response = createResponse();

    await healthHandler(createRequest(), response);

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      status: "ok",
      checks: { database: "ok" },
    });
    expect(response.setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "no-store, private",
    );
  });

  it("returns 503 when PostgreSQL is unavailable without leaking details", async () => {
    prismaMocks.queryRaw.mockRejectedValue(
      new Error("password authentication failed for user tablehouse"),
    );
    const response = createResponse();

    await healthHandler(createRequest(), response);

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith({
      status: "unavailable",
      checks: { database: "unavailable" },
    });
    expect(JSON.stringify(vi.mocked(response.json).mock.calls)).not.toContain(
      "password authentication failed",
    );
  });

  it("rejects unsupported methods", async () => {
    const response = createResponse();

    await healthHandler(createRequest("POST"), response);

    expect(response.status).toHaveBeenCalledWith(405);
    expect(response.setHeader).toHaveBeenCalledWith("Allow", "GET");
    expect(prismaMocks.queryRaw).not.toHaveBeenCalled();
  });
});
