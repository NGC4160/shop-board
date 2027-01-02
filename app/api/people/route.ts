import { sendInvite } from "@/lib/people/invite";
import { addPerson, setAccess, setPermission, updatePerson, type PeopleDocument, type PeopleResult, type SignedIn } from "@/lib/people/people";
import { can } from "@/lib/people/permissions";
import { changePeople, PEOPLE_UNAVAILABLE, peopleEditable, readPeople } from "@/lib/people/store";
import { readOnlyGuard } from "@/lib/storage-mode";
import { formatChicago } from "@/lib/stock/time";
import { inviteStatus, revokeInvites } from "@/lib/tech/invites";
import { requirePerson } from "@/lib/tech/request-auth";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const when = (ms: number | null | undefined) => (ms ? formatChicago(ms) : "");

async function requireManager(request: Request): Promise<SignedIn | Response> {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  return can(person, "managePeople") ? person : json({ ok: false, error: "Only an admin can manage people." }, 403);
}

async function view(doc: PeopleDocument, me: SignedIn) {
  const invites = await inviteStatus().catch(() => new Map<string, { lastUsedAt: number | null; pendingUntil: number | null }>());
  return {
    ok: true,
    me: me.id,
    locked: peopleEditable() ? "" : PEOPLE_UNAVAILABLE,
    people: doc.people.map((person) => ({
      id: person.id,
      name: person.name,
      email: person.email,
      role: person.role,
      hcpName: person.hcpName,
      active: person.active,
      lastSignIn: when(invites.get(person.id)?.lastUsedAt),
      inviteUntil: person.active ? when(invites.get(person.id)?.pendingUntil) : "",
    })),
    permissions: doc.permissions,
    history: doc.history
      .slice(-100)
      .reverse()
      .map((row) => ({ id: row.id, who: row.actorName, what: row.what, when: when(row.at) })),
  };
}

export async function GET(request: Request) {
  const me = await requireManager(request);
  if (me instanceof Response) return me;
  try {
    return json(await view(await readPeople(), me));
  } catch (error) {
    console.error("People read failed", error instanceof Error ? error.message : "unknown");
    return json({ ok: false, error: "Could not load people. Try again in a moment." }, 502);
  }
}

export async function POST(request: Request) {
  const me = await requireManager(request);
  if (me instanceof Response) return me;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return json({ ok: false, error: "That request could not be read. Reload the page and try again." }, 400);
  const { action, id, name, email, role, hcpName } = body;
  try {
    if (action === "invite") {
      const sent = await sendInvite(request, me, id);
      if (!sent.ok) return json({ ok: false, error: sent.error }, sent.status);
      return json({ ...(await view(sent.doc, me)), invite: { id: sent.value.id, link: sent.link, until: when(sent.expiresAt) } });
    }
    const change: ((doc: PeopleDocument) => PeopleResult<unknown>) | null =
      action === "add" ? (doc) => addPerson(doc, { name, email, role, hcpName }, me)
      : action === "update" ? (doc) => updatePerson(doc, id, { name, email, role, hcpName }, me)
      : action === "deactivate" ? (doc) => setAccess(doc, id, false, me)
      : action === "reactivate" ? (doc) => setAccess(doc, id, true, me)
      : action === "permission" ? (doc) => setPermission(doc, role, body.permission, body.on, me)
      : null;
    if (!change) return json({ ok: false, error: "That did not work. Reload the page and try again." }, 400);
    // Old links must not work again after access comes back.
    if (action === "reactivate" && (await readPeople()).people.some((row) => row.id === id && !row.active)) await revokeInvites(String(id));
    const result = await changePeople(change);
    if (!result.ok) return json({ ok: false, error: result.error }, result.status);
    if (action === "deactivate") await revokeInvites(String(id)).catch(() => undefined);
    const added = action === "add" ? (result.value as { id: string }).id : undefined;
    return json({ ...(await view(result.doc, me)), added });
  } catch (error) {
    console.error("People write failed", error instanceof Error ? error.message : "unknown");
    return json({ ok: false, error: "Could not save. Try again in a moment." }, 502);
  }
}
