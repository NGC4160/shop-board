import { orderPlanner } from "@/lib/stock/ordering";
import { countsPerVendor } from "@/lib/stock/numbers";
import { undoMovement } from "@/lib/stock/catalog";
import {
  actorFrom,
  presentItem,
  presentMovement,
  readJson,
  requireStockPerson,
  withStockMutation,
} from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const movementId = typeof parsed.body.movementId === "string" ? parsed.body.movementId : "";
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const result = undoMovement(doc, movementId, actorFrom(person), key);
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
