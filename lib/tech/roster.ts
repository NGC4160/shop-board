export const TECH_ROLES = ["admin", "tech", "service_manager", "office"] as const;

export type TechRole = (typeof TECH_ROLES)[number];

export type TechPerson = {
  id: string;
  name: string;
  role: TechRole;
  /** Housecall Pro employee display name used to match assigned jobs. */
  hcpName: string;
  email: string;
};

const DEFAULT_PEOPLE: Omit<TechPerson, "email">[] = [
  { id: "ryan-white", name: "Ryan White", role: "admin", hcpName: "Ryan White" },
  { id: "christine-white", name: "Christine White", role: "admin", hcpName: "Christine White" },
  { id: "marlon-gray", name: "Marlon Gray", role: "tech", hcpName: "Marlon Gray" },
  { id: "hayden-silva", name: "Hayden Silva", role: "tech", hcpName: "Hayden Silva" },
  { id: "service-manager", name: "Service Manager", role: "service_manager", hcpName: "Service Manager" },
  { id: "office-staff", name: "Office Staff", role: "office", hcpName: "Office Staff" },
];

function envEmail(id: string, env: NodeJS.ProcessEnv): string {
  const key = `TECH_APP_EMAIL_${id.replace(/-/g, "_").toUpperCase()}`;
  return env[key]?.trim().toLowerCase() ?? "";
}

/**
 * Launch roster. Emails come from env so they are never committed.
 * TECH_APP_EMAIL_RYAN_WHITE, TECH_APP_EMAIL_CHRISTINE_WHITE,
 * TECH_APP_EMAIL_MARLON_GRAY, TECH_APP_EMAIL_HAYDEN_SILVA,
 * TECH_APP_EMAIL_SERVICE_MANAGER, TECH_APP_EMAIL_OFFICE_STAFF.
 */
export function techRoster(env: NodeJS.ProcessEnv = process.env): TechPerson[] {
  return DEFAULT_PEOPLE.map((person) => ({
    ...person,
    email: envEmail(person.id, env),
  }));
}

export function findPersonById(id: string, env: NodeJS.ProcessEnv = process.env): TechPerson | null {
  return techRoster(env).find((person) => person.id === id) ?? null;
}

export function findPersonByEmail(
  email: string,
  env: NodeJS.ProcessEnv = process.env,
): TechPerson | null {
  const needle = email.trim().toLowerCase();
  if (!needle) return null;
  return techRoster(env).find((person) => person.email && person.email === needle) ?? null;
}

export function isAdmin(person: Pick<TechPerson, "role"> | null | undefined): boolean {
  return person?.role === "admin";
}

export function isServiceManager(person: Pick<TechPerson, "role"> | null | undefined): boolean {
  return person?.role === "service_manager";
}

export function isOfficeStaff(person: Pick<TechPerson, "role"> | null | undefined): boolean {
  return person?.role === "office";
}

/** Service manager area. Admins can open it to cover the shop. */
export function canUseManagerApp(person: Pick<TechPerson, "role"> | null | undefined): boolean {
  return person?.role === "admin" || person?.role === "service_manager";
}

/** Office thread view. Admins can open it. */
export function canUseOfficeApp(person: Pick<TechPerson, "role"> | null | undefined): boolean {
  return person?.role === "admin" || person?.role === "office";
}

export function canUseThreadApp(person: Pick<TechPerson, "role"> | null | undefined): boolean {
  return canUseManagerApp(person) || canUseOfficeApp(person);
}

export function homePathForRole(role: TechRole | string | undefined): string {
  if (role === "service_manager") return "/manager";
  if (role === "office") return "/office";
  if (role === "admin") return "/manager";
  return "/tech";
}
