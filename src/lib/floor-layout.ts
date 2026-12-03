/**
 * Logical dimensions of a single zone canvas.
 *
 * Coordinates are unitless plan coordinates: the client scales the whole
 * canvas with CSS transforms, so a table keeps the same relative position at
 * every zoom level and on every screen size.
 */
export const FLOOR_PLAN_WIDTH = 1200;
export const FLOOR_PLAN_HEIGHT = 600;

export const FLOOR_TABLE_MIN_SIZE = 48;
export const FLOOR_TABLE_MAX_SIZE = 220;
export const FLOOR_TABLE_DEFAULT_SIZE = 96;

export const FLOOR_PLAN_MARGIN = 24;
export const FLOOR_PLAN_GAP = 48;
export const FLOOR_PLAN_SNAP = 8;

export type FloorTableShape = "ROUND" | "RECT";

export interface TableGeometry {
  posX: number;
  posY: number;
  width: number;
  height: number;
  shape: FloorTableShape;
}

export interface TableLayout extends TableGeometry {
  zoneId: string;
}

export interface FloorBox {
  posX: number;
  posY: number;
  width: number;
  height: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function snapFloorCoordinate(value: number): number {
  return Math.round(value / FLOOR_PLAN_SNAP) * FLOOR_PLAN_SNAP;
}

/** Clamps a table so that it always stays fully inside its zone canvas. */
export function clampTableGeometry(geometry: TableGeometry): TableGeometry {
  const width = clamp(
    Math.round(geometry.width),
    FLOOR_TABLE_MIN_SIZE,
    FLOOR_TABLE_MAX_SIZE,
  );
  const height = clamp(
    Math.round(geometry.height),
    FLOOR_TABLE_MIN_SIZE,
    FLOOR_TABLE_MAX_SIZE,
  );

  return {
    posX: clamp(
      Math.round(geometry.posX),
      0,
      FLOOR_PLAN_WIDTH - width,
    ),
    posY: clamp(
      Math.round(geometry.posY),
      0,
      FLOOR_PLAN_HEIGHT - height,
    ),
    width,
    height,
    shape: geometry.shape,
  };
}

export function clampTableLayout(layout: TableLayout): TableLayout {
  return { zoneId: layout.zoneId, ...clampTableGeometry(layout) };
}

export function defaultTableGeometry(
  posX = FLOOR_PLAN_MARGIN,
  posY = FLOOR_PLAN_MARGIN,
): TableGeometry {
  return {
    posX,
    posY,
    width: FLOOR_TABLE_DEFAULT_SIZE,
    height: FLOOR_TABLE_DEFAULT_SIZE,
    shape: "ROUND",
  };
}

function boxesOverlap(a: FloorBox, b: FloorBox): boolean {
  return (
    a.posX < b.posX + b.width &&
    a.posX + a.width > b.posX &&
    a.posY < b.posY + b.height &&
    a.posY + a.height > b.posY
  );
}

/**
 * Deterministic grid position used by the seed when it recreates a demo floor.
 *
 * `index` is the table's position inside its zone. The default of four columns
 * mirrors the backfill used by the floor-layout migration, so a freshly seeded
 * demo never shows all tables stacked at (0, 0).
 */
export function defaultGridTablePosition(
  index: number,
  columns = 4,
  size = FLOOR_TABLE_DEFAULT_SIZE,
): { posX: number; posY: number } {
  const safeColumns = Math.max(1, Math.floor(columns));
  const safeIndex = Math.max(0, Math.floor(index));
  const step = size + FLOOR_PLAN_GAP;

  return {
    posX: FLOOR_PLAN_MARGIN + (safeIndex % safeColumns) * step,
    posY: FLOOR_PLAN_MARGIN + Math.floor(safeIndex / safeColumns) * step,
  };
}

/**
 * Finds a free grid slot inside the zone canvas.
 *
 * New tables created from the classic CRUD form do not carry coordinates, so
 * the server places them on the first free slot instead of stacking everything
 * at (0, 0). If the grid is full, the top-left corner is used as a safe
 * fallback and the manager can drag the table manually.
 */
export function findAvailableTablePosition(
  existing: readonly FloorBox[],
  size = FLOOR_TABLE_DEFAULT_SIZE,
): { posX: number; posY: number } {
  const step = size + FLOOR_PLAN_GAP;
  const columns = Math.max(
    1,
    Math.floor(
      (FLOOR_PLAN_WIDTH - FLOOR_PLAN_MARGIN * 2 + FLOOR_PLAN_GAP) / step,
    ),
  );
  const rows = Math.max(
    1,
    Math.floor(
      (FLOOR_PLAN_HEIGHT - FLOOR_PLAN_MARGIN * 2 + FLOOR_PLAN_GAP) / step,
    ),
  );

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const candidate: FloorBox = {
        posX: FLOOR_PLAN_MARGIN + column * step,
        posY: FLOOR_PLAN_MARGIN + row * step,
        width: size,
        height: size,
      };

      if (!existing.some((box) => boxesOverlap(box, candidate))) {
        return { posX: candidate.posX, posY: candidate.posY };
      }
    }
  }

  return { posX: FLOOR_PLAN_MARGIN, posY: FLOOR_PLAN_MARGIN };
}
