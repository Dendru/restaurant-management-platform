import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import {
  FLOOR_PLAN_HEIGHT,
  FLOOR_PLAN_WIDTH,
  FLOOR_TABLE_MAX_SIZE,
  FLOOR_TABLE_MIN_SIZE,
  clampTableLayout,
  snapFloorCoordinate,
  type FloorTableShape,
  type TableLayout,
} from "@/lib/floor-layout";
import type { SaveFloorLayoutInput } from "@/schemas/floor";
import type {
  AdminFloorData,
  AdminTableRow,
} from "@/server/services/admin-floor";
import { ApiRequestError } from "@/types/api";

const ZOOM_LEVELS = [0.5, 0.75, 1, 1.25] as const;
const DRAG_THRESHOLD_PX = 4;

interface FloorPlanProps {
  data: AdminFloorData;
  canEdit: boolean;
  onSave: (input: SaveFloorLayoutInput) => Promise<AdminFloorData>;
  onCreateTable: (zoneId: string) => void;
  onEditTable: (table: AdminTableRow) => void;
  onDeleteTable: (table: AdminTableRow) => void;
}

interface DragState {
  tableId: string;
  pointerId: number;
  grabX: number;
  grabY: number;
  startClientX: number;
  startClientY: number;
  clientX: number;
  clientY: number;
  zoneId: string | null;
  moved: boolean;
}

interface LayoutOverride {
  // Server zone at the moment of editing. If the table is moved by the CRUD
  // form later, the stale draft is ignored instead of overriding the server.
  baseZoneId: string;
  layout: TableLayout;
}

function serverLayout(table: AdminTableRow): TableLayout {
  return { zoneId: table.zone.id, ...table.layout };
}

function sameLayout(a: TableLayout, b: TableLayout): boolean {
  return (
    a.zoneId === b.zoneId &&
    a.posX === b.posX &&
    a.posY === b.posY &&
    a.width === b.width &&
    a.height === b.height &&
    a.shape === b.shape
  );
}

function formatTime(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: timezone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
}

function occupancyLabel(table: AdminTableRow, timezone: string): string {
  if (!table.isActive) return "Отключён";
  if (table.occupancy.status !== "OCCUPIED") return "Свободен";

  const reservation = table.occupancy.reservation;
  return reservation
    ? `Занят до ${formatTime(reservation.endsAt, timezone)}`
    : "Занят";
}

function floorPlanError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return "Сеанс завершён. Войдите снова.";
    if (error.status === 403) {
      return "Недостаточно прав для изменения схемы зала.";
    }
    return error.message;
  }

  return "Не удалось сохранить схему. Попробуйте ещё раз.";
}

export function FloorPlan({
  data,
  canEdit,
  onSave,
  onCreateTable,
  onEditTable,
  onDeleteTable,
}: FloorPlanProps) {
  const [overrides, setOverrides] = useState<Record<string, LayoutOverride>>(
    {},
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dragView, setDragView] = useState<DragState | null>(null);

  const dragRef = useRef<DragState | null>(null);
  const zoneElements = useRef(new Map<string, HTMLDivElement>());

  const tablesById = useMemo(
    () => new Map(data.tables.map((table) => [table.id, table])),
    [data.tables],
  );

  const mergedLayout = useCallback(
    (table: AdminTableRow): TableLayout => {
      const override = overrides[table.id];
      return override && override.baseZoneId === table.zone.id
        ? override.layout
        : serverLayout(table);
    },
    [overrides],
  );

  const dirtyTables = useMemo(
    () =>
      data.tables.filter((table) => {
        const override = overrides[table.id];
        return (
          override &&
          override.baseZoneId === table.zone.id &&
          !sameLayout(override.layout, serverLayout(table))
        );
      }),
    [data.tables, overrides],
  );

  const selectedTable = selectedId
    ? (tablesById.get(selectedId) ?? null)
    : null;
  const selectedLayout = selectedTable ? mergedLayout(selectedTable) : null;

  // Escape cancels a drag that is still in progress.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || !dragRef.current) return;
      dragRef.current = null;
      setDragView(null);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const registerZone = useCallback(
    (zoneId: string, element: HTMLDivElement | null) => {
      if (element) zoneElements.current.set(zoneId, element);
      else zoneElements.current.delete(zoneId);
    },
    [],
  );

  const findZoneAtPoint = useCallback(
    (clientX: number, clientY: number): string | null => {
      for (const zone of data.zones) {
        const element = zoneElements.current.get(zone.id);
        if (!element) continue;
        const rect = element.getBoundingClientRect();

        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          return zone.id;
        }
      }

      return null;
    },
    [data.zones],
  );

  function setLayout(table: AdminTableRow, next: TableLayout) {
    const clamped = clampTableLayout(next);

    setOverrides((current) => {
      if (sameLayout(clamped, serverLayout(table))) {
        if (!(table.id in current)) return current;
        const copy = { ...current };
        delete copy[table.id];
        return copy;
      }

      return {
        ...current,
        [table.id]: { baseZoneId: table.zone.id, layout: clamped },
      };
    });
  }

  function updateLayout(
    table: AdminTableRow,
    patch: Partial<TableLayout>,
  ) {
    setLayout(table, { ...mergedLayout(table), ...patch });
  }

  function handlePointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    table: AdminTableRow,
  ) {
    if (event.button !== 0) return;

    setSelectedId(table.id);
    setSaveError(null);

    if (!canEdit) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const drag: DragState = {
      tableId: table.id,
      pointerId: event.pointerId,
      grabX: (event.clientX - rect.left) / zoom,
      grabY: (event.clientY - rect.top) / zoom,
      startClientX: event.clientX,
      startClientY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      zoneId: table.zone.id,
      moved: false,
    };

    dragRef.current = drag;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const moved =
      drag.moved ||
      Math.abs(event.clientX - drag.startClientX) > DRAG_THRESHOLD_PX ||
      Math.abs(event.clientY - drag.startClientY) > DRAG_THRESHOLD_PX;

    const next: DragState = {
      ...drag,
      clientX: event.clientX,
      clientY: event.clientY,
      moved,
      zoneId: findZoneAtPoint(event.clientX, event.clientY),
    };

    dragRef.current = next;
    setDragView(next);
  }

  function finishDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    commit: boolean,
  ) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    dragRef.current = null;
    setDragView(null);

    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (!commit || !drag.moved) return;

    const table = tablesById.get(drag.tableId);
    const targetZoneId = findZoneAtPoint(event.clientX, event.clientY);
    if (!table || !targetZoneId) return;

    const zoneElement = zoneElements.current.get(targetZoneId);
    if (!zoneElement) return;

    const rect = zoneElement.getBoundingClientRect();
    const base = mergedLayout(table);

    setLayout(table, {
      zoneId: targetZoneId,
      posX: snapFloorCoordinate(
        (event.clientX - rect.left) / zoom - drag.grabX,
      ),
      posY: snapFloorCoordinate(
        (event.clientY - rect.top) / zoom - drag.grabY,
      ),
      width: base.width,
      height: base.height,
      shape: base.shape,
    });
  }

  function nudgeTable(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    table: AdminTableRow,
  ) {
    if (!canEdit) return;

    const step = event.shiftKey ? 40 : 8;
    const base = mergedLayout(table);
    let patch: Partial<TableLayout> | null = null;

    if (event.key === "ArrowLeft") patch = { posX: base.posX - step };
    if (event.key === "ArrowRight") patch = { posX: base.posX + step };
    if (event.key === "ArrowUp") patch = { posY: base.posY - step };
    if (event.key === "ArrowDown") patch = { posY: base.posY + step };

    if (!patch) return;
    event.preventDefault();
    setSelectedId(table.id);
    updateLayout(table, patch);
  }

  async function saveLayout() {
    if (!canEdit || dirtyTables.length === 0 || saving) return;

    setSaving(true);
    setSaveError(null);

    try {
      await onSave({
        tables: dirtyTables.map((table) => {
          const layout = mergedLayout(table);
          return {
            id: table.id,
            zoneId: layout.zoneId,
            posX: layout.posX,
            posY: layout.posY,
            width: layout.width,
            height: layout.height,
            shape: layout.shape,
          };
        }),
      });
      setOverrides({});
    } catch (error) {
      setSaveError(floorPlanError(error));
    } finally {
      setSaving(false);
    }
  }

  const draggingTable = dragView
    ? (tablesById.get(dragView.tableId) ?? null)
    : null;
  const draggingLayout = draggingTable ? mergedLayout(draggingTable) : null;

  if (data.zones.length === 0) {
    return (
      <div className="border border-border bg-white p-6 text-sm text-secondary">
        Зал ещё не размечен. Создайте первую зону, чтобы добавлять столы на
        схему.
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-[#c9c4ba] bg-white" />
            Свободен
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-[#c8963e] bg-[#fbf0dd]" />
            Занят
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border border-dashed border-[#b8b2a8] bg-[#f3f2ef]" />
            Отключён
          </span>
        </div>

        <div className="flex items-center gap-1" aria-label="Масштаб схемы">
          <button
            type="button"
            className="button-secondary min-h-8 min-w-8 px-2 py-1 text-xs"
            aria-label="Уменьшить масштаб"
            disabled={zoom <= ZOOM_LEVELS[0]}
            onClick={() =>
              setZoom((current) => {
                const index = ZOOM_LEVELS.indexOf(
                  current as (typeof ZOOM_LEVELS)[number],
                );
                return ZOOM_LEVELS[Math.max(0, index - 1)];
              })
            }
          >
            −
          </button>
          <button
            type="button"
            className="min-h-8 min-w-14 px-2 py-1 text-xs font-medium tabular-nums text-secondary"
            onClick={() => setZoom(1)}
            title="Сбросить масштаб"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="button-secondary min-h-8 min-w-8 px-2 py-1 text-xs"
            aria-label="Увеличить масштаб"
            disabled={zoom >= ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
            onClick={() =>
              setZoom((current) => {
                const index = ZOOM_LEVELS.indexOf(
                  current as (typeof ZOOM_LEVELS)[number],
                );
                return ZOOM_LEVELS[
                  Math.min(ZOOM_LEVELS.length - 1, index + 1)
                ];
              })
            }
          >
            +
          </button>
        </div>
      </div>

      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-border bg-white px-4 py-3">
          <p className="text-xs text-secondary" role="status">
            {dirtyTables.length > 0
              ? `Несохранённых изменений: ${dirtyTables.length}`
              : "Все изменения сохранены"}
            <span className="mt-1 block text-[11px]">
              Перетащите стол мышью или пальцем, стрелки двигают выбранный стол.
              Esc отменяет перемещение.
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="button-secondary min-h-9 px-3 py-1.5 text-xs"
              disabled={dirtyTables.length === 0 || saving}
              onClick={() => {
                setOverrides({});
                setSaveError(null);
              }}
            >
              Отменить изменения
            </button>
            <button
              type="button"
              className="button-primary min-h-9 px-3 py-1.5 text-xs"
              disabled={dirtyTables.length === 0 || saving}
              onClick={() => void saveLayout()}
            >
              {saving ? "Сохраняем…" : "Сохранить схему"}
            </button>
          </div>
        </div>
      )}

      {saveError && (
        <p
          className="mt-3 border-l-2 border-red-700 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          {saveError}
        </p>
      )}

      {!canEdit && (
        <p className="mt-3 border-l-2 border-primary bg-primary/10 px-4 py-3 text-sm">
          Схема доступна для просмотра. Изменять зал могут владелец и менеджер.
        </p>
      )}

      <div className="mt-4 space-y-6">
        {data.zones.map((zone) => {
          const zoneTables = data.tables.filter(
            (table) => mergedLayout(table).zoneId === zone.id,
          );
          const occupiedCount = zoneTables.filter(
            (table) => table.isActive && table.occupancy.status === "OCCUPIED",
          ).length;
          const isDropTarget =
            dragView?.moved && dragView.zoneId === zone.id;

          return (
            <section
              key={zone.id}
              aria-label={`Зона «${zone.name}»`}
              className={`border bg-white ${isDropTarget ? "border-primary ring-2 ring-primary/25" : "border-border"}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                <div>
                  <h3 className="font-serif text-xl">
                    {zone.name}
                    {!zone.isActive && (
                      <span className="status-label status-cancelled ml-2">
                        Отключена
                      </span>
                    )}
                  </h3>
                  <p className="mt-1 text-xs text-secondary">
                    {zoneTables.length} столов · занято {occupiedCount}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="button-secondary min-h-8 px-2.5 py-1 text-xs"
                    onClick={() => onCreateTable(zone.id)}
                  >
                    + Стол в зону
                  </button>
                )}
              </div>

              <div className="overflow-auto p-3">
                <div
                  className="relative"
                  style={{
                    width: FLOOR_PLAN_WIDTH * zoom,
                    height: FLOOR_PLAN_HEIGHT * zoom,
                  }}
                >
                  <div
                    ref={(element) => registerZone(zone.id, element)}
                    className="floor-canvas absolute left-0 top-0 origin-top-left overflow-hidden border border-border"
                    style={{
                      width: FLOOR_PLAN_WIDTH,
                      height: FLOOR_PLAN_HEIGHT,
                      transform: `scale(${zoom})`,
                    }}
                  >
                    {zoneTables.length === 0 && (
                      <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-secondary">
                        В этой зоне пока нет столов.
                      </p>
                    )}

                    {zoneTables.map((table) => {
                      const layout = mergedLayout(table);
                      const selected = table.id === selectedId;
                      const compact =
                        layout.width < 76 || layout.height < 76;
                      const occupied =
                        table.isActive &&
                        table.occupancy.status === "OCCUPIED";

                      return (
                        <button
                          key={table.id}
                          type="button"
                          aria-pressed={selected}
                          aria-label={`${table.name}, ${table.capacity} мест, ${occupancyLabel(table, data.timezone)}`}
                          title={`${table.name} · ${table.capacity} мест · ${occupancyLabel(table, data.timezone)}`}
                          className={`floor-table absolute flex select-none flex-col items-center justify-center overflow-hidden px-1 text-center ${
                            selected ? "floor-table-selected" : ""
                          } ${occupied ? "floor-table-occupied" : ""} ${
                            table.isActive ? "" : "floor-table-inactive"
                          } ${canEdit ? "cursor-grab active:cursor-grabbing" : "cursor-default"}`}
                          style={{
                            left: layout.posX,
                            top: layout.posY,
                            width: layout.width,
                            height: layout.height,
                            borderRadius:
                              layout.shape === "ROUND" ? "9999px" : "5px",
                            touchAction: canEdit ? "none" : undefined,
                            opacity:
                              dragView?.moved &&
                              dragView.tableId === table.id
                                ? 0.3
                                : undefined,
                          }}
                          onPointerDown={(event) =>
                            handlePointerDown(event, table)
                          }
                          onPointerMove={handlePointerMove}
                          onPointerUp={(event) => finishDrag(event, true)}
                          onPointerCancel={(event) => finishDrag(event, false)}
                          onClick={() => setSelectedId(table.id)}
                          onKeyDown={(event) => nudgeTable(event, table)}
                        >
                          <span className="max-w-full truncate text-[11px] font-semibold leading-tight">
                            {table.name}
                          </span>
                          {!compact && (
                            <>
                              <span className="text-[10px] leading-tight text-secondary">
                                {table.capacity} мест
                              </span>
                              <span className="mt-0.5 max-w-full truncate text-[9px] leading-tight">
                                {table.isActive
                                  ? table.occupancy.status === "OCCUPIED"
                                    ? "Занят"
                                    : "Свободен"
                                  : "Отключён"}
                              </span>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {selectedTable && selectedLayout && (
        <section
          className="mt-4 border border-border bg-white p-4"
          aria-label="Выбранный стол"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{selectedTable.name}</p>
              <p className="mt-1 text-xs text-secondary">
                {selectedTable.zone.name} · {selectedTable.capacity} мест ·{" "}
                {occupancyLabel(selectedTable, data.timezone)}
              </p>
              {selectedTable.occupancy.reservation && (
                <p className="mt-1 text-xs text-secondary">
                  Бронь{" "}
                  {formatTime(
                    selectedTable.occupancy.reservation.startsAt,
                    data.timezone,
                  )}
                  –
                  {formatTime(
                    selectedTable.occupancy.reservation.endsAt,
                    data.timezone,
                  )}{" "}
                  · {selectedTable.occupancy.reservation.guestCount} гостей
                </p>
              )}
            </div>
            <button
              type="button"
              className="button-secondary min-h-8 px-2.5 py-1 text-xs"
              onClick={() => setSelectedId(null)}
            >
              Снять выделение
            </button>
          </div>

          {canEdit && (
            <>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="field-label">Форма</p>
                  <div className="flex gap-2">
                    {(
                      [
                        ["ROUND", "Круглый"],
                        ["RECT", "Прямой"],
                      ] as const satisfies readonly [
                        FloorTableShape,
                        string,
                      ][]
                    ).map(([shape, label]) => (
                      <button
                        key={shape}
                        type="button"
                        className={`slot-button min-h-9 flex-1 px-2 py-1 text-xs ${
                          selectedLayout.shape === shape
                            ? "slot-button-selected"
                            : ""
                        }`}
                        aria-pressed={selectedLayout.shape === shape}
                        onClick={() => updateLayout(selectedTable, { shape })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <label>
                  <span className="field-label">
                    Ширина · {selectedLayout.width}
                  </span>
                  <input
                    type="range"
                    className="w-full accent-[var(--primary)]"
                    min={FLOOR_TABLE_MIN_SIZE}
                    max={FLOOR_TABLE_MAX_SIZE}
                    step={8}
                    value={selectedLayout.width}
                    onChange={(event) =>
                      updateLayout(selectedTable, {
                        width: Number(event.target.value),
                      })
                    }
                  />
                </label>

                <label>
                  <span className="field-label">
                    Высота · {selectedLayout.height}
                  </span>
                  <input
                    type="range"
                    className="w-full accent-[var(--primary)]"
                    min={FLOOR_TABLE_MIN_SIZE}
                    max={FLOOR_TABLE_MAX_SIZE}
                    step={8}
                    value={selectedLayout.height}
                    onChange={(event) =>
                      updateLayout(selectedTable, {
                        height: Number(event.target.value),
                      })
                    }
                  />
                </label>

                <label>
                  <span className="field-label">Зона</span>
                  <select
                    className="field-control"
                    value={selectedLayout.zoneId}
                    onChange={(event) =>
                      updateLayout(selectedTable, {
                        zoneId: event.target.value,
                      })
                    }
                  >
                    {data.zones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name}
                        {zone.isActive ? "" : " (отключена)"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="button-secondary min-h-9 px-3 py-1.5 text-xs"
                  disabled={saving}
                  onClick={() => onEditTable(selectedTable)}
                >
                  Название и вместимость
                </button>
                <button
                  type="button"
                  className="button-secondary min-h-9 px-3 py-1.5 text-xs text-red-800"
                  disabled={saving}
                  onClick={() => onDeleteTable(selectedTable)}
                >
                  Удалить стол
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {dragView?.moved && draggingTable && draggingLayout && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 flex items-center justify-center border-2 border-primary bg-[#fbf0dd] px-2 text-center text-xs font-semibold shadow-lg"
          style={{
            left: dragView.clientX - dragView.grabX * zoom,
            top: dragView.clientY - dragView.grabY * zoom,
            width: draggingLayout.width * zoom,
            height: draggingLayout.height * zoom,
            borderRadius:
              draggingLayout.shape === "ROUND" ? "9999px" : "5px",
          }}
        >
          {draggingTable.name}
        </div>
      )}
    </div>
  );
}
