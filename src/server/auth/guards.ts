import type { GetServerSidePropsContext } from "next";
import type { NextApiHandler, NextApiRequest, NextApiResponse } from "next";
import { sendServiceError, type ApiError } from "@/lib/api-response";
import { getCurrentStaffUser } from "@/server/auth/session";
import { isSameOriginRequest } from "@/server/auth/same-origin";
import type { StaffIdentity } from "@/server/services/auth";
import { ServiceError } from "@/server/services/errors";

const REDIRECT_ORIGIN = "https://tablehouse.invalid";

export function safeAdminRedirect(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/admin";
  }

  try {
    const target = new URL(value, REDIRECT_ORIGIN);
    const isAdminPath =
      target.pathname === "/admin" || target.pathname.startsWith("/admin/");

    if (
      target.origin !== REDIRECT_ORIGIN ||
      !isAdminPath ||
      target.pathname === "/admin/login"
    ) {
      return "/admin";
    }

    return `${target.pathname}${target.search}`;
  } catch {
    return "/admin";
  }
}

export type AdminPageAccess =
  | { authorized: true; staffUser: StaffIdentity }
  | { authorized: false; destination: string };

export async function requireAdminPage(
  context: GetServerSidePropsContext,
): Promise<AdminPageAccess> {
  const staffUser = await getCurrentStaffUser(context.req, context.res);

  if (staffUser) {
    return { authorized: true, staffUser };
  }

  const destination = safeAdminRedirect(context.resolvedUrl);
  return {
    authorized: false,
    destination: `/admin/login?returnTo=${encodeURIComponent(destination)}`,
  };
}

export type AdminApiHandler = (
  request: NextApiRequest,
  response: NextApiResponse,
  staffUser: StaffIdentity,
) => void | Promise<void>;

export function withAdminApiAuth(
  handler: AdminApiHandler,
): NextApiHandler<ApiError | unknown> {
  return async (request, response) => {
    const isReadOnlyMethod = ["GET", "HEAD", "OPTIONS"].includes(
      request.method ?? "",
    );

    if (!isReadOnlyMethod && !isSameOriginRequest(request)) {
      return sendServiceError(
        response,
        new ServiceError(
          "CSRF_REJECTED",
          "Источник запроса не прошёл проверку",
          403,
        ),
      );
    }

    try {
      const staffUser = await getCurrentStaffUser(request, response);

      if (!staffUser) {
        return sendServiceError(
          response,
          new ServiceError("AUTH_REQUIRED", "Требуется вход сотрудника", 401),
        );
      }

      return await handler(request, response, staffUser);
    } catch (error) {
      return sendServiceError(response, error);
    }
  };
}
