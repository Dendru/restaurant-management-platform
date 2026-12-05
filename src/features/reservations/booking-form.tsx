import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";
import {
  availabilityQuerySchema,
  createReservationSchema,
  MAX_PARTY_SIZE,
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

/**
 * The visit step validates against the restaurant-local "today" and the
 * largest table on the floor. Building the schema per render keeps a page left
 * open past midnight from accepting yesterday, and stops the form from
 * offering a party size the floor cannot seat.
 */
function createVisitSchema(today: string, maxPartySize: number) {
  return z.object({
    date: availabilityQuerySchema.shape.date.refine((value) => {
      // Let the base schema report a malformed date; only compare real dates.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return true;

      try {
        return (
          Temporal.PlainDate.compare(
            Temporal.PlainDate.from(value),
            Temporal.PlainDate.from(today),
          ) >= 0
        );
      } catch {
        return true;
      }
    }, "Выберите сегодняшнюю или будущую дату"),
    guestCount: z.number().int().min(1).max(maxPartySize),
  });
}

type VisitFields = z.infer<ReturnType<typeof createVisitSchema>>;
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

function guestNoun(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;

  if (mod10 === 1 && mod100 !== 11) return "гость";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "гостя";
  return "гостей";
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
    if (error.code === "NO_TABLE_AVAILABLE") {
      return {
        kind: "validation",
        message:
          "Для выбранного количества гостей нет подходящего стола. Измените количество гостей или выберите другой день.",
      };
    }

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
      className="grid grid-cols-3 border-b border-border bg-[#fafafa] px-4 sm:px-7"
      aria-label="Этапы бронирования"
    >
      {steps.map((step, index) => {
        const complete = index < currentIndex;
        const active = step.id === current;

        return (
          <li
            key={step.id}
            aria-current={active ? "step" : undefined}
            className={`flex min-h-[4.25rem] items-center gap-1.5 border-b-2 px-0.5 text-[11px] transition-colors sm:gap-2.5 sm:text-sm ${
              active
                ? "border-primary-strong text-foreground"
                : complete
                  ? "border-primary/60 text-foreground"
                  : "border-transparent text-secondary"
            }`}
          >
            <span
              className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold sm:size-7 sm:text-[11px] ${
                active
                  ? "border-primary-strong bg-champagne-soft text-primary-strong"
                  : complete
                    ? "border-primary-strong/50 bg-white text-primary-strong"
                    : "border-border-strong bg-white text-secondary"
              }`}
            >
              <span aria-hidden="true">{complete ? "✓" : step.number}</span>
              {complete && <span className="sr-only">выполнено</span>}
            </span>
            <span className="truncate">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function FieldError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;

  return (
    <p id={id} className="mt-1.5 text-sm text-red-700" role="alert">
      {children}
    </p>
  );
}

export function BookingForm({ restaurant }: BookingFormProps) {
  const queryClient = useQueryClient();
  const timezone = restaurant?.timezone ?? "UTC";
  const maxPartySize = Math.max(
    1,
    Math.min(MAX_PARTY_SIZE, restaurant?.maxPartySize ?? MAX_PARTY_SIZE),
  );
  const today = getRestaurantToday(timezone);
  const visitSchema = useMemo(
    () => createVisitSchema(today, maxPartySize),
    [today, maxPartySize],
  );
  const defaultGuestCount = Math.min(2, maxPartySize);
  const [step, setStep] = useState<Step>("visit");
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [reviewContact, setReviewContact] = useState<ReservationContact | null>(
    null,
  );
  const [submissionError, setSubmissionError] =
    useState<SubmissionError | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const hasMounted = useRef(false);

  const visitForm = useForm<VisitFields>({
    resolver: zodResolver(visitSchema),
    mode: "onChange",
    defaultValues: { date: today, guestCount: defaultGuestCount },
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
  const availabilityError = availabilityQuery.error;
  const availabilityErrorMessage =
    availabilityError instanceof ApiRequestError
      ? availabilityError.status === 429
        ? "Слишком много запросов. Подождите немного и обновите свободное время."
        : availabilityError.status >= 400 && availabilityError.status < 500
          ? availabilityError.message
          : "Не удалось загрузить свободное время."
      : "Не удалось загрузить свободное время.";
  const canRetryAvailability =
    !(availabilityError instanceof ApiRequestError) ||
    availabilityError.status === 0 ||
    availabilityError.status >= 500;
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

  // Move focus to the new step (and to the receipt on success) so keyboard and
  // screen-reader users are not dropped back to <body> when the panel swaps.
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }

    if (bookingMutation.isSuccess) {
      successHeadingRef.current?.focus();
    } else {
      stepHeadingRef.current?.focus();
    }
  }, [step, bookingMutation.isSuccess]);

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
    // The button is disabled while pending, but guard the handler as well so a
    // double activation cannot create two bookings from one review screen.
    if (bookingMutation.isPending) return;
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
    visitForm.reset({ date: today, guestCount: defaultGuestCount });
    contactForm.reset({ customer: { name: "", phone: "" }, comment: "" });
    setSelectedTime(null);
    setReviewContact(null);
    setSubmissionError(null);
    setStep("visit");
    // The slot just booked is still cached under the same query key. Without
    // this invalidation the next guest could see and reuse that exact slot.
    void queryClient.invalidateQueries({ queryKey: ["availability"] });
  }

  const reservation = bookingMutation.data;

  if (bookingMutation.isSuccess && reservation) {
    return (
      <section
        className="booking-panel"
        aria-labelledby="booking-success-title"
      >
        <div className="px-6 py-10 sm:px-9 sm:py-12">
          <p className="eyebrow">Заявка отправлена</p>
          <div
            className="mt-5 flex size-14 items-center justify-center rounded-full border border-primary-strong/30 bg-champagne-soft text-2xl font-bold text-primary-strong"
            aria-hidden="true"
          >
            ✓
          </div>
          <h2
            id="booking-success-title"
            ref={successHeadingRef}
            tabIndex={-1}
            className="mt-5 break-words font-heading text-3xl leading-tight text-foreground outline-none sm:text-4xl"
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
            <div className="flex items-center justify-between gap-4 py-4 text-sm">
              <dt className="text-secondary">Статус</dt>
              <dd>
                <span className="status-label status-pending">
                  Ожидает подтверждения
                </span>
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
        <h2 className="mt-4 font-heading text-3xl text-foreground">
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
              ref={stepHeadingRef}
              tabIndex={-1}
              className="mt-2 font-heading text-3xl text-foreground outline-none"
            >
              Выберите время
            </h2>
            <p className="mt-2 text-sm leading-6 text-secondary">
              Доступность обновляется по данным ресторана.
            </p>

            <div className="mt-7 grid grid-cols-2 gap-3 sm:gap-4">
              <div className="min-w-0">
                <label htmlFor="visit-date" className="field-label">
                  Дата
                </label>
                <input
                  id="visit-date"
                  type="date"
                  min={today}
                  className="field-control"
                  aria-invalid={Boolean(visitForm.formState.errors.date)}
                  aria-describedby={
                    visitForm.formState.errors.date
                      ? "visit-date-error"
                      : undefined
                  }
                  {...visitForm.register("date", {
                    onChange: () => setSelectedTime(null),
                  })}
                />
                <FieldError id="visit-date-error">
                  {visitForm.formState.errors.date?.message}
                </FieldError>
              </div>
              <div className="min-w-0">
                <label htmlFor="guest-count" className="field-label">
                  Гости
                </label>
                <select
                  id="guest-count"
                  className="field-control"
                  aria-invalid={Boolean(visitForm.formState.errors.guestCount)}
                  aria-describedby={
                    visitForm.formState.errors.guestCount
                      ? "guest-count-error"
                      : undefined
                  }
                  {...visitForm.register("guestCount", {
                    valueAsNumber: true,
                    onChange: () => setSelectedTime(null),
                  })}
                >
                  {Array.from({ length: maxPartySize }, (_, index) => index + 1).map(
                    (count) => (
                      <option key={count} value={count}>
                        {count} {guestNoun(count)}
                      </option>
                    ),
                  )}
                </select>
                <FieldError id="guest-count-error">
                  {visitForm.formState.errors.guestCount?.message}
                </FieldError>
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
                <div className="mt-4" role="status">
                  <p className="text-sm text-secondary">Ищем свободное время…</p>
                  <div
                    className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4"
                    aria-hidden="true"
                  >
                    {Array.from({ length: 8 }, (_, index) => (
                      <div
                        key={index}
                        className="h-11 animate-pulse rounded-md border border-border bg-[#f5f6f7]"
                      />
                    ))}
                  </div>
                </div>
              )}
              {availabilityQuery.isError && (
                <div className="notice notice-error mt-4" role="alert">
                  <p>{availabilityErrorMessage}</p>
                  {canRetryAvailability && (
                    <button
                      type="button"
                      className="mt-2 font-semibold underline underline-offset-4"
                      onClick={() => void availabilityQuery.refetch()}
                    >
                      Повторить
                    </button>
                  )}
                </div>
              )}
              {!availabilityQuery.isPending &&
                !availabilityQuery.isError &&
                slots.length === 0 && (
                  <p className="empty-state mt-4">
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
              <p className="notice notice-warning mt-5" role="alert">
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
              ref={stepHeadingRef}
              tabIndex={-1}
              className="mt-2 font-heading text-3xl text-foreground outline-none"
            >
              Ваши контакты
            </h2>
            <p className="mt-2 text-sm leading-6 text-secondary">
              {formatDate(date)} · {selectedTime} · {guestCount}{" "}
              {guestNoun(guestCount)}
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
                  aria-describedby={
                    contactForm.formState.errors.customer?.name
                      ? "guest-name-error"
                      : undefined
                  }
                  {...contactForm.register("customer.name")}
                />
                <FieldError id="guest-name-error">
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
                  aria-describedby={
                    contactForm.formState.errors.customer?.phone
                      ? "guest-phone-error"
                      : undefined
                  }
                  {...contactForm.register("customer.phone")}
                />
                <p className="mt-1.5 text-xs text-secondary">
                  Введите номер с кодом страны. Проверим формат перед отправкой.
                </p>
                <FieldError id="guest-phone-error">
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
                  aria-invalid={Boolean(contactForm.formState.errors.comment)}
                  aria-describedby={
                    contactForm.formState.errors.comment
                      ? "booking-comment-error"
                      : undefined
                  }
                  {...contactForm.register("comment")}
                />
                <FieldError id="booking-comment-error">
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
              ref={stepHeadingRef}
              tabIndex={-1}
              className="mt-2 font-heading text-3xl text-foreground outline-none"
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
              <div className="notice notice-error mt-5" role="alert">
                <p>{submissionError.message}</p>
                {(submissionError.kind === "conflict" ||
                  submissionError.kind === "validation") && (
                  <button
                    type="button"
                    className="mt-2 font-semibold underline underline-offset-4"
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
