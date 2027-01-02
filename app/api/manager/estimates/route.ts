import { listManagerEstimates } from "@/lib/manager/hcp-reads";
import { requireThreadPerson } from "@/lib/manager/request-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const result = await listManagerEstimates();
  if (!result.ok) return Response.json(result, { status: 502 });
  return Response.json(result);
}
