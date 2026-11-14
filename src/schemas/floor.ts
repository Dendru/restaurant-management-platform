import { z } from "zod";

const nameSchema = z
  .string()
  .trim()
  .min(1, "Укажите название")
  .max(60, "Название слишком длинное");

const capacitySchema = z
  .number()
  .int("Вместимость должна быть целым числом")
  .min(1, "Вместимость должна быть положительной")
  .max(50, "Вместимость не может превышать 50 мест");

export const zoneIdSchema = z
  .string()
  .uuid("Некорректный идентификатор зоны");

export const tableIdSchema = z
  .string()
  .uuid("Некорректный идентификатор стола");

export const createZoneSchema = z
  .object({
    name: nameSchema,
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateZoneSchema = z
  .object({
    name: nameSchema,
    isActive: z.boolean(),
  })
  .strict();

export const createTableSchema = z
  .object({
    name: nameSchema,
    capacity: capacitySchema,
    zoneId: zoneIdSchema,
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateTableSchema = z
  .object({
    name: nameSchema,
    capacity: capacitySchema,
    zoneId: zoneIdSchema,
    isActive: z.boolean(),
  })
  .strict();

export type CreateZoneInput = z.infer<typeof createZoneSchema>;
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;
export type CreateTableInput = z.infer<typeof createTableSchema>;
export type UpdateTableInput = z.infer<typeof updateTableSchema>;