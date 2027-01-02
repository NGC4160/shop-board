import { canSeeJob, requirePerson } from "@/lib/tech/request-auth";
import { getTechJob, postTechJobNote } from "@/lib/tech/hcp-adapter";
import { readSharedParts } from "@/lib/parts-board-backend";
import { scrubOfficeBleed } from "@/lib/tech/scrub";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const { jobNumber } = await context.params;
  const result = await getTechJob(jobNumber);
  if (!result.ok) return Response.json(result, { status: 502 });
  if (!result.data) return Response.json({ ok: false, error: "Job not found" }, { status: 404 });
  if (!canSeeJob(person, result.data.assignedTo) && result.data.assignedTo.length > 0) {
    return Response.json({ ok: false, error: "Not assigned to you" }, { status: 403 });
  }
  const partsDoc = await readSharedParts().catch(() => null);
  const parts = (partsDoc?.parts ?? [])
    .filter((line) => line.jobNumber === jobNumber)
    .map((line) => ({
      id: line.id,
      partDescription: line.partDescription,
      status: line.status,
      expectedDate: line.expectedDate,
      carrier: line.carrier,
    }));
  return Response.json({ ...result, parts });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const { jobNumber } = await context.params;
  const job = await getTechJob(jobNumber);
  if (!job.ok || !job.data) return Response.json({ ok: false, error: "Job not found" }, { status: 404 });
  if (!canSeeJob(person, job.data.assignedTo) && job.data.assignedTo.length > 0) {
    return Response.json({ ok: false, error: "Not assigned to you" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { note?: string } | null;
  const note = scrubOfficeBleed(body?.note?.trim() ?? "");
  if (!note) return Response.json({ ok: false, error: "Note is required" }, { status: 400 });
  const wrote = await postTechJobNote(jobNumber, `${person.name}: ${note}`);
  if (!wrote.ok) return Response.json(wrote, { status: 502 });
  return Response.json(wrote);
}
