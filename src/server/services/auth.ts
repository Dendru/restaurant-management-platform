import { compare, hash } from "bcryptjs";
import type { PrismaClient } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { LoginCredentials } from "@/schemas/auth";
import { ServiceError } from "@/server/services/errors";

export interface StaffIdentity {
  id: string;
  email: string;
}

export type AuthDatabase = Pick<PrismaClient, "staffUser">;

const dummyPasswordHash = hash("tablehouse-invalid-user-password", 12);

export async function authenticateStaff(
  credentials: LoginCredentials,
  database: AuthDatabase = prisma,
): Promise<StaffIdentity> {
  const staff = await database.staffUser.findUnique({
    where: { email: credentials.email },
    select: { id: true, email: true, passwordHash: true },
  });
  const passwordHash = staff?.passwordHash ?? (await dummyPasswordHash);
  const passwordMatches = await compare(credentials.password, passwordHash);

  if (!staff || !passwordMatches) {
    throw new ServiceError(
      "AUTH_INVALID_CREDENTIALS",
      "Email или пароль указаны неверно",
      401,
    );
  }

  return { id: staff.id, email: staff.email };
}

export async function getStaffIdentityById(
  id: string,
  database: AuthDatabase = prisma,
): Promise<StaffIdentity | null> {
  return database.staffUser.findUnique({
    where: { id },
    select: { id: true, email: true },
  });
}
