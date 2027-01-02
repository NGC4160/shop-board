import { countsPerVendor } from "@/lib/stock/numbers";
import { lastReceivedLines, lowStockRows } from "@/lib/stock/catalog";
import { presentItem, stockRead, requireStockPerson, stockJson, storeUnavailable } from "@/lib/stock/http";
import { isStockKind, type StockKind } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const kindRaw = new URL(request.url).searchParams.get("kind") ?? "all";
  const kind: StockKind | "all" = kindRaw === "all" || isStockKind(kindRaw) ? kindRaw : "all";
  try {
    return await stockRead(request, (doc) => {
      const perVendor = countsPerVendor(doc);
      const recent = lastReceivedLines(doc);
      const rows = lowStockRows(doc, kind).map((row) => ({
        item: { ...presentItem(row.item, person, perVendor), suggestedOrderQty: row.suggestedOrderQty },
        suggestedOrderQty: row.suggestedOrderQty,
        why: row.why,
        orderFrom: recent.get(row.item.id)?.vendor ?? null,
      }));
      return stockJson({ ok: true, revision: doc.revision, rows });
    });
  } catch (error) {
    console.error("Stock low list failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load inventory. Try again in a moment." }, 502);
  }
}
