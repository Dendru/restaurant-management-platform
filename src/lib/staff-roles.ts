/**
 * Staff roles and the coarse permissions attached to them.
 *
 * The role set is intentionally small: OWNER runs the restaurant and manages
 * staff, MANAGER runs daily operations, HOST works with reservations. Anything
 * more granular would quickly turn into a permission system we do not need.
 */

export const STAFF_ROLES = ["OWNER", "MANAGER", "HOST"] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  OWNER: "Владелец",
  MANAGER: "Менеджер",
  HOST: "Хостес",
};

export const STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  OWNER:
    "Полный доступ: бронирования, зал, аналитика, настройки и сотрудники.",
  MANAGER:
    "Бронирования, гости, схема зала и аналитика. Без настроек и сотрудников.",
  HOST: "Бронирования, гости и просмотр схемы зала. Без аналитики и изменений зала.",
};

export const ADMIN_PERMISSIONS = {
  reservations: STAFF_ROLES,
  floor: STAFF_ROLES,
  floorManage: ["OWNER", "MANAGER"],
  analytics: ["OWNER", "MANAGER"],
  settings: ["OWNER"],
  staff: ["OWNER"],
} as const satisfies Record<string, readonly StaffRole[]>;

export type AdminPermission = keyof typeof ADMIN_PERMISSIONS;

export function isStaffRole(value: unknown): value is StaffRole {
  return (
    typeof value === "string" &&
    (STAFF_ROLES as readonly string[]).includes(value)
  );
}

export function roleHasPermission(
  role: StaffRole,
  permission: AdminPermission,
): boolean {
  return (ADMIN_PERMISSIONS[permission] as readonly StaffRole[]).includes(role);
}

export function rolesForPermission(
  permission: AdminPermission,
): readonly StaffRole[] {
  return ADMIN_PERMISSIONS[permission];
}
