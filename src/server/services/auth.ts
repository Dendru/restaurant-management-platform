import { compare, hash } from "bcryptjs";
import type { PrismaClient } from "@/generated/prisma/client";
import type { StaffRole } from "@/lib/staff-roles";
import { prisma } from "@/lib/prisma";
import type { LoginCredentials } from "@/schemas/auth";
import { ServiceError } from "@/server/services/errors";

export interface StaffIdentity {
  id: string;
  email: string;
  role: StaffRole;
}

export type AuthDatabase = Pick<PrismaClient, "staffUser">;

const dummyPasswordHash = hash("tablehouse-invalid-user-password", 12);

export async function authenticateStaff(
  credentials: LoginCredentials,
  database: AuthDatabase = prisma,
): Promise<StaffIdentity> {
  const staff = await database.staffUser.findUnique({
    where: { email: credentials.email },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      passwordHash: true,
    },
  });
  const passwordHash = staff?.passwordHash ?? (await dummyPasswordHash);
  const passwordMatches = await compare(credentials.password, passwordHash);

  // Deactivated employees receive exactly the same generic response as wrong
  // credentials so the endpoint does not reveal account state.
  if (!staff || !staff.isActive || !passwordMatches) {
    throw new ServiceError(
      "AUTH_INVALID_CREDENTIALS",
      "Email или пароль указаны неверно",
      401,
    );
  }

  return { id: staff.id, email: staff.email, role: staff.role };
}

/**
 * Reads the current role and status from the database on every request. The
 * session cookie only stores the staff id, so a role change or deactivation
 * takes effect immediately instead of trusting stale session data.
 */
export async function getStaffIdentityById(
  id: string,
  database: AuthDatabase = prisma,
): Promise<StaffIdentity | null> {
  const staff = await database.staffUser.findUnique({
    where: { id },
    select: { id: true, email: true, role: true, isActive: true },
  });

  if (!staff || !staff.isActive) {
    return null;
  }

  return { id: staff.id, email: staff.email, role: staff.role };
}
