import { orderPlanner } from "@/lib/stock/ordering";
import { countsPerVendor } from "@/lib/stock/numbers";
import { useStock as recordStockUse } from "@/lib/stock/catalog";
import {
  actorFrom,
  presentItem,
  presentMovement,
  readJson,
  requireStockPerson,
  withStockMutation,
} from "@/lib/stock/http";
import { normalizeStockId } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const { id } = await ctx.params;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const result = recordStockUse(
        doc,
        normalizeStockId(id),
        parsed.body.qty,
        parsed.body.jobNumber,
        parsed.body.reason,
        actorFrom(person),
        key,
        Date.now(),
        parsed.body.lineId,
      );
      if (!result.ok) return result;
      return {
        ok: true,
        doc: result.doc,
        body: {
          ok: true,
          item: presentItem(result.value.item, person, countsPerVendor(doc), orderPlanner(doc)),
          movement: presentMovement(result.value.movement, person),
          revision: result.doc.revision,
        },
      };
    },
    parsed.body,
  );
}
