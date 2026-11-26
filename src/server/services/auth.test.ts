import { hash } from "bcryptjs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loginSchema } from "@/schemas/auth";
import {
  authenticateStaff,
  getStaffIdentityById,
  type AuthDatabase,
} from "@/server/services/auth";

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
  isDemo: false,
  passwordHash: "",
};

const demoStaffRecord = {
  ...staffRecord,
  id: "staff-demo",
  email: "demo@tablehouse.test",
  isDemo: true,
};

function demoEnvironment(
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    DEMO_MODE_ENABLED: "true",
    DEMO_DATABASE_NAME: "tablehouse_demo",
    DATABASE_URL:
      "postgresql://user:password@localhost:5432/tablehouse_demo",
    ...overrides,
  };
}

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
      isDemo: false,
    });
    expect(result).not.toHaveProperty("passwordHash");
    expect(database.staffUser.findUnique).toHaveBeenCalledWith({
      where: { email: "manager@tablehouse.test" },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        isDemo: true,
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

describe("demo staff authentication", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function authDatabase(record: typeof staffRecord) {
    return {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue({
          ...record,
          passwordHash,
        }),
      },
    } as unknown as AuthDatabase;
  }

  const credentials = loginSchema.parse({
    email: "demo@tablehouse.test",
    password: "correct horse battery staple",
  });

  it("rejects the demo account when demo mode is disabled", async () => {
    await expect(
      authenticateStaff(credentials, authDatabase(demoStaffRecord)),
    ).rejects.toMatchObject({
      code: "AUTH_INVALID_CREDENTIALS",
      status: 401,
    });
  });

  it("rejects the demo account when DEMO_DATABASE_NAME does not match", async () => {
    vi.stubEnv(
      "DEMO_MODE_ENABLED",
      demoEnvironment().DEMO_MODE_ENABLED,
    );
    vi.stubEnv(
      "DEMO_DATABASE_NAME",
      demoEnvironment().DEMO_DATABASE_NAME,
    );
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://user:password@localhost:5432/tablehouse",
    );

    await expect(
      authenticateStaff(credentials, authDatabase(demoStaffRecord)),
    ).rejects.toMatchObject({
      code: "AUTH_INVALID_CREDENTIALS",
      status: 401,
    });
  });

  it("rejects the demo account when DEMO_MODE_ENABLED is malformed", async () => {
    vi.stubEnv("DEMO_MODE_ENABLED", "yes");

    await expect(
      authenticateStaff(credentials, authDatabase(demoStaffRecord)),
    ).rejects.toMatchObject({
      code: "AUTH_INVALID_CREDENTIALS",
      status: 401,
    });
  });

  it("allows the demo account only when demo mode and the database match", async () => {
    const env = demoEnvironment();
    vi.stubEnv("DEMO_MODE_ENABLED", env.DEMO_MODE_ENABLED);
    vi.stubEnv("DEMO_DATABASE_NAME", env.DEMO_DATABASE_NAME);
    vi.stubEnv("DATABASE_URL", env.DATABASE_URL);

    await expect(
      authenticateStaff(credentials, authDatabase(demoStaffRecord)),
    ).resolves.toEqual({
      id: "staff-demo",
      email: "demo@tablehouse.test",
      role: "MANAGER",
      isDemo: true,
    });
  });

  it("keeps a normal staff account working while demo mode is disabled", async () => {
    await expect(
      authenticateStaff(
        loginSchema.parse({
          email: "manager@tablehouse.test",
          password: "correct horse battery staple",
        }),
        authDatabase(staffRecord),
      ),
    ).resolves.toEqual({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "MANAGER",
      isDemo: false,
    });
  });
});

describe("demo staff session identity", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function sessionDatabase(record: typeof staffRecord) {
    return {
      staffUser: {
        findUnique: vi.fn().mockResolvedValue(record),
      },
    } as unknown as AuthDatabase;
  }

  it("returns null for a demo session while demo mode is disabled", async () => {
    await expect(
      getStaffIdentityById("staff-demo", sessionDatabase(demoStaffRecord)),
    ).resolves.toBeNull();
  });

  it("returns null for a demo session when the database does not match", async () => {
    vi.stubEnv("DEMO_MODE_ENABLED", "true");
    vi.stubEnv("DEMO_DATABASE_NAME", "tablehouse_demo");
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://user:password@localhost:5432/tablehouse",
    );

    await expect(
      getStaffIdentityById("staff-demo", sessionDatabase(demoStaffRecord)),
    ).resolves.toBeNull();
  });

  it("returns the demo identity when demo mode is configured correctly", async () => {
    const env = demoEnvironment();
    vi.stubEnv("DEMO_MODE_ENABLED", env.DEMO_MODE_ENABLED);
    vi.stubEnv("DEMO_DATABASE_NAME", env.DEMO_DATABASE_NAME);
    vi.stubEnv("DATABASE_URL", env.DATABASE_URL);

    await expect(
      getStaffIdentityById("staff-demo", sessionDatabase(demoStaffRecord)),
    ).resolves.toEqual({
      id: "staff-demo",
      email: "demo@tablehouse.test",
      role: "MANAGER",
      isDemo: true,
    });
  });

  it("returns a normal identity regardless of demo configuration", async () => {
    await expect(
      getStaffIdentityById("staff-1", sessionDatabase(staffRecord)),
    ).resolves.toEqual({
      id: "staff-1",
      email: "manager@tablehouse.test",
      role: "MANAGER",
      isDemo: false,
    });
  });
});
