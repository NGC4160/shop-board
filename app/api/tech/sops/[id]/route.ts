import { requirePerson } from "@/lib/tech/request-auth";
import { loadTechSops } from "@/lib/tech/drive-sops";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const { id } = await context.params;
  const loaded = await loadTechSops();
  const doc = loaded.docs.find((row) => row.id === id);
  if (!doc) return Response.json({ ok: false, error: "SOP not found" }, { status: 404 });
  return Response.json({ ok: true, mock: loaded.mock, doc });
}
