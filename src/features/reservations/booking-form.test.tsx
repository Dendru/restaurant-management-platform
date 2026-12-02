import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Temporal } from "@js-temporal/polyfill";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "@/types/api";
import { BookingForm } from "@/features/reservations/booking-form";
import type { PublicRestaurantProfile } from "@/server/services/restaurant-profile";

const serviceMocks = vi.hoisted(() => ({
  fetchAvailability: vi.fn(),
  submitReservation: vi.fn(),
}));

vi.mock("@/services/reservations", () => ({
  fetchAvailability: serviceMocks.fetchAvailability,
  submitReservation: serviceMocks.submitReservation,
}));

const restaurant: PublicRestaurantProfile = {
  name: "Tablehouse Demo",
  openTime: "10:00",
  closeTime: "23:00",
  timezone: "Europe/Moscow",
  maxPartySize: 12,
};

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <BookingForm restaurant={restaurant} />
    </QueryClientProvider>,
  );
}

async function selectSlotAndContinue(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "18:00" }));
  await user.click(screen.getByRole("button", { name: "Продолжить" }));
  expect(
    await screen.findByRole("heading", { name: "Ваши контакты" }),
  ).toBeInTheDocument();
}

async function fillContact(
  user: ReturnType<typeof userEvent.setup>,
  phone = "+7 916 123-45-67",
) {
  await user.type(screen.getByLabelText("Имя"), "Анна Смирнова");
  await user.type(screen.getByLabelText("Телефон"), phone);
}

beforeEach(() => {
  vi.clearAllMocks();
  serviceMocks.fetchAvailability.mockResolvedValue({
    date: "2026-11-03",
    guestCount: 2,
    slots: [{ time: "18:00" }, { time: "18:30" }],
  });
  serviceMocks.submitReservation.mockResolvedValue({
    id: "reservation-1",
    confirmationCode: "TH-0123456789ABCDEF",
    startsAt: "2026-11-03T15:00:00.000Z",
    endsAt: "2026-11-03T17:00:00.000Z",
    guestCount: 2,
    status: "PENDING",
  });
});

afterEach(() => cleanup());

describe("public booking flow", () => {
  it("loads slots and refetches availability when date or party size changes", async () => {
    const user = userEvent.setup();
    renderForm();

    expect(
      await screen.findByRole("button", { name: "18:00" }),
    ).toBeInTheDocument();
    expect(serviceMocks.fetchAvailability).toHaveBeenCalledWith(
      expect.objectContaining({ guests: 2 }),
      expect.any(AbortSignal),
    );

    const dateInput = screen.getByLabelText("Дата");
    await user.clear(dateInput);
    await user.type(dateInput, "2026-11-04");
    await waitFor(() => {
      expect(serviceMocks.fetchAvailability).toHaveBeenLastCalledWith(
        { date: "2026-11-04", guests: 2 },
        expect.any(AbortSignal),
      );
    });

    await user.selectOptions(screen.getByLabelText("Гости"), "4");
    await waitFor(() => {
      expect(serviceMocks.fetchAvailability).toHaveBeenLastCalledWith(
        { date: "2026-11-04", guests: 4 },
        expect.any(AbortSignal),
      );
    });
  });

  it("shows availability loading and retry states", async () => {
    const user = userEvent.setup();
    serviceMocks.fetchAvailability
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce({
        date: "2026-11-03",
        guestCount: 2,
        slots: [{ time: "18:00" }],
      });

    renderForm();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не удалось загрузить свободное время.",
    );
    await user.click(screen.getByRole("button", { name: "Повторить" }));
    expect(
      await screen.findByRole("button", { name: "18:00" }),
    ).toBeInTheDocument();
  });

  it("validates contact information before showing the review step", async () => {
    const user = userEvent.setup();
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user, "12345678");
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));

    expect(
      await screen.findByText("Укажите корректный номер телефона"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Проверьте заявку" }),
    ).not.toBeInTheDocument();
    expect(serviceMocks.submitReservation).not.toHaveBeenCalled();
  });

  it("reviews and submits a booking, then explains that it is pending", async () => {
    const user = userEvent.setup();
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user);
    await user.type(screen.getByLabelText(/Комментарий/), "У окна");
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));

    expect(
      await screen.findByRole("heading", { name: "Проверьте заявку" }),
    ).toBeInTheDocument();
    expect(screen.getByText("+79161234567")).toBeInTheDocument();
    expect(screen.getByText("У окна")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(
      await screen.findByRole("heading", { name: "Спасибо, Анна Смирнова" }),
    ).toBeInTheDocument();
    expect(screen.getByText("TH-0123456789ABCDEF")).toBeInTheDocument();
    expect(screen.getByText("Ожидает подтверждения")).toBeInTheDocument();
    expect(
      screen.getByText(/ожидает подтверждения сотрудником ресторана/i),
    ).toBeInTheDocument();
    expect(serviceMocks.submitReservation.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        guestCount: 2,
        time: "18:00",
        customer: expect.objectContaining({ name: "Анна Смирнова" }),
        comment: "У окна",
      }),
    );
  });

  it("handles a 409 conflict and lets the guest choose another time", async () => {
    const user = userEvent.setup();
    serviceMocks.submitReservation.mockRejectedValue(
      new ApiRequestError(409, "BOOKING_CONFLICT", "Стол занят"),
    );
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user);
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(await screen.findByText(/Это время уже заняли/)).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Спасибо/ }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Выбрать другое время" }),
    );
    expect(
      await screen.findByRole("heading", { name: "Выберите время" }),
    ).toBeInTheDocument();
  });

  it("explains a rate-limited submission without offering a retry loop", async () => {
    const user = userEvent.setup();
    serviceMocks.submitReservation.mockRejectedValue(
      new ApiRequestError(429, "RATE_LIMITED", "Слишком много запросов", {
        retryAfterSeconds: 600,
      }),
    );
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user);
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(
      await screen.findByText(/Слишком много заявок с вашего адреса/),
    ).toBeInTheDocument();
    expect(serviceMocks.submitReservation).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("heading", { name: /Спасибо/ }),
    ).not.toBeInTheDocument();
  });

  it("shows a server validation response without submitting again", async () => {
    const user = userEvent.setup();
    serviceMocks.submitReservation.mockRejectedValue(
      new ApiRequestError(
        400,
        "VALIDATION_ERROR",
        "Проверьте корректность переданных данных",
      ),
    );
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user);
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(
      await screen.findByText("Проверьте корректность переданных данных"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Спасибо/ }),
    ).not.toBeInTheDocument();
  });

  it("shows a network error without claiming the booking succeeded", async () => {
    const user = userEvent.setup();
    serviceMocks.submitReservation.mockRejectedValue(
      new ApiRequestError(0, "UNKNOWN_ERROR", "Network Error"),
    );
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user);
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(
      await screen.findByText(/Не удалось связаться с рестораном/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Спасибо/ }),
    ).not.toBeInTheDocument();
  });

  it("uses the restaurant's local calendar date as the minimum date", () => {
    renderForm();
    const minimumDate = Temporal.Now.plainDateISO(
      restaurant.timezone,
    ).toString();

    expect(screen.getByLabelText("Дата")).toHaveAttribute("min", minimumDate);
  });

  it("rejects a visit date before the restaurant's today", async () => {
    const user = userEvent.setup();
    const yesterday = Temporal.Now.plainDateISO(restaurant.timezone)
      .subtract({ days: 1 })
      .toString();
    renderForm();

    const dateInput = screen.getByLabelText("Дата");
    await user.clear(dateInput);
    await user.type(dateInput, yesterday);
    await user.click(await screen.findByRole("button", { name: "18:00" }));
    await user.click(screen.getByRole("button", { name: "Продолжить" }));

    expect(
      await screen.findByText("Выберите сегодняшнюю или будущую дату"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Ваши контакты" }),
    ).not.toBeInTheDocument();
  });

  it("explains when no table fits the party size instead of blaming the time", async () => {
    const user = userEvent.setup();
    serviceMocks.submitReservation.mockRejectedValue(
      new ApiRequestError(
        409,
        "NO_TABLE_AVAILABLE",
        "Нет активного стола подходящей вместимости",
      ),
    );
    renderForm();
    await selectSlotAndContinue(user);
    await fillContact(user);
    await user.click(screen.getByRole("button", { name: "Проверить данные" }));
    await user.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(
      await screen.findByText(/нет подходящего стола/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Это время уже заняли/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /Спасибо/ }),
    ).not.toBeInTheDocument();
  });
});
