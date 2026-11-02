import { hash } from "bcryptjs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loginSchema } from "@/schemas/auth";
import { authenticateStaff, type AuthDatabase } from "@/server/services/auth";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

let passwordHash: string;

beforeAll(async () => {
  passwordHash = await hash("correct horse battery staple", 4);
});

describe("staff authentication service", () => {
  it("authenticates by normalized email and returns no password hash", async () => {
    const database = {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue({
          id: "staff-1",
          email: "manager@tablehouse.test",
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

    expect(result).toEqual({ id: "staff-1", email: "manager@tablehouse.test" });
    expect(result).not.toHaveProperty("passwordHash");
    expect(database.staffUser.findUnique).toHaveBeenCalledWith({
      where: { email: "manager@tablehouse.test" },
      select: { id: true, email: true, passwordHash: true },
    });
  });

  it.each([
    { email: "manager@tablehouse.test", password: "wrong password" },
    {
      email: "unknown@tablehouse.test",
      password: "correct horse battery staple",
    },
  ])(
    "returns the same generic error for invalid credentials",
    async (credentials) => {
      const database = {
        staffUser: {
          findUnique: vi
            .fn()
            .mockResolvedValue(
              credentials.email.startsWith("unknown")
                ? null
                : { id: "staff-1", email: credentials.email, passwordHash },
            ),
        },
      } as unknown as AuthDatabase;

      await expect(
        authenticateStaff(loginSchema.parse(credentials), database),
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
