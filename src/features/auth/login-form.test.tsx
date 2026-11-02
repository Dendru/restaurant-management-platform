import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/features/auth/login-form";
import { ApiRequestError } from "@/types/api";

const mocks = vi.hoisted(() => ({
  loginStaff: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/services/auth", () => ({ loginStaff: mocks.loginStaff }));
vi.mock("next/router", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LoginForm redirectTo="/admin/reservations" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loginStaff.mockResolvedValue({
    id: "staff-1",
    email: "manager@tablehouse.test",
  });
});

afterEach(() => cleanup());

describe("staff login form", () => {
  it("validates email and password before requesting login", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText("Рабочий email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(
      await screen.findByText("Введите корректный email"),
    ).toBeInTheDocument();
    expect(screen.getByText("Введите пароль")).toBeInTheDocument();
    expect(mocks.loginStaff).not.toHaveBeenCalled();
  });

  it("sends credentials and returns to the validated admin path on success", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(
      screen.getByLabelText("Рабочий email"),
      " MANAGER@TABLEHOUSE.TEST ",
    );
    await user.type(screen.getByLabelText("Пароль"), "valid-staff-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(
      await screen.findByRole("button", { name: "Войти" }),
    ).toBeInTheDocument();
    expect(mocks.loginStaff.mock.calls[0][0]).toEqual({
      email: "manager@tablehouse.test",
      password: "valid-staff-password",
    });
    expect(mocks.replace).toHaveBeenCalledWith("/admin/reservations");
  });

  it("shows a generic message for invalid credentials", async () => {
    const user = userEvent.setup();
    mocks.loginStaff.mockRejectedValue(
      new ApiRequestError(
        401,
        "AUTH_INVALID_CREDENTIALS",
        "Email или пароль указаны неверно",
      ),
    );
    renderForm();
    await user.type(
      screen.getByLabelText("Рабочий email"),
      "unknown@tablehouse.test",
    );
    await user.type(screen.getByLabelText("Пароль"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Email или пароль указаны неверно.",
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("shows a retry-later message when the server rate limits login", async () => {
    const user = userEvent.setup();
    mocks.loginStaff.mockRejectedValue(
      new ApiRequestError(429, "AUTH_RATE_LIMITED", "Слишком много попыток"),
    );
    renderForm();
    await user.type(
      screen.getByLabelText("Рабочий email"),
      "manager@tablehouse.test",
    );
    await user.type(screen.getByLabelText("Пароль"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Слишком много попыток. Попробуйте позже.",
    );
  });
});
