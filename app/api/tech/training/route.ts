import { isAdmin, techRoster } from "@/lib/tech/roster";
import { requireAdmin, requirePerson } from "@/lib/tech/request-auth";
import { addSignOff, readTraining } from "@/lib/tech/training-store";
import { CERTIFICATIONS, TRAINER_LESSONS, TRAINER_MODULES } from "@/lib/tech/training";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = requirePerson(request);
  if (person instanceof Response) return person;
  if (new URL(request.url).searchParams.get("matrix") === "1") {
    if (!isAdmin(person)) {
      return Response.json({ ok: false, error: "Admin only" }, { status: 403 });
    }
    const people = await Promise.all(
      techRoster()
        .filter((row) => row.role === "tech")
        .map(async (row) => ({ id: row.id, name: row.name, training: await readTraining(row.id) })),
    );
    return Response.json({
      ok: true,
      modules: TRAINER_MODULES,
      lessons: TRAINER_LESSONS,
      certifications: CERTIFICATIONS,
      people,
    });
  }
  return Response.json({
    ok: true,
    modules: TRAINER_MODULES,
    lessons: TRAINER_LESSONS,
    certifications: CERTIFICATIONS,
    training: await readTraining(person.id),
  });
}

export async function POST(request: Request) {
  const admin = requireAdmin(request);
  if (admin instanceof Response) return admin;
  const body = (await request.json().catch(() => null)) as { personId?: string; certification?: string } | null;
  const personId = body?.personId?.trim() ?? "";
  const certification = body?.certification?.trim() ?? "";
  if (!personId || !(CERTIFICATIONS as readonly string[]).includes(certification)) {
    return Response.json({ ok: false, error: "Tech and certification are required" }, { status: 400 });
  }
  const training = await addSignOff({
    personId,
    certification,
    signedBy: admin.name,
    signedAt: Date.now(),
  });
  return Response.json({ ok: true, training });
}
