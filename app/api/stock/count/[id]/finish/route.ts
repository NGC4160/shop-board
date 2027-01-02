import { finishMonthlyCount } from "@/lib/stock/monthly";
import { actorFrom, readJson, requireStockPermission, withStockMutation } from "@/lib/stock/http";
import { formatCents } from "@/lib/stock/money";
import { normalizeStockId } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const person = await requireStockPermission(request, "runCounts");
  if (person instanceof Response) return person;
  const { id } = await ctx.params;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const result = finishMonthlyCount(doc, normalizeStockId(id), actorFrom(person), key);
      if (!result.ok) return result;
      const snap = result.value.snapshot;
      return {
        ok: true,
        doc: result.doc,
        body: {
          ok: true,
          session: result.value.session,
          snapshot: {
            ...snap,
            partsValueLabel: formatCents(snap.partsValueCents),
            suppliesValueLabel: formatCents(snap.suppliesValueCents),
            inventoryAssetCompareLabel: formatCents(snap.inventoryAssetCompareCents),
            totalValueLabel: formatCents(snap.totalValueCents),
          },
        },
      };
    },
    parsed.body,
  );
}
