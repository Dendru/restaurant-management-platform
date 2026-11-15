import { ReservationStatus } from "@/types/reservation";
import { availabilityQuerySchema } from "@/schemas/reservation";
import { z } from "zod";

export const reservationStatusSchema = z.nativeEnum(ReservationStatus);

export const adminReservationsQuerySchema = z
  .object({
    status: reservationStatusSchema.optional(),
    date: availabilityQuerySchema.shape.date.optional(),
    search: z
      .string()
      .trim()
      .max(100, "Слишком длинный поисковый запрос")
      .optional(),
  })
  .strict();

export const adminDashboardQuerySchema = z
  .object({ date: availabilityQuerySchema.shape.date.optional() })
  .strict();

export const ANALYTICS_RANGE_PRESETS = ["7d", "30d", "90d"] as const;

export const analyticsRangeSchema = z.enum(ANALYTICS_RANGE_PRESETS, {
  message: "Выберите период 7, 30 или 90 дней",
});

export const adminAnalyticsQuerySchema = z
  .object({
    range: analyticsRangeSchema.optional(),
    from: availabilityQuerySchema.shape.date.optional(),
    to: availabilityQuerySchema.shape.date.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    const hasFrom = value.from !== undefined;
    const hasTo = value.to !== undefined;

    if (hasFrom !== hasTo) {
      context.addIssue({
        code: "custom",
        message: "Укажите обе даты произвольного периода",
        path: [hasFrom ? "to" : "from"],
      });
    }

    if (value.range && hasFrom) {
      context.addIssue({
        code: "custom",
        message: "Используйте либо готовый период, либо произвольные даты",
        path: ["range"],
      });
    }

    // ISO dates sort lexicographically, so this compares real calendar dates.
    if (hasFrom && hasTo && value.from! > value.to!) {
      context.addIssue({
        code: "custom",
        message: "Дата начала не может быть позже даты окончания",
        path: ["from"],
      });
    }
  });

export const reservationIdSchema = z
  .string()
  .uuid("Некорректный идентификатор бронирования");

export const updateReservationStatusSchema = z
  .object({ status: reservationStatusSchema })
  .strict();

export const assignReservationTableSchema = z
  .object({
    tableId: z.string().uuid("Некорректный идентификатор стола"),
  })
  .strict();

export type AdminReservationsQuery = z.infer<
  typeof adminReservationsQuerySchema
>;
export type AdminAnalyticsQuery = z.infer<typeof adminAnalyticsQuerySchema>;
export type AnalyticsRangePreset = z.infer<typeof analyticsRangeSchema>;
export type UpdateReservationStatusInput = z.infer<
  typeof updateReservationStatusSchema
>;
export type AssignReservationTableInput = z.infer<
  typeof assignReservationTableSchema
>;
