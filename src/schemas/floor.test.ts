import { describe, expect, it } from "vitest";
import {
  createTableSchema,
  saveFloorLayoutSchema,
  tableGeometrySchema,
} from "@/schemas/floor";

const zoneId = "00000000-0000-4000-8000-000000000030";
const tableId = "00000000-0000-4000-8000-000000000031";

const validGeometry = {
  posX: 120,
  posY: 80,
  width: 120,
  height: 96,
  shape: "RECT",
} as const;

describe("floor layout schemas", () => {
  it("accepts a table fully inside the zone canvas", () => {
    expect(tableGeometrySchema.safeParse(validGeometry).success).toBe(true);
  });

  it("rejects tables that leave the canvas", () => {
    const right = tableGeometrySchema.safeParse({
      ...validGeometry,
      posX: 1150,
      width: 120,
    });
    const bottom = tableGeometrySchema.safeParse({
      ...validGeometry,
      posY: 540,
      height: 96,
    });

    expect(right.success).toBe(false);
    expect(bottom.success).toBe(false);
  });

  it("rejects sizes outside the supported range", () => {
    expect(
      tableGeometrySchema.safeParse({ ...validGeometry, width: 32 }).success,
    ).toBe(false);
    expect(
      tableGeometrySchema.safeParse({ ...validGeometry, height: 400 }).success,
    ).toBe(false);
    expect(
      tableGeometrySchema.safeParse({ ...validGeometry, posX: 12.5 }).success,
    ).toBe(false);
    expect(
      tableGeometrySchema.safeParse({ ...validGeometry, shape: "SQUARE" })
        .success,
    ).toBe(false);
  });

  it("keeps layout optional when creating a table", () => {
    const parsed = createTableSchema.safeParse({
      name: "Стол 01",
      capacity: 4,
      zoneId,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.isActive).toBe(true);
      expect(parsed.data.layout).toBeUndefined();
    }
  });

  it("validates a batch of layout changes and rejects duplicate ids", () => {
    const table = { id: tableId, zoneId, ...validGeometry };

    const parsed = saveFloorLayoutSchema.safeParse({ tables: [table] });
    expect(parsed.success).toBe(true);

    const duplicate = saveFloorLayoutSchema.safeParse({
      tables: [table, table],
    });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) {
      expect(
        duplicate.error.issues.some((issue) =>
          issue.message.includes("несколько раз"),
        ),
      ).toBe(true);
    }
  });

  it("rejects empty or out-of-bounds batch saves", () => {
    expect(
      saveFloorLayoutSchema.safeParse({ tables: [] }).success,
    ).toBe(false);
    expect(
      saveFloorLayoutSchema.safeParse({
        tables: [
          {
            id: tableId,
            zoneId,
            ...validGeometry,
            posX: 1190,
          },
        ],
      }).success,
    ).toBe(false);
  });
});
