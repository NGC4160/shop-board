import { isAdmin, type TechPerson } from "@/lib/tech/roster";
import { personFromSessionToken, readCookie, TECH_SESSION_COOKIE } from "@/lib/tech/session";

export function personFromRequest(request: Request): TechPerson | null {
  const token = readCookie(request.headers.get("cookie"), TECH_SESSION_COOKIE);
  return personFromSessionToken(token);
}

export function requirePerson(request: Request): TechPerson | Response {
  const person = personFromRequest(request);
  if (!person) {
    return Response.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }
  return person;
}

export function requireAdmin(request: Request): TechPerson | Response {
  const person = requirePerson(request);
  if (person instanceof Response) return person;
  if (!isAdmin(person)) {
    return Response.json({ ok: false, error: "Admin only" }, { status: 403 });
  }
  return person;
}

export function canSeeJob(person: TechPerson, assignedTo: string[]): boolean {
  if (isAdmin(person)) return true;
  return assignedTo.includes(person.hcpName);
}
