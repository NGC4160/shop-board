import { formatCents, inventoryValue } from "@/lib/stock/money";
import { snapshotChangeNote } from "@/lib/stock/monthly";
import { stockRead, requireStockPerson, stockJson, storeUnavailable } from "@/lib/stock/http";
import { canSeeCosts, normalizeStockId } from "@/lib/stock/schema";
import { formatChicago } from "@/lib/stock/time";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const { id } = await ctx.params;
  return stockRead(request, (doc) => {
    const snap = doc.snapshots.find((row) => row.id === normalizeStockId(id));
    if (!snap) return stockJson({ ok: false, error: "That month-end summary was not found" }, 404);
    const showCost = canSeeCosts(person);
    const value = inventoryValue(snap.partsValueCents, snap.suppliesValueCents);
    const hidden = (cents: number) => (showCost ? cents : 0);
    return stockJson({
      ok: true,
      snapshot: {
        ...snap,
        partsValueCents: hidden(value.partsCents),
        suppliesValueCents: hidden(value.suppliesCents),
        inventoryAssetCompareCents: hidden(snap.inventoryAssetCompareCents),
        totalValueCents: hidden(value.totalCents),
        takenAtLabel: formatChicago(snap.takenAt),
        partsValueLabel: showCost ? formatCents(value.partsCents) : "",
        suppliesValueLabel: showCost ? formatCents(value.suppliesCents) : "",
        inventoryAssetCompareLabel: showCost ? formatCents(snap.inventoryAssetCompareCents) : "",
        totalValueLabel: showCost ? formatCents(value.totalCents) : "",
        lines: snap.lines.map((line) => ({
          ...line,
          changeNote: snapshotChangeNote(doc, snap, line),
          unitCostCents: showCost ? line.unitCostCents : null,
          valueCents: showCost ? line.valueCents : 0,
        })),
      },
    });
  });
}
