import { requirePerson } from "@/lib/tech/request-auth";
import { loadTechStock, searchStock } from "@/lib/tech/inventory";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const stock = await loadTechStock();
  return Response.json({
    ok: true,
    mock: stock.mock,
    items: searchStock(stock.items, query),
  });
}
