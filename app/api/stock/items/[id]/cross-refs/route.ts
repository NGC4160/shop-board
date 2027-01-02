import { orderPlanner } from "@/lib/stock/ordering";
import { countsPerVendor } from "@/lib/stock/numbers";
import { addCrossRef, editCrossRef, removeCrossRef } from "@/lib/stock/catalog";
import { actorFrom, presentItem, presentMovement, readJson, requireStockPermission, withStockMutation } from "@/lib/stock/http";
import { normalizeStockId } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Adds, edits, or removes a vendor number. Each change is logged. */
export async function POST(request: Request, ctx: Ctx) {
  const person = await requireStockPermission(request, "editVendors");
  if (person instanceof Response) return person;
  const id = normalizeStockId((await ctx.params).id);
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const { action, vendor, partNumber, note } = parsed.body;
  const refId = normalizeStockId(parsed.body.refId);
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const actor = actorFrom(person);
      const draft = { vendor, partNumber, note };
      const result =
        action === "add"
          ? addCrossRef(doc, id, draft, actor, key)
          : action === "edit"
            ? editCrossRef(doc, id, refId, draft, actor, key)
            : action === "remove"
              ? removeCrossRef(doc, id, refId, actor, key)
              : ({ ok: false, error: "That did not work. Reload the page and try again.", status: 400 } as const);
      if (!result.ok) return result;
      return {
        ok: true,
        doc: result.doc,
        body: {
          ok: true,
          item: presentItem(result.value.item, person, countsPerVendor(doc), orderPlanner(doc)),
          crossRef: result.value.crossRef,
          movement: presentMovement(result.value.movement, person),
          revision: result.doc.revision,
        },
      };
    },
    parsed.body,
  );
}
