import { findPersonByEmail, findPersonById, techRoster } from "@/lib/tech/roster";
import { readOnlyGuard } from "@/lib/storage-mode";
import { consumeInvite, issueInvite } from "@/lib/tech/invites";
import { personFromRequest } from "@/lib/tech/request-auth";
import {
  clearSessionCookieHeader,
  encodeTechSession,
  isTechSessionConfigured,
  sessionCookieHeader,
} from "@/lib/tech/session";

export const dynamic = "force-dynamic";

function secureCookie(request: Request): boolean {
  return new URL(request.url).protocol === "https:";
}

export async function GET(request: Request) {
  const person = personFromRequest(request);
  const mock =
    process.env.TECH_APP_MOCK === "1" ||
    process.env.VERCEL_ENV === "preview" ||
    process.env.VERCEL !== "1";
  return Response.json({
    ok: true,
    person: person
      ? { id: person.id, name: person.name, role: person.role, hcpName: person.hcpName }
      : null,
    mock,
    roster: mock
      ? techRoster().map((row) => ({ id: row.id, name: row.name, role: row.role, emailSet: Boolean(row.email) }))
      : [],
  });
}

export async function POST(request: Request) {
  if (!isTechSessionConfigured()) {
    return Response.json({ ok: false, error: "TECH_APP_SESSION_SECRET is not set" }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as
    | { email?: string; invite?: string; personId?: string; mock?: boolean }
    | null;
  if (!body) return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });

  if (body.invite) {
    const invite = await consumeInvite(body.invite);
    if (!invite) return Response.json({ ok: false, error: "Invite is invalid or expired" }, { status: 401 });
    const person = findPersonById(invite.personId);
    if (!person) return Response.json({ ok: false, error: "Unknown person" }, { status: 401 });
    const token = encodeTechSession(person.id);
    return new Response(JSON.stringify({ ok: true, person: { id: person.id, name: person.name, role: person.role } }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Set-Cookie": sessionCookieHeader(token, secureCookie(request)) },
    });
  }

  const allowMock =
    body.mock === true &&
    (process.env.TECH_APP_MOCK === "1" ||
      process.env.VERCEL_ENV === "preview" ||
      (process.env.VERCEL !== "1" && process.env.NODE_ENV !== "production"));
  if (allowMock && body.personId) {
    const person = findPersonById(body.personId);
    if (!person) return Response.json({ ok: false, error: "Unknown person" }, { status: 401 });
    const token = encodeTechSession(person.id);
    return new Response(JSON.stringify({ ok: true, person: { id: person.id, name: person.name, role: person.role } }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Set-Cookie": sessionCookieHeader(token, secureCookie(request)) },
    });
  }

  if (body.email) {
    const showLink = process.env.TECH_APP_SHOW_INVITE_LINK === "1" || process.env.VERCEL !== "1";
    if (!showLink) {
      return Response.json({
        ok: true,
        sent: false,
        message: "Ask management for a one-time invite link. This deployment does not send email.",
      });
    }
    const person = findPersonByEmail(body.email);
    if (!person) {
      return Response.json({ ok: true, sent: false, message: "If that email is on the roster, ask management for a fresh invite link." });
    }
    const readOnly = readOnlyGuard();
    if (readOnly) return readOnly;
    const invite = await issueInvite(person.id);
    const origin = new URL(request.url).origin;
    const link = `${origin}/tech/invite?token=${encodeURIComponent(invite.token)}`;
    return Response.json({
      ok: true,
      sent: false,
      message: "Invite created. This deployment does not send email yet — an admin copies the link to the person.",
      link,
    });
  }

  return Response.json({ ok: false, error: "Email, invite, or local mock sign-in is required" }, { status: 400 });
}

export async function DELETE(request: Request) {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Set-Cookie": clearSessionCookieHeader(secureCookie(request)) },
  });
}
