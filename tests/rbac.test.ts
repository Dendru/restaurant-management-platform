import { describe, expect, it } from "vitest";
import {
  ADMIN_PERMISSIONS,
  isStaffRole,
  roleHasPermission,
  rolesForPermission,
  STAFF_ROLES,
  type AdminPermission,
  type StaffRole,
} from "@/lib/staff-roles";

const expected: Record<StaffRole, Record<AdminPermission, boolean>> = {
  OWNER: {
    reservations: true,
    floor: true,
    floorManage: true,
    settings: true,
    staff: true,
  },
  MANAGER: {
    reservations: true,
    floor: true,
    floorManage: true,
    settings: false,
    staff: false,
  },
  HOST: {
    reservations: true,
    floor: true,
    floorManage: false,
    settings: false,
    staff: false,
  },
};

describe("staff role matrix", () => {
  it("exposes exactly the three product roles", () => {
    expect([...STAFF_ROLES]).toEqual(["OWNER", "MANAGER", "HOST"]);
    expect(isStaffRole("OWNER")).toBe(true);
    expect(isStaffRole("ADMIN")).toBe(false);
  });

  it.each(STAFF_ROLES)("grants %s exactly the documented sections", (role) => {
    for (const permission of Object.keys(expected[role]) as AdminPermission[]) {
      expect(roleHasPermission(role, permission)).toBe(
        expected[role][permission],
      );
    }
  });

  it("keeps settings and staff management owner-only", () => {
    expect(rolesForPermission("settings")).toEqual(["OWNER"]);
    expect(rolesForPermission("staff")).toEqual(["OWNER"]);
    expect(rolesForPermission("floor")).toEqual([
      "OWNER",
      "MANAGER",
      "HOST",
    ]);
    expect(rolesForPermission("floorManage")).toEqual(["OWNER", "MANAGER"]);
    expect(rolesForPermission("reservations")).toEqual([
      "OWNER",
      "MANAGER",
      "HOST",
    ]);
  });

  it("lets hosts read the floor without managing it", () => {
    expect(roleHasPermission("HOST", "floor")).toBe(true);
    expect(roleHasPermission("HOST", "floorManage")).toBe(false);
    expect(roleHasPermission("MANAGER", "floorManage")).toBe(true);
    expect(roleHasPermission("OWNER", "floorManage")).toBe(true);
  });

  it("defines only the coarse permission keys", () => {
    expect(Object.keys(ADMIN_PERMISSIONS).sort()).toEqual([
      "floor",
      "floorManage",
      "reservations",
      "settings",
      "staff",
    ]);
  });
});
