import { z } from "zod";
import { normalizePhoneNumber } from "@/lib/phone";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите корректную дату")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));

    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Указана некорректная дата");

const timeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Время должно быть в формате HH:mm");

/**
 * The public form and the availability endpoint must agree on the party-size
 * ceiling. A hard upper bound also stops a crafted request from making the
 * server scan every table with an absurd guest count.
 */
export const MAX_PARTY_SIZE = 12;

const guestCountSchema = z
  .number()
  .int()
  .positive("Количество гостей должно быть положительным целым числом")
  .max(MAX_PARTY_SIZE, `Забронировать можно не более ${MAX_PARTY_SIZE} гостей`);

export const customerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Укажите имя гостя")
      .max(100, "Имя слишком длинное"),
    phone: z
      .string()
      .trim()
      .min(7, "Укажите корректный телефон")
      .max(32, "Телефон слишком длинный"),
  })
  .strict()
  .transform((customer, context) => {
    const normalizedPhone = normalizePhoneNumber(customer.phone);

    if (!normalizedPhone) {
      context.addIssue({
        code: "custom",
        path: ["phone"],
        message: "Укажите корректный номер телефона",
      });
      return z.NEVER;
    }

    return {
      name: customer.name,
      phone: customer.phone,
      normalizedPhone,
    };
  });

export const reservationCommentSchema = z
  .string()
  .trim()
  .max(500, "Комментарий слишком длинный")
  .optional();

export const reservationContactSchema = z
  .object({
    customer: customerSchema,
    comment: reservationCommentSchema,
  })
  .strict();

export const availabilityQuerySchema = z
  .object({
    date: dateSchema,
    guests: z
      .string()
      .regex(
        /^[1-9]\d*$/,
        "Количество гостей должно быть положительным целым числом",
      )
      .transform(Number)
      .pipe(guestCountSchema),
  })
  .strict();

export const createReservationSchema = z
  .object({
    date: dateSchema,
    time: timeSchema,
    guestCount: guestCountSchema,
    customer: customerSchema,
    comment: reservationCommentSchema,
  })
  .strict()
  .transform((reservation) => ({
    ...reservation,
    comment: reservation.comment || undefined,
  }));

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;
export type ReservationContactInput = z.input<typeof reservationContactSchema>;
export type ReservationContact = z.infer<typeof reservationContactSchema>;
export type CreateReservationRequest = z.input<typeof createReservationSchema>;
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
