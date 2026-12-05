import type { GetServerSidePropsContext } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSideProps } from "@/pages/admin/login";

const sessionMocks = vi.hoisted(() => ({
  getCurrentStaffUser: vi.fn(),
  isDemoLoginAvailable: vi.fn(() => false),
}));

vi.mock("@/server/auth/session", () => ({
  getCurrentStaffUser: sessionMocks.getCurrentStaffUser,
}));
vi.mock("@/server/auth/demo", () => ({
  isDemoLoginAvailable: sessionMocks.isDemoLoginAvailable,
}));

function createContext(returnTo?: string): GetServerSidePropsContext {
  return {
    req: {},
    res: {},
    query: returnTo === undefined ? {} : { returnTo },
    resolvedUrl: "/admin/login",
    params: undefined,
    preview: false,
    previewData: undefined,
    locale: undefined,
    locales: undefined,
    defaultLocale: undefined,
  } as unknown as GetServerSidePropsContext;
}

describe("admin login page session redirects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionMocks.isDemoLoginAvailable.mockReturnValue(false);
  });

  it("keeps the login page for anonymous visitors and preserves a safe return path", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(null);

    await expect(
      getServerSideProps(createContext("/admin/reservations?status=PENDING")),
    ).resolves.toEqual({
      props: {
        redirectTo: "/admin/reservations?status=PENDING",
        demoLoginAvailable: false,
      },
    });
  });

  it("exposes the demo shortcut only when the server confirms demo mode", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(null);
    sessionMocks.isDemoLoginAvailable.mockReturnValue(true);

    await expect(getServerSideProps(createContext())).resolves.toEqual({
      props: { redirectTo: "/admin", demoLoginAvailable: true },
    });
  });

  it("redirects an authenticated employee away from login", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue({
      id: "staff-1",
      email: "manager@tablehouse.test",
    });

    await expect(
      getServerSideProps(createContext("/admin/reservations")),
    ).resolves.toEqual({
      redirect: { destination: "/admin/reservations", permanent: false },
    });
  });

  it("does not redirect to an external URL", async () => {
    sessionMocks.getCurrentStaffUser.mockResolvedValue(null);

    await expect(
      getServerSideProps(createContext("https://attacker.example")),
    ).resolves.toEqual({
      props: { redirectTo: "/admin", demoLoginAvailable: false },
    });
  });
});
