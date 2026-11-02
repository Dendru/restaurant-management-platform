import { getIronSession, type IronSession } from "iron-session";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getStaffIdentityById,
  type StaffIdentity,
} from "@/server/services/auth";

export interface StaffSession {
  staffUserId?: string;
}

const SESSION_TTL_SECONDS = 8 * 60 * 60;

function getSessionOptions() {
  const password = process.env.SESSION_SECRET;

  if (!password || password.length < 32) {
    throw new Error(
      "SESSION_SECRET must be configured with at least 32 characters.",
    );
  }

  return {
    password,
    cookieName: "tablehouse_staff_session",
    ttl: SESSION_TTL_SECONDS,
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    },
  };
}

export function getStaffSession(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<IronSession<StaffSession>> {
  return getIronSession<StaffSession>(request, response, getSessionOptions());
}

export async function getCurrentStaffUser(
  request: IncomingMessage,
  response: ServerResponse,
  database: Pick<PrismaClient, "staffUser"> = prisma,
): Promise<StaffIdentity | null> {
  const session = await getStaffSession(request, response);
  const staffUserId = session.staffUserId;

  if (!staffUserId) {
    return null;
  }

  const staff = await getStaffIdentityById(staffUserId, database);

  if (!staff) {
    session.destroy();
    return null;
  }

  return staff;
}
