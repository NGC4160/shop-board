import { createItem } from "@/lib/stock/catalog";
import {
  actorFrom,
  listPayload,
  parseListQuery,
  presentItem,
  readStockDocument,
  requireStockAdmin,
  requireStockPerson,
  stockJson,
  storeUnavailable,
  withStockMutation,
  readJson,
} from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  try {
    const doc = await readStockDocument();
    const url = new URL(request.url);
    if (url.searchParams.get("revisionOnly") === "1") {
      return stockJson({ ok: true, revision: doc.revision, updatedAt: doc.updatedAt });
    }
    return stockJson(listPayload(doc, person, parseListQuery(url)));
  } catch (error) {
    console.error("Stock read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Stock store could not be read" }, 502);
  }
}

export async function POST(request: Request) {
  const person = requireStockAdmin(request);
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const created = createItem(doc, parsed.body, actorFrom(person), key);
      if (!created.ok) return created;
      return {
        ok: true,
        doc: created.doc,
        body: { ok: true, item: presentItem(created.value, person.role), revision: created.doc.revision },
      };
    },
    parsed.body,
  );
}
