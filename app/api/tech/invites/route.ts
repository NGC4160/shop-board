import { sendInvite } from "@/lib/people/invite";
import { activePeople } from "@/lib/people/people";
import { readPeople } from "@/lib/people/store";
import { readOnlyGuard } from "@/lib/storage-mode";
import { requireAdmin } from "@/lib/tech/request-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  return Response.json({
    ok: true,
    people: activePeople(await readPeople()).map((person) => ({
      id: person.id,
      name: person.name,
      role: person.role,
      emailSet: Boolean(person.email),
    })),
  });
}

export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const body = (await request.json().catch(() => null)) as { personId?: string } | null;
  const sent = await sendInvite(request, admin, body?.personId);
  if (!sent.ok) return Response.json({ ok: false, error: sent.error }, { status: sent.status });
  const { id, name, role } = sent.value;
  return Response.json({ ok: true, person: { id, name, role }, expiresAt: sent.expiresAt, link: sent.link });
}
