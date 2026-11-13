import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";
import {
  availabilityQuerySchema,
  createReservationSchema,
  reservationContactSchema,
  type CreateReservationRequest,
  type ReservationContact,
  type ReservationContactInput,
} from "@/schemas/reservation";
import {
  fetchAvailability,
  submitReservation,
  type ReservationReceipt,
} from "@/services/reservations";
import { ApiRequestError } from "@/types/api";
import type { PublicRestaurantProfile } from "@/server/services/restaurant-profile";

const visitSchema = z.object({
  date: availabilityQuerySchema.shape.date,
  guestCount: z.number().int().min(1).max(12),
});

type VisitFields = z.infer<typeof visitSchema>;
type Step = "visit" | "contact" | "review";
type SubmissionError = {
  kind: "conflict" | "validation" | "network" | "rate-limit" | "server";
  message: string;
};

interface BookingFormProps {
  restaurant: PublicRestaurantProfile | null;
}

function getRestaurantToday(timezone: string): string {
  return Temporal.Now.plainDateISO(timezone).toString();
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function formatReservationDateTime(value: string, timezone: string): string {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(value));
}

function getSubmissionError(error: unknown): SubmissionError {
  if (!(error instanceof ApiRequestError)) {
    return {
      kind: "server",
      message: "Не удалось отправить заявку. Попробуйте ещё раз.",
    };
  }

  if (error.status === 429) {
    return {
      kind: "rate-limit",
      message:
        "Слишком много заявок с вашего адреса. Подождите несколько минут и попробуйте снова.",
    };
  }

  if (error.status === 409) {
    return {
      kind: "conflict",
      message: "Это время уже заняли. Выберите другой доступный слот.",
    };
  }

  if (error.status === 400) {
    return { kind: "validation", message: error.message };
  }

  if (error.status === 0) {
    return {
      kind: "network",
      message:
        "Не удалось связаться с рестораном. Проверьте подключение и повторите попытку.",
    };
  }

  return {
    kind: "server",
    message: "Сервис временно недоступен. Попробуйте отправить заявку позже.",
  };
}

function StepMarker({ current }: { current: Step }) {
  const steps: Array<{ id: Step; number: string; label: string }> = [
    { id: "visit", number: "01", label: "Визит" },
    { id: "contact", number: "02", label: "Контакты" },
    { id: "review", number: "03", label: "Проверка" },
  ];
  const currentIndex = steps.findIndex(({ id }) => id === current);

  return (
    <ol
      className="grid grid-cols-3 border-b border-border px-5 sm:px-8"
      aria-label="Этапы бронирования"
    >
      {steps.map((step, index) => {
        const complete = index < currentIndex;
        const active = step.id === current;

        return (
          <li
            key={step.id}
            aria-current={active ? "step" : undefined}
            className={`flex min-h-16 items-center gap-2 border-b-2 text-xs transition-colors sm:gap-3 sm:text-sm ${
              active
                ? "border-primary text-foreground"
                : complete
                  ? "border-primary/50 text-foreground"
                  : "border-transparent text-secondary"
            }`}
          >
            <span className={`font-semibold ${active ? "text-primary" : ""}`}>
              {complete ? "✓" : step.number}
            </span>
            <span>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function FieldError({ children }: { children?: string }) {
  if (!children) return null;

  return (
    <p className="mt-1.5 text-sm text-red-700" role="alert">
      {children}
    </p>
  );
}

export function BookingForm({ restaurant }: BookingFormProps) {
  const queryClient = useQueryClient();
  const timezone = restaurant?.timezone ?? "UTC";
  const today = useMemo(() => getRestaurantToday(timezone), [timezone]);
  const [step, setStep] = useState<Step>("visit");
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [reviewContact, setReviewContact] = useState<ReservationContact | null>(
    null,
  );
  const [submissionError, setSubmissionError] =
    useState<SubmissionError | null>(null);

  const visitForm = useForm<VisitFields>({
    resolver: zodResolver(visitSchema),
    mode: "onChange",
    defaultValues: { date: today, guestCount: 2 },
  });
  const contactForm = useForm<
    ReservationContactInput,
    undefined,
    ReservationContact
  >({
    resolver: zodResolver(reservationContactSchema),
    mode: "onBlur",
    defaultValues: { customer: { name: "", phone: "" }, comment: "" },
  });

  const date = useWatch({ control: visitForm.control, name: "date" });
  const guestCount = useWatch({
    control: visitForm.control,
    name: "guestCount",
  });
  const availabilityParams = availabilityQuerySchema.safeParse({
    date,
    guests: String(guestCount),
  });
  const canQueryAvailability = Boolean(
    restaurant && availabilityParams.success,
  );

  const availabilityQuery = useQuery({
    queryKey: ["availability", date, guestCount],
    queryFn: ({ signal }) => {
      if (!availabilityParams.success) {
        throw new Error("Проверьте выбранную дату и количество гостей.");
      }

      return fetchAvailability(availabilityParams.data, signal);
    },
    enabled: canQueryAvailability,
  });

  const slots = availabilityQuery.data?.slots ?? [];
  const availabilityErrorMessage =
    availabilityQuery.error instanceof ApiRequestError &&
    availabilityQuery.error.status === 429
      ? "Слишком много запросов. Подождите немного и обновите свободное время."
      : "Не удалось загрузить свободное время.";
  const isSelectedSlotAvailable = slots.some(
    ({ time }) => time === selectedTime,
  );

  const bookingMutation = useMutation<
    ReservationReceipt,
    unknown,
    CreateReservationRequest
  >({
    mutationFn: submitReservation,
    onSuccess: () => setSubmissionError(null),
    onError: (error) => setSubmissionError(getSubmissionError(error)),
  });

  const handleVisitContinue = visitForm.handleSubmit(() => {
    if (!selectedTime || !isSelectedSlotAvailable) {
      return;
    }
    setSubmissionError(null);
    setStep("contact");
  });

  const handleContactContinue = contactForm.handleSubmit((contact) => {
    setReviewContact(contact);
    setSubmissionError(null);
    setStep("review");
  });

  function handleReservationSubmit() {
    if (!date || !guestCount || !selectedTime || !reviewContact) return;

    const request: CreateReservationRequest = {
      date,
      time: selectedTime,
      guestCount,
      customer: {
        name: reviewContact.customer.name,
        phone: reviewContact.customer.phone,
      },
      comment: reviewContact.comment || undefined,
    };
    const validatedRequest = createReservationSchema.safeParse(request);

    if (!validatedRequest.success) {
      setSubmissionError({
        kind: "validation",
        message:
          "Данные изменились. Вернитесь к предыдущему шагу и проверьте поля.",
      });
      return;
    }

    setSubmissionError(null);
    bookingMutation.mutate(request);
  }

  async function returnToAvailableTimes() {
    setSelectedTime(null);
    setStep("visit");
    await queryClient.invalidateQueries({
      queryKey: ["availability", date, guestCount],
    });
  }

  function startNewReservation() {
    bookingMutation.reset();
    visitForm.reset({ date: today, guestCount: 2 });
    contactForm.reset({ customer: { name: "", phone: "" }, comment: "" });
    setSelectedTime(null);
    setReviewContact(null);
    setSubmissionError(null);
    setStep("visit");
  }

  const reservation = bookingMutation.data;

  if (bookingMutation.isSuccess && reservation) {
    return (
      <section
        className="booking-panel"
        aria-labelledby="booking-success-title"
      >
        <div className="px-6 py-10 sm:px-10 sm:py-12">
          <p className="eyebrow">Заявка отправлена</p>
          <div
            className="mt-5 flex size-14 items-center justify-center rounded-full border border-primary/40 bg-primary/10 text-2xl text-primary"
            aria-hidden="true"
          >
            ✓
          </div>
          <h2
            id="booking-success-title"
            className="mt-5 font-serif text-3xl leading-tight text-foreground sm:text-4xl"
          >
            Спасибо, {reviewContact?.customer.name}
          </h2>
          <p className="mt-3 max-w-md text-base leading-7 text-secondary">
            Заявка создана и ожидает подтверждения сотрудником ресторана. Мы не
            считаем её подтверждённой бронью, пока ресторан не свяжется с вами.
          </p>

          <dl className="mt-8 divide-y divide-border border-y border-border">
            <div className="flex justify-between gap-4 py-4 text-sm">
              <dt className="text-secondary">Визит</dt>
              <dd className="text-right font-medium text-foreground">
                {formatReservationDateTime(reservation.startsAt, timezone)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-4 text-sm">
              <dt className="text-secondary">Гости</dt>
              <dd className="font-medium text-foreground">
                {reservation.guestCount}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-4 text-sm">
              <dt className="text-secondary">Номер заявки</dt>
              <dd className="font-mono font-medium text-foreground">
                {reservation.confirmationCode}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-4 text-sm">
              <dt className="text-secondary">Статус</dt>
              <dd className="font-medium text-primary">
                Ожидает подтверждения
              </dd>
            </div>
          </dl>

          <button
            type="button"
            className="button-primary mt-8 w-full sm:w-auto"
            onClick={startNewReservation}
          >
            Новая заявка
          </button>
        </div>
      </section>
    );
  }

  if (!restaurant) {
    return (
      <section className="booking-panel p-6 sm:p-10" role="alert">
        <p className="eyebrow">Бронирование</p>
        <h2 className="mt-4 font-serif text-3xl text-foreground">
          Сейчас заявки недоступны
        </h2>
        <p className="mt-3 text-secondary">
          Не удалось загрузить информацию о ресторане. Попробуйте зайти позже.
        </p>
      </section>
    );
  }

  return (
    <section className="booking-panel" aria-labelledby="booking-title">
      <StepMarker current={step} />
      <div className="px-5 py-7 sm:px-8 sm:py-9">
        {step === "visit" && (
          <form onSubmit={handleVisitContinue} noValidate>
            <p className="eyebrow">Шаг 1 из 3</p>
            <h2
              id="booking-title"
              className="mt-2 font-serif text-3xl text-foreground"
            >
              Выберите время
            </h2>
            <p className="mt-2 text-sm leading-6 text-secondary">
              Доступность обновляется по данным ресторана.
            </p>

            <div className="mt-7 grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="visit-date" className="field-label">
                  Дата
                </label>
                <input
                  id="visit-date"
                  type="date"
                  min={today}
                  className="field-control"
                  aria-invalid={Boolean(visitForm.formState.errors.date)}
                  {...visitForm.register("date", {
                    onChange: () => setSelectedTime(null),
                  })}
                />
                <FieldError>
                  {visitForm.formState.errors.date?.message}
                </FieldError>
              </div>
              <div>
                <label htmlFor="guest-count" className="field-label">
                  Гости
                </label>
                <select
                  id="guest-count"
                  className="field-control"
                  {...visitForm.register("guestCount", {
                    valueAsNumber: true,
                    onChange: () => setSelectedTime(null),
                  })}
                >
                  {Array.from({ length: 12 }, (_, index) => index + 1).map(
                    (count) => (
                      <option key={count} value={count}>
                        {count} {count === 1 ? "гость" : "гостей"}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </div>

            <div className="mt-8">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Свободное время
                </h3>
                <span className="text-xs text-secondary">
                  {restaurant.openTime} — {restaurant.closeTime}
                </span>
              </div>

              {availabilityQuery.isPending && canQueryAvailability && (
                <p className="mt-4 text-sm text-secondary" role="status">
                  Ищем свободное время…
                </p>
              )}
              {availabilityQuery.isError && (
                <div
                  className="mt-4 border border-red-200 bg-red-50 p-4 text-sm text-red-800"
                  role="alert"
                >
                  <p>{availabilityErrorMessage}</p>
                  <button
                    type="button"
                    className="mt-2 font-semibold underline"
                    onClick={() => void availabilityQuery.refetch()}
                  >
                    Повторить
                  </button>
                </div>
              )}
              {!availabilityQuery.isPending &&
                !availabilityQuery.isError &&
                slots.length === 0 && (
                  <p className="mt-4 border border-border bg-background px-4 py-5 text-sm text-secondary">
                    На эту дату свободного времени нет. Выберите другой день или
                    количество гостей.
                  </p>
                )}
              {slots.length > 0 && (
                <div
                  className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4"
                  role="group"
                  aria-label="Доступные временные слоты"
                >
                  {slots.map(({ time }) => (
                    <button
                      key={time}
                      type="button"
                      aria-pressed={selectedTime === time}
                      className={`slot-button ${selectedTime === time ? "slot-button-selected" : ""}`}
                      onClick={() => setSelectedTime(time)}
                    >
                      {time}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {submissionError?.kind === "conflict" && (
              <p
                className="mt-5 border-l-2 border-primary bg-primary/10 px-4 py-3 text-sm text-foreground"
                role="alert"
              >
                {submissionError.message} Доступность обновлена.
              </p>
            )}

            <button
              type="submit"
              className="button-primary mt-8 w-full"
              disabled={
                !selectedTime ||
                !isSelectedSlotAvailable ||
                availabilityQuery.isFetching
              }
            >
              Продолжить
            </button>
          </form>
        )}

        {step === "contact" && (
          <form onSubmit={handleContactContinue} noValidate>
            <p className="eyebrow">Шаг 2 из 3</p>
            <h2
              id="booking-title"
              className="mt-2 font-serif text-3xl text-foreground"
            >
              Ваши контакты
            </h2>
            <p className="mt-2 text-sm leading-6 text-secondary">
              {formatDate(date)} · {selectedTime} · {guestCount}{" "}
              {guestCount === 1 ? "гость" : "гостей"}
            </p>

            <div className="mt-7 space-y-5">
              <div>
                <label htmlFor="guest-name" className="field-label">
                  Имя
                </label>
                <input
                  id="guest-name"
                  autoComplete="name"
                  className="field-control"
                  placeholder="Как к вам обращаться"
                  aria-invalid={Boolean(
                    contactForm.formState.errors.customer?.name,
                  )}
                  {...contactForm.register("customer.name")}
                />
                <FieldError>
                  {contactForm.formState.errors.customer?.name?.message}
                </FieldError>
              </div>
              <div>
                <label htmlFor="guest-phone" className="field-label">
                  Телефон
                </label>
                <input
                  id="guest-phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="tel"
                  className="field-control"
                  placeholder="+7 999 123-45-67"
                  aria-invalid={Boolean(
                    contactForm.formState.errors.customer?.phone,
                  )}
                  {...contactForm.register("customer.phone")}
                />
                <p className="mt-1.5 text-xs text-secondary">
                  Введите номер с кодом страны. Проверим формат перед отправкой.
                </p>
                <FieldError>
                  {contactForm.formState.errors.customer?.phone?.message}
                </FieldError>
              </div>
              <div>
                <label htmlFor="booking-comment" className="field-label">
                  Комментарий{" "}
                  <span className="font-normal text-secondary">
                    необязательно
                  </span>
                </label>
                <textarea
                  id="booking-comment"
                  rows={3}
                  maxLength={500}
                  className="field-control min-h-24 resize-y"
                  placeholder="Пожелания к визиту"
                  {...contactForm.register("comment")}
                />
                <FieldError>
                  {contactForm.formState.errors.comment?.message}
                </FieldError>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-2 gap-3">
              <button
                type="button"
                className="button-secondary"
                onClick={() => setStep("visit")}
              >
                Назад
              </button>
              <button type="submit" className="button-primary">
                Проверить данные
              </button>
            </div>
          </form>
        )}

        {step === "review" && reviewContact && (
          <div>
            <p className="eyebrow">Шаг 3 из 3</p>
            <h2
              id="booking-title"
              className="mt-2 font-serif text-3xl text-foreground"
            >
              Проверьте заявку
            </h2>
            <p className="mt-2 text-sm leading-6 text-secondary">
              Перед отправкой убедитесь, что всё указано верно.
            </p>

            <dl className="mt-7 divide-y divide-border border-y border-border">
              <ReviewRow label="Дата" value={formatDate(date)} />
              <ReviewRow label="Время" value={selectedTime ?? ""} />
              <ReviewRow label="Гости" value={`${guestCount}`} />
              <ReviewRow label="Имя" value={reviewContact.customer.name} />
              <ReviewRow
                label="Телефон"
                value={reviewContact.customer.normalizedPhone}
              />
              {reviewContact.comment && (
                <ReviewRow label="Комментарий" value={reviewContact.comment} />
              )}
            </dl>

            {submissionError && (
              <div
                className="mt-5 border border-red-200 bg-red-50 p-4 text-sm text-red-800"
                role="alert"
              >
                <p>{submissionError.message}</p>
                {submissionError.kind === "conflict" && (
                  <button
                    type="button"
                    className="mt-2 font-semibold underline"
                    onClick={() => void returnToAvailableTimes()}
                  >
                    Выбрать другое время
                  </button>
                )}
              </div>
            )}

            <p className="mt-5 text-xs leading-5 text-secondary">
              После отправки заявка будет ожидать подтверждения сотрудником
              ресторана.
            </p>

            <div className="mt-7 grid grid-cols-2 gap-3">
              <button
                type="button"
                className="button-secondary"
                onClick={() => setStep("contact")}
                disabled={bookingMutation.isPending}
              >
                Исправить
              </button>
              <button
                type="button"
                className="button-primary"
                onClick={() => void handleReservationSubmit()}
                disabled={bookingMutation.isPending}
              >
                {bookingMutation.isPending ? "Отправляем…" : "Отправить заявку"}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-5 py-3.5 text-sm">
      <dt className="shrink-0 text-secondary">{label}</dt>
      <dd className="max-w-[65%] text-right font-medium text-foreground">
        {value}
      </dd>
    </div>
  );
}
