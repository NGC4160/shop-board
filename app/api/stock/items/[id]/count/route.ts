import { countsPerVendor } from "@/lib/stock/numbers";
import { countStock, withNewVendor } from "@/lib/stock/catalog";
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
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const { id } = await ctx.params;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const now = Date.now();
      const count = (from: typeof doc, lineId: unknown) =>
        countStock(from, normalizeStockId(id), parsed.body.counted ?? parsed.body.qty, parsed.body.reason, actorFrom(person), key, now, lineId);
      const result = parsed.body.newVendor ? withNewVendor(doc, normalizeStockId(id), parsed.body.newVendor, actorFrom(person), key, now, count) : count(doc, parsed.body.lineId);
      if (!result.ok) return result;
      return {
        ok: true,
        doc: result.doc,
        body: {
          ok: true,
          item: presentItem(result.value.item, person.role, countsPerVendor(doc)),
          movement: presentMovement(result.value.movement, person.role),
          revision: result.doc.revision,
        },
      };
    },
    parsed.body,
  );
}
