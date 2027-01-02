import { orderPlanner } from "@/lib/stock/ordering";
import { countsPerVendor, scannedLine } from "@/lib/stock/numbers";
import { findByBarcode, listItems } from "@/lib/stock/catalog";
import { presentItem, stockRead, requireStockPerson, stockJson, storeUnavailable } from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const code = new URL(request.url).searchParams.get("code") ?? "";
  if (!code.trim()) return stockJson({ ok: false, error: "Barcode is required" }, 400);
  try {
    return await stockRead(request, (doc) => {
      const exact = findByBarcode(doc, code);
      const plan = orderPlanner(doc);
      const items = (exact.length > 0 ? exact : listItems(doc, { q: code, kind: "all" })).map((item) => {
        const shown = presentItem(item, person, countsPerVendor(doc), plan);
        return { ...shown, scannedLineId: exact.length > 0 ? scannedLine(shown.lines, code) : null };
      });
      return stockJson({ ok: true, items, exact: exact.length > 0 });
    });
  } catch (error) {
    console.error("Stock scan failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load inventory. Try again in a moment." }, 502);
  }
}
