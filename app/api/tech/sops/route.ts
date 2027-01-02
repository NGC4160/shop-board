import { requirePerson } from "@/lib/tech/request-auth";
import { loadTechSops } from "@/lib/tech/drive-sops";
import { searchSops } from "@/lib/tech/sops";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const loaded = await loadTechSops();
  return Response.json({
    ok: true,
    mock: loaded.mock,
    docs: searchSops(loaded.docs, query).map((doc) => ({
      id: doc.id,
      title: doc.title,
      section: doc.section,
      checklistKeys: doc.checklistKeys,
    })),
  });
}
