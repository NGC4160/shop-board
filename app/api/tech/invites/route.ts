import { findPersonById, techRoster } from "@/lib/tech/roster";
import { readOnlyGuard } from "@/lib/storage-mode";
import { issueInvite } from "@/lib/tech/invites";
import { requireAdmin } from "@/lib/tech/request-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const admin = requireAdmin(request);
  if (admin instanceof Response) return admin;
  return Response.json({
    ok: true,
    people: techRoster().map((person) => ({
      id: person.id,
      name: person.name,
      role: person.role,
      emailSet: Boolean(person.email),
    })),
  });
}

export async function POST(request: Request) {
  const admin = requireAdmin(request);
  if (admin instanceof Response) return admin;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const body = (await request.json().catch(() => null)) as { personId?: string } | null;
  const person = body?.personId ? findPersonById(body.personId) : null;
  if (!person) return Response.json({ ok: false, error: "That person is not on the staff list." }, { status: 400 });
  const invite = await issueInvite(person.id);
  const origin = new URL(request.url).origin;
  return Response.json({
    ok: true,
    person: { id: person.id, name: person.name, role: person.role },
    expiresAt: invite.expiresAt,
    link: `${origin}/tech/invite?token=${encodeURIComponent(invite.token)}`,
  });
}
