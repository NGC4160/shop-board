export const TECH_ROLES = ["admin", "tech"] as const;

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
];

function envEmail(id: string, env: NodeJS.ProcessEnv): string {
  const key = `TECH_APP_EMAIL_${id.replace(/-/g, "_").toUpperCase()}`;
  return env[key]?.trim().toLowerCase() ?? "";
}

/**
 * Launch roster. Emails come from env so they are never committed.
 * TECH_APP_EMAIL_RYAN_WHITE, TECH_APP_EMAIL_CHRISTINE_WHITE,
 * TECH_APP_EMAIL_MARLON_GRAY, TECH_APP_EMAIL_HAYDEN_SILVA.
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
