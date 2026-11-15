import type { NextApiRequest, NextApiResponse } from "next";
import { prisma } from "@/lib/prisma";

export interface HealthResponse {
  status: "ok" | "unavailable";
  checks: {
    database: "ok" | "unavailable" | "unknown";
  };
}

/**
 * Minimal liveness/readiness endpoint.
 *
 * It only reports whether PostgreSQL answers a trivial query. Connection
 * strings, driver errors, SQL statements and environment values are
 * deliberately never included in the response.
 */
export default async function handler(
  request: NextApiRequest,
  response: NextApiResponse<HealthResponse>,
) {
  response.setHeader("Cache-Control", "no-store, private");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({
      status: "unavailable",
      checks: { database: "unknown" },
    });
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    console.error("Health check failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return response.status(503).json({
      status: "unavailable",
      checks: { database: "unavailable" },
    });
  }

  return response.status(200).json({
    status: "ok",
    checks: { database: "ok" },
  });
}
