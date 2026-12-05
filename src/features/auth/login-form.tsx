import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/router";
import { useForm } from "react-hook-form";
import { loginSchema, type LoginCredentials } from "@/schemas/auth";
import { loginAsDemo, loginStaff } from "@/services/auth";
import { ApiRequestError } from "@/types/api";

interface LoginFormProps {
  redirectTo: string;
  /** True only when the server confirms a valid demo deployment. */
  demoLoginAvailable?: boolean;
}

function getLoginError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) {
    return "Не удалось выполнить вход. Попробуйте ещё раз.";
  }

  if (error.status === 401) return "Email или пароль указаны неверно.";
  if (error.status === 429) return "Слишком много попыток. Попробуйте позже.";
  if (error.status === 0)
    return "Не удалось связаться с сервером. Проверьте подключение.";
  return "Сервис временно недоступен. Попробуйте позже.";
}

function getDemoLoginError(error: unknown): string {
  if (!(error instanceof ApiRequestError)) {
    return "Не удалось открыть демо. Попробуйте ещё раз.";
  }

  if (error.status === 429) return "Слишком много попыток. Попробуйте позже.";
  if (error.status === 0)
    return "Не удалось связаться с сервером. Проверьте подключение.";
  if (error.status === 404)
    return "Демо-вход сейчас недоступен. Войдите с рабочей учётной записью.";
  return "Не удалось открыть демо. Попробуйте ещё раз.";
}

export function LoginForm({
  redirectTo,
  demoLoginAvailable = false,
}: LoginFormProps) {
  const router = useRouter();
  const form = useForm<LoginCredentials>({
    resolver: zodResolver(loginSchema),
    mode: "onBlur",
    defaultValues: { email: "", password: "" },
  });
  const mutation = useMutation({
    mutationFn: loginStaff,
    onSuccess: async () => {
      await router.replace(redirectTo);
    },
  });
  const demoMutation = useMutation({
    mutationFn: loginAsDemo,
    onSuccess: async () => {
      await router.replace(redirectTo);
    },
  });

  const submit = form.handleSubmit((credentials) => {
    demoMutation.reset();
    mutation.mutate(credentials);
  });

  const startDemoLogin = () => {
    mutation.reset();
    demoMutation.mutate();
  };

  return (
    <form className="space-y-5" onSubmit={submit} noValidate>
      <div>
        <label className="field-label" htmlFor="staff-email">
          Рабочий email
        </label>
        <input
          id="staff-email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          className="field-control"
          aria-invalid={Boolean(form.formState.errors.email)}
          {...form.register("email")}
        />
        {form.formState.errors.email && (
          <p className="mt-1.5 text-sm text-red-700" role="alert">
            {form.formState.errors.email.message}
          </p>
        )}
      </div>

      <div>
        <label className="field-label" htmlFor="staff-password">
          Пароль
        </label>
        <input
          id="staff-password"
          type="password"
          autoComplete="current-password"
          className="field-control"
          aria-invalid={Boolean(form.formState.errors.password)}
          {...form.register("password")}
        />
        {form.formState.errors.password && (
          <p className="mt-1.5 text-sm text-red-700" role="alert">
            {form.formState.errors.password.message}
          </p>
        )}
      </div>

      {mutation.isError && (
        <p className="notice notice-error" role="alert">
          {getLoginError(mutation.error)}
        </p>
      )}

      <button
        className="button-primary w-full"
        type="submit"
        disabled={
          form.formState.isSubmitting ||
          mutation.isPending ||
          demoMutation.isPending
        }
      >
        {mutation.isPending ? "Входим…" : "Войти"}
      </button>

      {demoLoginAvailable && (
        <div className="space-y-3 border-t border-border pt-5">
          <button
            className="button-secondary w-full"
            type="button"
            disabled={demoMutation.isPending || mutation.isPending}
            onClick={startDemoLogin}
          >
            {demoMutation.isPending ? "Открываем демо…" : "Войти как демо"}
          </button>
          <p className="text-center text-xs leading-5 text-secondary">
            Демо-режим доступен только для просмотра: данные изменить нельзя.
          </p>
        </div>
      )}

      {demoMutation.isError && (
        <p className="notice notice-error" role="alert">
          {getDemoLoginError(demoMutation.error)}
        </p>
      )}
    </form>
  );
}
