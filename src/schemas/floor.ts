import { z } from "zod";
import {
  FLOOR_PLAN_HEIGHT,
  FLOOR_PLAN_WIDTH,
  FLOOR_TABLE_MAX_SIZE,
  FLOOR_TABLE_MIN_SIZE,
} from "@/lib/floor-layout";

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

export const tableShapeSchema = z.enum(["ROUND", "RECT"], {
  message: "Некорректная форма стола",
});

const geometryShape = {
  posX: z
    .number()
    .int("Координата должна быть целым числом")
    .min(0, "Стол не может выходить за левую границу зала")
    .max(FLOOR_PLAN_WIDTH, "Стол не может выходить за правую границу зала"),
  posY: z
    .number()
    .int("Координата должна быть целым числом")
    .min(0, "Стол не может выходить за верхнюю границу зала")
    .max(FLOOR_PLAN_HEIGHT, "Стол не может выходить за нижнюю границу зала"),
  width: z
    .number()
    .int("Ширина должна быть целым числом")
    .min(FLOOR_TABLE_MIN_SIZE, "Стол слишком маленький")
    .max(FLOOR_TABLE_MAX_SIZE, "Стол слишком большой"),
  height: z
    .number()
    .int("Высота должна быть целым числом")
    .min(FLOOR_TABLE_MIN_SIZE, "Стол слишком маленький")
    .max(FLOOR_TABLE_MAX_SIZE, "Стол слишком большой"),
  shape: tableShapeSchema,
} as const;

function validateBounds(
  value: { posX: number; posY: number; width: number; height: number },
  context: z.RefinementCtx,
): void {
  if (value.posX + value.width > FLOOR_PLAN_WIDTH) {
    context.addIssue({
      code: "custom",
      message: "Стол не помещается в зал по ширине",
      path: ["posX"],
    });
  }

  if (value.posY + value.height > FLOOR_PLAN_HEIGHT) {
    context.addIssue({
      code: "custom",
      message: "Стол не помещается в зал по высоте",
      path: ["posY"],
    });
  }
}

export const tableGeometrySchema = z
  .object(geometryShape)
  .strict()
  .superRefine(validateBounds);

export const floorLayoutItemSchema = z
  .object({
    id: tableIdSchema,
    zoneId: zoneIdSchema,
    ...geometryShape,
  })
  .strict()
  .superRefine(validateBounds);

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
    layout: tableGeometrySchema.optional(),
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

export const saveFloorLayoutSchema = z
  .object({
    tables: z
      .array(floorLayoutItemSchema)
      .min(1, "Нет изменений для сохранения")
      .max(500, "Слишком много столов в одном сохранении"),
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();

    value.tables.forEach((table, index) => {
      if (seen.has(table.id)) {
        context.addIssue({
          code: "custom",
          message: "Стол указан в сохранении несколько раз",
          path: ["tables", index, "id"],
        });
      }
      seen.add(table.id);
    });
  });

export type TableGeometryInput = z.infer<typeof tableGeometrySchema>;
export type FloorLayoutItemInput = z.infer<typeof floorLayoutItemSchema>;
export type SaveFloorLayoutInput = z.infer<typeof saveFloorLayoutSchema>;
export type CreateZoneInput = z.infer<typeof createZoneSchema>;
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;
export type CreateTableInput = z.infer<typeof createTableSchema>;
export type UpdateTableInput = z.infer<typeof updateTableSchema>;
