import { z } from "zod";
import { STAFF_ROLES } from "@/lib/staff-roles";

const roleSchema = z.enum(STAFF_ROLES, {
  error: "Выберите корректную роль",
});

const passwordSchema = z
  .string()
  .min(12, "Пароль должен содержать минимум 12 символов")
  .max(128, "Пароль слишком длинный");

export const staffIdSchema = z
  .string()
  .uuid("Некорректный идентификатор сотрудника");

export const createStaffSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Введите корректный email")
      .max(254)
      .transform((email) => email.toLowerCase()),
    password: passwordSchema,
    role: roleSchema,
  })
  .strict();

export const updateStaffSchema = z
  .object({
    role: roleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((input) => input.role !== undefined || input.isActive !== undefined, {
    message: "Укажите роль или статус сотрудника",
  });

export const updateStaffPasswordSchema = z
  .object({
    password: passwordSchema,
  })
  .strict();

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type UpdateStaffPasswordInput = z.infer<
  typeof updateStaffPasswordSchema
>;
