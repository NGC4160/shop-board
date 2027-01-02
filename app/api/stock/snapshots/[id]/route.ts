import { formatCents } from "@/lib/stock/money";
import { snapshotChangeNote } from "@/lib/stock/monthly";
import { stockRead, requireStockPerson, stockJson, storeUnavailable } from "@/lib/stock/http";
import { canSeeCosts, normalizeStockId } from "@/lib/stock/schema";
import { formatChicago } from "@/lib/stock/time";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const { id } = await ctx.params;
  return stockRead(request, (doc) => {
    const snap = doc.snapshots.find((row) => row.id === normalizeStockId(id));
    if (!snap) return stockJson({ ok: false, error: "Snapshot not found" }, 404);
    const showCost = canSeeCosts(person.role);
    return stockJson({
      ok: true,
      snapshot: {
        ...snap,
        takenAtLabel: formatChicago(snap.takenAt),
        partsValueLabel: showCost ? formatCents(snap.partsValueCents) : "",
        suppliesValueLabel: showCost ? formatCents(snap.suppliesValueCents) : "",
        inventoryAssetCompareLabel: showCost ? formatCents(snap.inventoryAssetCompareCents) : "",
        totalValueLabel: showCost ? formatCents(snap.totalValueCents) : "",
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
