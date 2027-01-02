import { activePeople } from "@/lib/people/people";
import { readPeople } from "@/lib/people/store";
import { isAdmin } from "@/lib/tech/roster";
import { requireAdmin, requirePerson } from "@/lib/tech/request-auth";
import { readOnlyGuard } from "@/lib/storage-mode";
import { addSignOff, readTraining, readTrainingFor } from "@/lib/tech/training-store";
import { CERTIFICATIONS, TRAINER_LESSONS, TRAINER_MODULES } from "@/lib/tech/training";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  if (new URL(request.url).searchParams.get("matrix") === "1") {
    if (!isAdmin(person)) {
      return Response.json({ ok: false, error: "Admin only" }, { status: 403 });
    }
    const techs = activePeople(await readPeople()).filter((row) => row.role === "tech");
    const training = await readTrainingFor(techs.map((row) => row.id));
    const people = techs.map((row, index) => ({ id: row.id, name: row.name, training: training[index] }));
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
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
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
