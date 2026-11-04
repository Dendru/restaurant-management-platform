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

export const reservationIdSchema = z
  .string()
  .uuid("Некорректный идентификатор бронирования");

export const updateReservationStatusSchema = z
  .object({ status: reservationStatusSchema })
  .strict();

export type AdminReservationsQuery = z.infer<
  typeof adminReservationsQuerySchema
>;
export type UpdateReservationStatusInput = z.infer<
  typeof updateReservationStatusSchema
>;
