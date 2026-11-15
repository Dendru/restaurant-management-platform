import { describe, expect, it } from "vitest";
import {
  adminLoginRedirectUrl,
  isAdminApiRequestUrl,
} from "@/lib/session-expiry";

describe("expired session handling", () => {
  it("detects admin API requests only", () => {
    expect(isAdminApiRequestUrl("/admin/dashboard")).toBe(true);
    expect(isAdminApiRequestUrl("/admin/reservations/123/status")).toBe(true);
    expect(isAdminApiRequestUrl("/admin")).toBe(true);
    expect(
      isAdminApiRequestUrl("https://tablehouse.test/admin/settings"),
    ).toBe(true);
    expect(isAdminApiRequestUrl("/availability")).toBe(false);
    expect(isAdminApiRequestUrl("/reservations")).toBe(false);
    expect(isAdminApiRequestUrl("/auth/me")).toBe(false);
    expect(isAdminApiRequestUrl(undefined)).toBe(false);
  });

  it("redirects admin pages to login and preserves returnTo", () => {
    expect(adminLoginRedirectUrl("/admin/floor", "?zone=1")).toBe(
      "/admin/login?returnTo=%2Fadmin%2Ffloor%3Fzone%3D1",
    );
    expect(adminLoginRedirectUrl("/admin")).toBe(
      "/admin/login?returnTo=%2Fadmin",
    );
  });

  it("never redirects the login page itself", () => {
    expect(adminLoginRedirectUrl("/admin/login")).toBeNull();
    expect(adminLoginRedirectUrl("/admin/login", "?returnTo=%2Fadmin")).toBeNull();
    expect(adminLoginRedirectUrl("/admin/login/")).toBeNull();
  });

  it("does not redirect public pages", () => {
    expect(adminLoginRedirectUrl("/")).toBeNull();
    expect(adminLoginRedirectUrl("/reservations/new")).toBeNull();
    expect(adminLoginRedirectUrl("/administrator")).toBeNull();
  });
});
