import { activePeople, findActive, findActiveByEmail, type PeopleDocument } from "@/lib/people/people";
import { readPeople } from "@/lib/people/store";
import { readOnlyGuard } from "@/lib/storage-mode";
import { consumeInvite, issueInvite } from "@/lib/tech/invites";
import { accessUnavailable, personFromRequest } from "@/lib/tech/request-auth";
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
  let person;
  try {
    person = await personFromRequest(request);
  } catch (error) {
    return accessUnavailable(error);
  }
  const mock =
    process.env.TECH_APP_MOCK === "1" ||
    process.env.VERCEL_ENV === "preview" ||
    process.env.VERCEL !== "1";
  return Response.json({
    ok: true,
    person: person
      ? { id: person.id, name: person.name, role: person.role, hcpName: person.hcpName, permissions: person.permissions }
      : null,
    mock,
    roster: mock
      ? activePeople(await readPeople()).map((row) => ({ id: row.id, name: row.name, role: row.role, emailSet: Boolean(row.email) }))
      : [],
  });
}

async function people(): Promise<PeopleDocument | Response> {
  try {
    return await readPeople();
  } catch (error) {
    return accessUnavailable(error);
  }
}

export async function POST(request: Request) {
  if (!isTechSessionConfigured()) {
    console.error("TECH_APP_SESSION_SECRET is not set");
    return Response.json({ ok: false, error: "Sign-in is not set up yet. Ask management for help." }, { status: 503 });
  }
  const body = (await request.json().catch(() => null)) as
    | { email?: string; invite?: string; personId?: string; mock?: boolean }
    | null;
  if (!body) return Response.json({ ok: false, error: "That request could not be read. Reload the page and try again." }, { status: 400 });

  if (body.invite) {
    // Read first, so a storage hiccup does not use up the link.
    const doc = await people();
    if (doc instanceof Response) return doc;
    const invite = await consumeInvite(body.invite);
    if (!invite) return Response.json({ ok: false, error: "This invite link has expired or was already used. Ask management for a new one." }, { status: 401 });
    const person = findActive(doc, invite.personId);
    if (!person) return Response.json({ ok: false, error: "That person is not on the staff list." }, { status: 401 });
    const token = encodeTechSession(person.id, Date.now(), process.env, person.sessionVersion);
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
    const doc = await people();
    if (doc instanceof Response) return doc;
    const person = findActive(doc, body.personId);
    if (!person) return Response.json({ ok: false, error: "That person is not on the staff list." }, { status: 401 });
    const token = encodeTechSession(person.id, Date.now(), process.env, person.sessionVersion);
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
        message: "Ask management for a one-time invite link. This app does not send email.",
      });
    }
    const doc = await people();
    if (doc instanceof Response) return doc;
    const person = findActiveByEmail(doc, body.email);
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
      message: "Invite created. This app does not send email, so an admin copies the link to the person.",
      link,
    });
  }

  return Response.json({ ok: false, error: "Enter your work email." }, { status: 400 });
}

export async function DELETE(request: Request) {
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Set-Cookie": clearSessionCookieHeader(secureCookie(request)) },
  });
}
