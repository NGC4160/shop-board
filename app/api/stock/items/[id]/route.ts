import { orderPlanner, orderSettings } from "@/lib/stock/ordering";
import { can } from "@/lib/people/permissions";
import { categoryLists } from "@/lib/stock/category-list";
import { countsPerVendor } from "@/lib/stock/numbers";
import { editItem, itemHistory, knownVendors, movementCanUndo, movementUndone, softDeleteItem } from "@/lib/stock/catalog";
import {
  actorFrom,
  presentItem,
  presentMovement,
  stockRead,
  readJson,
  allowedItemFields,
  requireStockPermission,
  requireStockPerson,
  stockJson,
  storeUnavailable,
  withStockMutation,
} from "@/lib/stock/http";
import { normalizeStockId, stockIdError } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const { id: rawId } = await ctx.params;
  const idError = stockIdError(rawId);
  if (idError) return stockJson({ ok: false, error: idError }, 400);
  const id = normalizeStockId(rawId);
  try {
    return await stockRead(request, (doc) => {
      const item = doc.items.find((row) => row.id === id && row.deletedAt == null);
      if (!item) return stockJson({ ok: false, error: "Item not found" }, 404);
      const order = orderPlanner(doc)(item);
      return stockJson({
        ok: true,
        revision: doc.revision,
        item: presentItem(item, person, countsPerVendor(doc), () => order),
        order: { why: order.why, suggestedReorderAt: order.suggestedReorderAt, defaultLeadTimeDays: orderSettings(doc.settings).leadTimeDays },
        vendors: countsPerVendor(doc) ? knownVendors(doc) : [],
        history: itemHistory(doc, id).map((row) => ({
          ...presentMovement(row, person),
          undone: movementUndone(doc, row.id),
          canUndo: movementCanUndo(doc, row),
        })),
        canSeeCosts: can(person, "seeCosts"),
        canEditCatalog: can(person, "editItems"),
        canEditVendors: can(person, "editVendors"),
        categories: can(person, "editItems") ? categoryLists(doc)[item.kind] : [],
        person: { id: person.id, name: person.name, role: person.role },
      });
    });
  } catch (error) {
    console.error("Stock item read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load inventory. Try again in a moment." }, 502);
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const person = await requireStockPermission(request, "editItems");
  if (person instanceof Response) return person;
  const { id: rawId } = await ctx.params;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const edited = editItem(doc, normalizeStockId(rawId), allowedItemFields(person, parsed.body), actorFrom(person), key);
      if (!edited.ok) return edited;
      return {
        ok: true,
        doc: edited.doc,
        body: { ok: true, item: presentItem(edited.value, person, countsPerVendor(doc), orderPlanner(doc)), revision: edited.doc.revision },
      };
    },
    parsed.body,
  );
}

export async function DELETE(request: Request, ctx: Ctx) {
  const person = await requireStockPermission(request, "editItems");
  if (person instanceof Response) return person;
  const { id: rawId } = await ctx.params;
  const raw = await request.text();
  let body: Record<string, unknown> = {};
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown>;
    } catch {
      return Response.json({ ok: false, error: "That request could not be read. Reload the page and try again." }, { status: 400 });
    }
  }
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const removed = softDeleteItem(doc, normalizeStockId(rawId), actorFrom(person), key);
      if (!removed.ok) return removed;
      return {
        ok: true,
        doc: removed.doc,
        body: { ok: true, item: presentItem(removed.value, person, countsPerVendor(doc), orderPlanner(doc)), revision: removed.doc.revision },
      };
    },
    body,
  );
}
