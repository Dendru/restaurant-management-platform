import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/router";
import type { ReactNode } from "react";
import { logoutStaff } from "@/services/auth";
import type { AuthenticatedStaff } from "@/services/auth";

interface AdminShellProps {
  staffUser: AuthenticatedStaff;
  active: "dashboard" | "reservations" | "floor" | "settings";
  children: ReactNode;
}

export function AdminShell({ staffUser, active, children }: AdminShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const logoutMutation = useMutation({
    mutationFn: logoutStaff,
    onSuccess: async () => {
      queryClient.clear();
      await router.replace("/admin/login");
    },
  });

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4 sm:px-8 lg:px-12">
          <Link
            href="/admin"
            className="flex items-center gap-3"
            aria-label="Tablehouse admin home"
          >
            <span
              className="flex size-9 items-center justify-center bg-primary font-serif text-lg text-white"
              aria-hidden="true"
            >
              T
            </span>
            <span className="font-serif text-xl">Tablehouse</span>
          </Link>

          <nav
            className="order-3 flex w-full items-center gap-5 sm:order-2 sm:w-auto"
            aria-label="Административная навигация"
          >
            <Link
              href="/admin"
              aria-current={active === "dashboard" ? "page" : undefined}
              className={`admin-nav-link ${active === "dashboard" ? "admin-nav-link-active" : ""}`}
            >
              Обзор
            </Link>
            <Link
              href="/admin/reservations"
              aria-current={active === "reservations" ? "page" : undefined}
              className={`admin-nav-link ${active === "reservations" ? "admin-nav-link-active" : ""}`}
            >
              Бронирования
            </Link>
            <Link
              href="/admin/floor"
              aria-current={active === "floor" ? "page" : undefined}
              className={`admin-nav-link ${active === "floor" ? "admin-nav-link-active" : ""}`}
            >
              Зал и столы
            </Link>
            <Link
              href="/admin/settings"
              aria-current={active === "settings" ? "page" : undefined}
              className={`admin-nav-link ${active === "settings" ? "admin-nav-link-active" : ""}`}
            >
              Настройки
            </Link>
          </nav>

          <div className="order-2 flex items-center gap-3 sm:order-3">
            <span className="hidden max-w-52 truncate text-sm text-secondary md:block">
              {staffUser.email}
            </span>
            <button
              className="button-secondary min-h-9 px-3 py-1.5 text-xs"
              type="button"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
            >
              {logoutMutation.isPending ? "Выходим…" : "Выйти"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10 lg:px-12">
        {logoutMutation.isError && (
          <p
            className="mb-5 border-l-2 border-red-700 bg-red-50 px-4 py-3 text-sm text-red-800"
            role="alert"
          >
            Не удалось завершить сеанс. Повторите попытку.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
