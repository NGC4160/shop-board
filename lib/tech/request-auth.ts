import { findActive, signedIn, type SignedIn } from "@/lib/people/people";
import { readPeople } from "@/lib/people/store";
import { isAdmin, type TechPerson } from "@/lib/tech/roster";
import { decodeTechSession, readCookie, TECH_SESSION_COOKIE } from "@/lib/tech/session";

/** Reads the staff list on every request, so role and access changes apply at once. */
export async function personFromRequest(request: Request): Promise<SignedIn | null> {
  const session = decodeTechSession(readCookie(request.headers.get("cookie"), TECH_SESSION_COOKIE));
  if (!session) return null;
  const doc = await readPeople();
  const person = findActive(doc, session.personId);
  if (!person || (session.v ?? 0) !== person.sessionVersion) return null;
  return signedIn(doc, person);
}

export function accessUnavailable(error: unknown): Response {
  console.error("People read failed", error instanceof Error ? error.message : "unknown");
  return Response.json({ ok: false, error: "Could not check your access. Try again in a moment." }, { status: 503 });
}

export async function requirePerson(request: Request): Promise<SignedIn | Response> {
  let person: SignedIn | null;
  try {
    person = await personFromRequest(request);
  } catch (error) {
    return accessUnavailable(error);
  }
  if (!person) {
    return Response.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }
  return person;
}

export async function requireAdmin(request: Request): Promise<SignedIn | Response> {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  if (!isAdmin(person)) {
    return Response.json({ ok: false, error: "Admin only" }, { status: 403 });
  }
  return person;
}

export function canSeeJob(person: TechPerson, assignedTo: string[]): boolean {
  if (isAdmin(person)) return true;
  return Boolean(person.hcpName) && assignedTo.includes(person.hcpName);
}
