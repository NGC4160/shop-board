import { countsPerVendor } from "@/lib/stock/numbers";
import { presentMovement, stockRead, requireStockPerson, stockJson, storeUnavailable } from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  try {
    return await stockRead(request, (doc) => {
      const names = new Map(doc.items.map((item) => [item.id, item.name]));
      const history = doc.movements
        .filter((row) => !row.grouped)
        .reverse()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 80)
        .map((row) => ({
          ...presentMovement(row, person),
          ...(countsPerVendor(doc) ? {} : { lineChanges: undefined }),
          itemName: names.get(row.itemId) ?? (row.type === "category" ? "Categories" : "Item"),
        }));
      return stockJson({ ok: true, revision: doc.revision, history });
    });
  } catch (error) {
    console.error("Stock history read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load history" }, 502);
  }
}
