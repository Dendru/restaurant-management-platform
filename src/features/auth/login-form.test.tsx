import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/features/auth/login-form";
import { ApiRequestError } from "@/types/api";

const mocks = vi.hoisted(() => ({
  loginStaff: vi.fn(),
  loginAsDemo: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("@/services/auth", () => ({
  loginStaff: mocks.loginStaff,
  loginAsDemo: mocks.loginAsDemo,
}));
vi.mock("next/router", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

function renderForm(demoLoginAvailable = false) {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LoginForm
        redirectTo="/admin/reservations"
        demoLoginAvailable={demoLoginAvailable}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loginStaff.mockResolvedValue({
    id: "staff-1",
    email: "manager@tablehouse.test",
  });
  mocks.loginAsDemo.mockResolvedValue({
    id: "staff-demo",
    email: "demo@tablehouse.test",
    role: "MANAGER",
    isDemo: true,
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

  it("hides the demo shortcut when the server reports demo mode is unavailable", () => {
    renderForm(false);

    expect(
      screen.queryByRole("button", { name: "Войти как демо" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Войти" }),
    ).toBeInTheDocument();
  });

  it("opens the demo with one click and redirects into the admin area", async () => {
    const user = userEvent.setup();
    renderForm(true);

    await user.click(screen.getByRole("button", { name: "Войти как демо" }));

    expect(mocks.loginAsDemo).toHaveBeenCalledOnce();
    expect(mocks.loginStaff).not.toHaveBeenCalled();
    expect(mocks.replace).toHaveBeenCalledWith("/admin/reservations");
  });

  it("shows a safe message when the demo shortcut is not available", async () => {
    const user = userEvent.setup();
    mocks.loginAsDemo.mockRejectedValue(
      new ApiRequestError(
        404,
        "DEMO_LOGIN_UNAVAILABLE",
        "Демо-вход сейчас недоступен",
      ),
    );
    renderForm(true);

    await user.click(screen.getByRole("button", { name: "Войти как демо" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Демо-вход сейчас недоступен. Войдите с рабочей учётной записью.",
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("disables the demo button while the request is pending", async () => {
    const user = userEvent.setup();
    mocks.loginAsDemo.mockImplementation(() => new Promise(() => {}));
    renderForm(true);

    await user.click(screen.getByRole("button", { name: "Войти как демо" }));

    const pendingButton = await screen.findByRole("button", {
      name: "Открываем демо…",
    });
    expect(pendingButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();
  });
});
