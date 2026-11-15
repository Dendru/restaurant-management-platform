import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api-client";
import { ApiRequestError } from "@/types/api";

const mocks = vi.hoisted(() => ({ redirectToAdminLogin: vi.fn() }));

vi.mock("@/lib/session-expiry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/session-expiry")>();
  return { ...actual, redirectToAdminLogin: mocks.redirectToAdminLogin };
});

const originalAdapter = apiClient.defaults.adapter;

function failWithUnauthorized() {
  apiClient.defaults.adapter = async (config) => {
    const requestConfig = config as InternalAxiosRequestConfig;

    throw new AxiosError(
      "Request failed with status code 401",
      "ERR_BAD_REQUEST",
      requestConfig,
      undefined,
      {
        status: 401,
        statusText: "Unauthorized",
        headers: {},
        config: requestConfig,
        data: {
          success: false,
          error: {
            code: "AUTH_REQUIRED",
            message: "Требуется вход сотрудника",
          },
        },
      },
    );
  };
}

describe("api client session expiry", () => {
  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    mocks.redirectToAdminLogin.mockClear();
  });

  it("redirects to the login page when an admin request returns 401", async () => {
    failWithUnauthorized();

    await expect(apiClient.get("/admin/dashboard")).rejects.toBeInstanceOf(
      ApiRequestError,
    );
    expect(mocks.redirectToAdminLogin).toHaveBeenCalledOnce();
  });

  it("does not redirect for failed public requests", async () => {
    failWithUnauthorized();

    await expect(
      apiClient.post("/auth/login", {
        email: "manager@tablehouse.test",
        password: "wrong",
      }),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(mocks.redirectToAdminLogin).not.toHaveBeenCalled();
  });
});
