import { updateStockSettings } from "@/lib/stock/monthly";
import { readJson, readStockDocument, requireStockAdmin, requireStockPerson, stockJson, storeUnavailable, withStockMutation } from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const doc = await readStockDocument();
  return stockJson({ ok: true, settings: doc.settings, canEdit: person.role === "admin" });
}

export async function PATCH(request: Request) {
  const person = requireStockAdmin(request);
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc) => {
      const result = updateStockSettings(doc, parsed.body);
      if (!result.ok) return result;
      return { ok: true, doc: result.doc, body: { ok: true, settings: result.value } };
    },
    parsed.body,
  );
}
