import { canUseOfficeApp, canUseManagerApp, canUseThreadApp, type TechPerson } from "@/lib/tech/roster";
import { personFromRequest } from "@/lib/tech/request-auth";

export function requireThreadPerson(request: Request): TechPerson | Response {
  const person = personFromRequest(request);
  if (!person) {
    return Response.json({ ok: false, error: "Sign in required" }, { status: 401 });
  }
  if (!canUseThreadApp(person)) {
    return Response.json({ ok: false, error: "Service manager or office only" }, { status: 403 });
  }
  return person;
}

export function requireManagerPerson(request: Request): TechPerson | Response {
  const person = requireThreadPerson(request);
  if (person instanceof Response) return person;
  if (!canUseManagerApp(person)) {
    return Response.json({ ok: false, error: "Service manager only" }, { status: 403 });
  }
  return person;
}

export function requireOfficePerson(request: Request): TechPerson | Response {
  const person = requireThreadPerson(request);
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
