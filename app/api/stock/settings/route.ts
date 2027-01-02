import { can } from "@/lib/people/permissions";
import { orderSettings } from "@/lib/stock/ordering";
import { updateStockSettings } from "@/lib/stock/monthly";
import { readJson, stockRead, requireStockPermission, requireStockPerson, stockJson, storeUnavailable, withStockMutation } from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  return stockRead(request, (doc) => {
    return stockJson({ ok: true, settings: { ...doc.settings, ...orderSettings(doc.settings) }, canEdit: can(person, "changeSettings") });
  });
}

export async function PATCH(request: Request) {
  const person = await requireStockPermission(request, "changeSettings");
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
