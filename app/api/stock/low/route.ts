import { lowStockRows } from "@/lib/stock/catalog";
import { presentItem, stockRead, requireStockPerson, stockJson, storeUnavailable } from "@/lib/stock/http";
import { isStockKind, type StockKind } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const kindRaw = new URL(request.url).searchParams.get("kind") ?? "all";
  const kind: StockKind | "all" = kindRaw === "all" || isStockKind(kindRaw) ? kindRaw : "all";
  try {
    return await stockRead(request, (doc) => {
      const rows = lowStockRows(doc, kind).map((row) => ({
        item: presentItem(row.item, person.role),
        suggestedOrderQty: row.suggestedOrderQty,
      }));
      return stockJson({ ok: true, revision: doc.revision, rows });
    });
  } catch (error) {
    console.error("Stock low list failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Stock store could not be read" }, 502);
  }
}
