import { requireAssignedJob } from "@/lib/tech/job-access";
import { readTechJobRecord } from "@/lib/tech/job-store";
import { postTechJobNote } from "@/lib/tech/hcp-adapter";
import { formatFindingsNote } from "@/lib/tech/phase2";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const { jobNumber } = await context.params;
  const access = await requireAssignedJob(request, jobNumber);
  if (access instanceof Response) return access;
  const record = await readTechJobRecord(jobNumber);
  const note = formatFindingsNote({
    jobNumber,
    customerName: access.job.customerName,
    techName: access.person.name,
    record,
  });
  const wrote = await postTechJobNote(jobNumber, note);
  if (!wrote.ok) return Response.json({ ok: false, error: wrote.error, note }, { status: 502 });
  return Response.json({ ok: true, mock: wrote.mock, note });
}
