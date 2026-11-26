import { compare, hash } from "bcryptjs";
import type { PrismaClient } from "@/generated/prisma/client";
import type { StaffRole } from "@/lib/staff-roles";
import { prisma } from "@/lib/prisma";
import type { LoginCredentials } from "@/schemas/auth";
import { assertDemoModeReady } from "@/server/auth/demo";
import { ServiceError } from "@/server/services/errors";

export interface StaffIdentity {
  id: string;
  email: string;
  role: StaffRole;
  /**
   * True for the public demonstration account. Restrictions are enforced by
   * the server on every request; the client flag only drives read-only UI.
   */
  isDemo: boolean;
}

export type AuthDatabase = Pick<PrismaClient, "staffUser">;

const dummyPasswordHash = hash("tablehouse-invalid-user-password", 12);

function invalidCredentialsError(): ServiceError {
  return new ServiceError(
    "AUTH_INVALID_CREDENTIALS",
    "Email или пароль указаны неверно",
    401,
  );
}

/**
 * Demo credentials are rejected unless the deployment explicitly enables demo
 * mode and points at the configured demo database. This keeps a demo flag left
 * in a copied database from becoming a normal login on another environment.
 */
function assertDemoLoginAllowed(staff: { isDemo: boolean }): void {
  if (!staff.isDemo) return;

  try {
    assertDemoModeReady();
  } catch {
    console.error(
      "Demo login rejected: demo mode configuration is not valid.",
    );
    throw invalidCredentialsError();
  }
}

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
      isDemo: true,
      passwordHash: true,
    },
  });
  const passwordHash = staff?.passwordHash ?? (await dummyPasswordHash);
  const passwordMatches = await compare(credentials.password, passwordHash);

  // Deactivated employees receive exactly the same generic response as wrong
  // credentials so the endpoint does not reveal account state.
  if (!staff || !staff.isActive || !passwordMatches) {
    throw invalidCredentialsError();
  }

  assertDemoLoginAllowed(staff);

  return {
    id: staff.id,
    email: staff.email,
    role: staff.role,
    isDemo: staff.isDemo,
  };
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
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      isDemo: true,
    },
  });

  if (!staff || !staff.isActive) {
    return null;
  }

  // A demo session must stop working immediately if demo mode is disabled or
  // the database no longer matches the configured demo database.
  if (staff.isDemo) {
    try {
      assertDemoModeReady();
    } catch {
      return null;
    }
  }

  return {
    id: staff.id,
    email: staff.email,
    role: staff.role,
    isDemo: staff.isDemo,
  };
}
