import { TECH_ROLES, type TechRole } from "@/lib/tech/roster";

/** What each role may do. Safe to use in the browser. */

export const PERMISSIONS = [
  { key: "seeCosts", label: "See costs and inventory value", hint: "" },
  { key: "editItems", label: "Add and edit items and categories", hint: "" },
  { key: "editVendors", label: "Add and edit vendors", hint: "Includes adding a new vendor while receiving." },
  { key: "importStock", label: "Import a starting list", hint: "Also needs See costs." },
  { key: "runCounts", label: "Start and finish the monthly count", hint: "Also needs See expected numbers." },
  { key: "seeExpected", label: "See expected numbers during a count", hint: "" },
  { key: "changeSettings", label: "Change settings", hint: "" },
  { key: "managePeople", label: "Manage people", hint: "Admins only. This cannot be changed." },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];
export type PermissionSet = Record<Permission, boolean>;
export type PermissionTable = Record<TechRole, PermissionSet>;

export const PERMISSION_KEYS: Permission[] = PERMISSIONS.map((row) => row.key);

/** A permission that exposes what another one guards. */
export const NEEDS: Partial<Record<Permission, Permission>> = { importStock: "seeCosts", runCounts: "seeExpected" };

export const isPermission = (value: unknown): value is Permission => PERMISSION_KEYS.includes(value as Permission);
export const isRole = (value: unknown): value is TechRole => (TECH_ROLES as readonly unknown[]).includes(value);
export const permissionLabel = (key: Permission) => PERMISSIONS.find((row) => row.key === key)!.label;
export const isLocked = (key: Permission) => key === "managePeople";

/** How the app behaved before permissions could be changed. */
export function defaultPermissions(role: string | undefined): PermissionSet {
  const admin = role === "admin";
  return {
    seeCosts: admin || role === "office" || role === "service_manager",
    editItems: admin,
    editVendors: isRole(role),
    importStock: admin,
    runCounts: admin,
    seeExpected: admin,
    changeSettings: admin,
    managePeople: admin,
  };
}

export function resolvePermissions(role: TechRole, stored?: Partial<Record<Permission, unknown>> | null): PermissionSet {
  const set = defaultPermissions(role);
  for (const key of PERMISSION_KEYS) {
    const value = stored && typeof stored === "object" ? stored[key] : undefined;
    if (!isLocked(key) && typeof value === "boolean") set[key] = value;
  }
  for (const [key, need] of Object.entries(NEEDS) as [Permission, Permission][]) if (!set[need]) set[key] = false;
  return set;
}

export function resolveTable(stored?: Partial<Record<TechRole, Partial<PermissionSet>>> | null): PermissionTable {
  return Object.fromEntries(TECH_ROLES.map((role) => [role, resolvePermissions(role, stored?.[role])])) as PermissionTable;
}

/** Flips one switch and carries the linked ones along. */
export function flipPermission(set: PermissionSet, key: Permission, on: boolean): PermissionSet {
  if (isLocked(key)) return set;
  const next = { ...set, [key]: on };
  for (const [dependent, need] of Object.entries(NEEDS) as [Permission, Permission][]) {
    if (on && key === dependent) next[need] = true;
    if (!on && key === need) next[dependent] = false;
  }
  return next;
}

/** A signed-in person, or a bare role for the defaults. */
export type Viewer = string | { role: string; permissions?: PermissionSet } | null | undefined;

export function can(viewer: Viewer, key: Permission): boolean {
  if (!viewer) return false;
  if (typeof viewer === "string") return defaultPermissions(viewer)[key];
  return (viewer.permissions ?? defaultPermissions(viewer.role))[key] === true;
}
