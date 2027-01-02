import { randomBytes } from "node:crypto";
import { roleName } from "@/lib/plain-copy";
import { flipPermission, isLocked, isPermission, isRole, PERMISSION_KEYS, permissionLabel, resolveTable, type PermissionTable } from "@/lib/people/permissions";
import { techRoster, type TechPerson, type TechRole } from "@/lib/tech/roster";

/** The staff list and what each role may do. Pure changes; storage is in store.ts. */

export type Person = TechPerson & {
  active: boolean;
  /** Goes up each time access is turned off, which ends every earlier session. */
  sessionVersion: number;
  createdAt: number;
  updatedAt: number;
  deactivatedAt: number | null;
};

export type PeopleChange = { id: string; at: number; actorId: string; actorName: string; what: string };

export type PeopleDocument = {
  version: 1;
  revision: number;
  updatedAt: number;
  people: Person[];
  permissions: PermissionTable;
  history: PeopleChange[];
};

export type SignedIn = TechPerson & { permissions: PermissionTable[TechRole]; sessionVersion: number };
type Actor = Pick<TechPerson, "id" | "name">;
export type PeopleResult<T = Person> = { ok: true; doc: PeopleDocument; value: T } | { ok: false; error: string; status: number };

const HISTORY_KEEP = 1000;
const NAME_MAX = 80;
const EMAIL_MAX = 200;

const newId = () => randomBytes(8).toString("hex");
const fail = (error: string, status = 400) => ({ ok: false as const, error, status });
const text = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
const isActiveAdmin = (person: Person) => person.active && person.role === "admin";

function seedPeople(env: NodeJS.ProcessEnv): Person[] {
  return techRoster(env).map((person) => ({ ...person, active: true, sessionVersion: 0, createdAt: 0, updatedAt: 0, deactivatedAt: null }));
}

/**
 * Reads a stored document. A missing or empty one gives the starting roster,
 * and so does one with no active admin, so admins are never locked out.
 */
export function readPeopleDocument(raw: unknown, env: NodeJS.ProcessEnv = process.env): PeopleDocument {
  const doc = (raw && typeof raw === "object" ? raw : {}) as Partial<PeopleDocument>;
  const seed = seedPeople(env);
  const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  const seen = new Set<string>();
  let people: Person[] = [];
  for (const row of Array.isArray(doc.people) ? (doc.people as Partial<Person>[]) : []) {
    if (!row || typeof row.id !== "string" || !row.id || seen.has(row.id) || !isRole(row.role) || !text(row.name)) continue;
    seen.add(row.id);
    const starter = seed.find((person) => person.id === row.id);
    people.push({
      id: row.id,
      name: text(row.name),
      role: row.role,
      hcpName: text(row.hcpName),
      // An email set up later for a starting person still works.
      email: text(row.email).toLowerCase() || starter?.email || "",
      active: row.active !== false,
      sessionVersion: num(row.sessionVersion),
      createdAt: num(row.createdAt),
      updatedAt: num(row.updatedAt),
      deactivatedAt: typeof row.deactivatedAt === "number" ? row.deactivatedAt : null,
    });
  }
  if (people.length === 0) people = seed;
  else if (!people.some(isActiveAdmin)) {
    const rescue = seed.filter(isActiveAdmin).map((admin) => ({ ...admin, sessionVersion: people.find((p) => p.id === admin.id)?.sessionVersion ?? 0 }));
    people = [...rescue, ...people.filter((person) => !rescue.some((admin) => admin.id === person.id))];
  }
  return {
    version: 1,
    revision: num(doc.revision),
    updatedAt: num(doc.updatedAt),
    people,
    permissions: resolveTable(doc.permissions),
    history: Array.isArray(doc.history) ? doc.history.filter((row) => row && typeof row.what === "string") : [],
  };
}

export const activePeople = (doc: PeopleDocument) => doc.people.filter((person) => person.active);
export const findActive = (doc: PeopleDocument, id: unknown) => activePeople(doc).find((person) => person.id === id) ?? null;
export function findActiveByEmail(doc: PeopleDocument, email: unknown): Person | null {
  const needle = text(email).toLowerCase();
  return needle ? (activePeople(doc).find((person) => person.email === needle) ?? null) : null;
}

export function signedIn(doc: PeopleDocument, person: Person): SignedIn {
  const { id, name, role, hcpName, email, sessionVersion } = person;
  return { id, name, role, hcpName, email, sessionVersion, permissions: doc.permissions[role] };
}

export function logChange(doc: PeopleDocument, actor: Actor, what: string, now: number): PeopleDocument {
  const entry = { id: newId(), at: now, actorId: actor.id, actorName: actor.name, what };
  return { ...doc, revision: doc.revision + 1, updatedAt: now, history: [...doc.history, entry].slice(-HISTORY_KEEP) };
}

/** Checked again inside the write, in case the actor lost access a moment ago. */
export function actorProblem(doc: PeopleDocument, actor: Actor): { ok: false; error: string; status: number } | null {
  const current = findActive(doc, actor.id);
  return current && doc.permissions[current.role].managePeople ? null : fail("Only an admin can manage people.", 403);
}

function readEmail(doc: PeopleDocument, value: unknown, selfId: string): { ok: true; email: string } | { ok: false; error: string; status: number } {
  const email = text(value).toLowerCase();
  if (!email) return fail("Enter a work email.");
  if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Enter a work email like name@example.com.");
  const other = doc.people.find((person) => person.id !== selfId && person.email === email);
  if (other) return fail(other.active ? `${other.name} already uses that email.` : `${other.name} already uses that email. Turn their access back on instead.`, 409);
  return { ok: true, email };
}

function readName(value: unknown, label: string, required: boolean): { ok: true; name: string } | { ok: false; error: string; status: number } {
  const name = text(value);
  if (required && !name) return fail(`Enter ${label}.`);
  if (name.length > NAME_MAX) return fail(`Keep ${label} to ${NAME_MAX} characters.`);
  return { ok: true, name };
}

export type PersonInput = { name?: unknown; email?: unknown; role?: unknown; hcpName?: unknown };

export function addPerson(doc: PeopleDocument, input: PersonInput, actor: Actor, now = Date.now()): PeopleResult {
  const denied = actorProblem(doc, actor);
  if (denied) return denied;
  const name = readName(input.name, "a name", true);
  if (!name.ok) return name;
  const email = readEmail(doc, input.email, "");
  if (!email.ok) return email;
  if (!isRole(input.role)) return fail("Choose a role.");
  const hcp = readName(input.hcpName, "the Housecall Pro name", false);
  if (!hcp.ok) return hcp;
  const slug = name.name.normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "person";
  const person: Person = {
    id: `${slug}-${newId().slice(0, 8)}`,
    name: name.name,
    role: input.role,
    hcpName: hcp.name,
    email: email.email,
    active: true,
    sessionVersion: 0,
    createdAt: now,
    updatedAt: now,
    deactivatedAt: null,
  };
  return { ok: true, doc: logChange({ ...doc, people: [...doc.people, person] }, actor, `Added ${person.name} as ${roleName(person.role)}`, now), value: person };
}

/** Why this person cannot stop being an active admin, if so. */
export function removalProblem(doc: PeopleDocument, person: Person, actor: Actor): string {
  if (isActiveAdmin(person) && doc.people.filter(isActiveAdmin).length <= 1) return "At least one admin must keep access. Make someone else an admin first.";
  if (person.id === actor.id) return "You cannot remove your own access. Ask another admin to do it.";
  return "";
}

const replace = (doc: PeopleDocument, next: Person): PeopleDocument => ({ ...doc, people: doc.people.map((row) => (row.id === next.id ? next : row)) });

export function updatePerson(doc: PeopleDocument, id: unknown, input: PersonInput, actor: Actor, now = Date.now()): PeopleResult {
  const denied = actorProblem(doc, actor);
  if (denied) return denied;
  const person = doc.people.find((row) => row.id === id);
  if (!person) return fail("That person is not on the staff list.", 404);
  const next = { ...person, updatedAt: now };
  const notes: string[] = [];
  if (input.role !== undefined && input.role !== person.role) {
    if (!isRole(input.role)) return fail("Choose a role.");
    const problem = removalProblem(doc, person, actor);
    if (problem) return fail(problem, 409);
    next.role = input.role;
    notes.push(`Changed ${person.name} from ${roleName(person.role)} to ${roleName(next.role)}`);
  }
  if (input.name !== undefined) {
    const name = readName(input.name, "a name", true);
    if (!name.ok) return name;
    if (name.name !== person.name) notes.push(`Renamed ${person.name} to ${name.name}`);
    next.name = name.name;
  }
  if (input.email !== undefined && text(input.email).toLowerCase() !== person.email) {
    const email = readEmail(doc, input.email, person.id);
    if (!email.ok) return email;
    next.email = email.email;
    // Addresses stay out of the log.
    notes.push(`Changed the work email for ${next.name}`);
  }
  if (input.hcpName !== undefined) {
    const hcp = readName(input.hcpName, "the Housecall Pro name", false);
    if (!hcp.ok) return hcp;
    if (hcp.name !== person.hcpName) notes.push(`Changed the Housecall Pro name for ${next.name}`);
    next.hcpName = hcp.name;
  }
  if (notes.length === 0) return fail("Nothing changed.");
  return { ok: true, doc: logChange(replace(doc, next), actor, notes.join(". "), now), value: next };
}

export function setAccess(doc: PeopleDocument, id: unknown, active: boolean, actor: Actor, now = Date.now()): PeopleResult {
  const denied = actorProblem(doc, actor);
  if (denied) return denied;
  const person = doc.people.find((row) => row.id === id);
  if (!person) return fail("That person is not on the staff list.", 404);
  if (person.active === active) return fail(`${person.name}'s access is already ${active ? "on" : "off"}.`, 409);
  if (!active) {
    const problem = removalProblem(doc, person, actor);
    if (problem) return fail(problem, 409);
  }
  const next: Person = { ...person, active, updatedAt: now, deactivatedAt: active ? null : now, sessionVersion: person.sessionVersion + (active ? 0 : 1) };
  return { ok: true, doc: logChange(replace(doc, next), actor, `Turned ${active ? "on" : "off"} access for ${person.name}`, now), value: next };
}

export function setPermission(doc: PeopleDocument, role: unknown, key: unknown, on: unknown, actor: Actor, now = Date.now()): PeopleResult<PermissionTable> {
  const denied = actorProblem(doc, actor);
  if (denied) return denied;
  if (!isRole(role) || !isPermission(key) || typeof on !== "boolean") return fail("That did not work. Reload the page and try again.");
  if (isLocked(key)) return fail("Managing people is for admins only and cannot be changed.", 409);
  const before = doc.permissions[role];
  const after = flipPermission(before, key, on);
  const changed = PERMISSION_KEYS.filter((k) => before[k] !== after[k]);
  if (changed.length === 0) return fail("Nothing changed.");
  const permissions = { ...doc.permissions, [role]: after };
  const what = changed.map((k) => `Turned ${after[k] ? "on" : "off"} "${permissionLabel(k)}" for ${roleName(role)}`).join(". ");
  return { ok: true, doc: logChange({ ...doc, permissions }, actor, what, now), value: permissions };
}
