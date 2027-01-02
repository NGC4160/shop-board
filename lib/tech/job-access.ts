import { canSeeJob, requirePerson } from "@/lib/tech/request-auth";
import { getTechJob, type TechJobDetail } from "@/lib/tech/hcp-adapter";
import type { TechPerson } from "@/lib/tech/roster";

export async function requireAssignedJob(
  request: Request,
  jobNumber: string,
): Promise<{ person: TechPerson; job: TechJobDetail } | Response> {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const result = await getTechJob(jobNumber);
  if (!result.ok) return Response.json(result, { status: 502 });
  if (!result.data) return Response.json({ ok: false, error: "Job not found" }, { status: 404 });
  if (!canSeeJob(person, result.data.assignedTo) && result.data.assignedTo.length > 0) {
    return Response.json({ ok: false, error: "Not assigned to you" }, { status: 403 });
  }
  return { person, job: result.data };
}
