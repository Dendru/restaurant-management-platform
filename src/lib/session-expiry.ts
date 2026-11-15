/**
 * Client-side handling for an expired staff session.
 *
 * Admin API calls return 401 when the signed session cookie is gone or no
 * longer resolves to an employee. The Axios interceptor reports that through
 * `redirectToAdminLogin`; the redirect is a full navigation so all in-flight
 * requests and cached admin data are discarded together.
 *
 * The guard is intentionally narrow:
 * - only admin API requests trigger it (public pages/API are untouched);
 * - `/admin/login` itself never triggers it (no redirect loop);
 * - concurrent 401 responses trigger at most one navigation.
 */

const ADMIN_PREFIX = "/admin";

function normalizePathname(pathname: string): string {
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return trimmed.length > 0 ? trimmed : "/";
}

export function isAdminApiRequestUrl(url: string | undefined): boolean {
  if (!url) return false;

  let path: string;
  try {
    path = normalizePathname(new URL(url, "https://tablehouse.invalid").pathname);
  } catch {
    return false;
  }

  return path === ADMIN_PREFIX || path.startsWith(`${ADMIN_PREFIX}/`);
}

export function adminLoginRedirectUrl(
  pathname: string,
  search = "",
): string | null {
  const normalized = normalizePathname(pathname);

  if (normalized === `${ADMIN_PREFIX}/login`) return null;

  const isAdminPage =
    normalized === ADMIN_PREFIX || normalized.startsWith(`${ADMIN_PREFIX}/`);

  if (!isAdminPage) return null;

  return `${ADMIN_PREFIX}/login?returnTo=${encodeURIComponent(`${normalized}${search}`)}`;
}

let redirecting = false;

export function redirectToAdminLogin(): boolean {
  if (typeof window === "undefined" || redirecting) return false;

  const target = adminLoginRedirectUrl(
    window.location.pathname,
    window.location.search,
  );

  if (!target) return false;

  redirecting = true;
  window.location.assign(target);
  return true;
}
