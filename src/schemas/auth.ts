import { z } from "zod";

export const loginSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Введите корректный email")
      .max(254)
      .transform((email) => email.toLowerCase()),
    password: z
      .string()
      .min(1, "Введите пароль")
      .max(128, "Пароль слишком длинный"),
  })
  .strict();

export type LoginCredentials = z.infer<typeof loginSchema>;
