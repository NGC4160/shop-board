import { canUseOfficeApp, canUseManagerApp, canUseThreadApp } from "@/lib/tech/roster";
import type { SignedIn } from "@/lib/people/people";
import { accessUnavailable, personFromRequest } from "@/lib/tech/request-auth";

export async function requireThreadPerson(request: Request): Promise<SignedIn | Response> {
  let person: SignedIn | null;
  try {
    person = await personFromRequest(request);
  } catch (error) {
    return accessUnavailable(error);
  }
  if (!person) {
    return Response.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }
  if (!canUseThreadApp(person)) {
    return Response.json({ ok: false, error: "Service manager or office only" }, { status: 403 });
  }
  return person;
}

export async function requireManagerPerson(request: Request): Promise<SignedIn | Response> {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  if (!canUseManagerApp(person)) {
    return Response.json({ ok: false, error: "Service manager only" }, { status: 403 });
  }
  return person;
}

export async function requireOfficePerson(request: Request): Promise<SignedIn | Response> {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  if (!canUseOfficeApp(person)) {
    return Response.json({ ok: false, error: "Office staff only" }, { status: 403 });
  }
  return person;
}

export function areaFromRequest(request: Request): "manager" | "office" {
  const url = new URL(request.url);
  return url.searchParams.get("area") === "office" ? "office" : "manager";
}
