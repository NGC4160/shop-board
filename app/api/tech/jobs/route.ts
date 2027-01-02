import { isAdmin } from "@/lib/tech/roster";
import { requirePerson } from "@/lib/tech/request-auth";
import { listTechJobs } from "@/lib/tech/hcp-adapter";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const shopQueue = new URL(request.url).searchParams.get("queue") === "1";
  const result = await listTechJobs({
    hcpName: person.hcpName,
    admin: isAdmin(person),
    shopQueue,
  });
  if (!result.ok) return Response.json(result, { status: 502 });
  return Response.json(result);
}
