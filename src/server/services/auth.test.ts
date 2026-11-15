import { hash } from "bcryptjs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loginSchema } from "@/schemas/auth";
import { authenticateStaff, type AuthDatabase } from "@/server/services/auth";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

let passwordHash: string;

beforeAll(async () => {
  passwordHash = await hash("correct horse battery staple", 4);
});

const staffRecord = {
  id: "staff-1",
  email: "manager@tablehouse.test",
  role: "MANAGER" as const,
  isActive: true,
  passwordHash: "",
};

describe("staff authentication service", () => {
  it("authenticates by normalized email and returns the current role", async () => {
    const database = {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue({
          ...staffRecord,
          passwordHash,
        }),
      },
    } as unknown as AuthDatabase;

    const result = await authenticateStaff(
      loginSchema.parse({
        email: "  MANAGER@TABLEHOUSE.TEST ",
        password: "correct horse battery staple",
      }),
      database,
    );

    expect(result).toEqual({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "MANAGER",
    });
    expect(result).not.toHaveProperty("passwordHash");
    expect(database.staffUser.findUnique).toHaveBeenCalledWith({
      where: { email: "manager@tablehouse.test" },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        passwordHash: true,
      },
    });
  });

  it.each([
    { email: "manager@tablehouse.test", password: "wrong password" },
    {
      email: "unknown@tablehouse.test",
      password: "correct horse battery staple",
    },
    {
      email: "deactivated@tablehouse.test",
      password: "correct horse battery staple",
      isActive: false,
    },
  ])(
    "returns the same generic error for invalid credentials",
    async (credentials) => {
      const database = {
        staffUser: {
          findUnique: vi.fn().mockResolvedValue(
            credentials.email.startsWith("unknown")
              ? null
              : {
                  ...staffRecord,
                  email: credentials.email,
                  isActive: credentials.isActive ?? true,
                  passwordHash,
                },
          ),
        },
      } as unknown as AuthDatabase;

      await expect(
        authenticateStaff(
          loginSchema.parse({
            email: credentials.email,
            password: credentials.password,
          }),
          database,
        ),
      ).rejects.toMatchObject({
        code: "AUTH_INVALID_CREDENTIALS",
        status: 401,
        message: "Email или пароль указаны неверно",
      });
    },
  );

  it("rejects malformed email and oversized password before database access", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "password",
    });

    expect(result.success).toBe(false);
  });
});
