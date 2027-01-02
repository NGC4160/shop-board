import { addCategory, keepSuggestedCategories, removeCategory, renameCategory } from "@/lib/stock/categories";
import { categoryRows } from "@/lib/stock/category-list";
import { actorFrom, readJson, requireStockPermission, stockJson, stockRead, storeUnavailable, withStockMutation } from "@/lib/stock/http";
import type { StockDocument } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

const lists = (doc: StockDocument) => ({ part: categoryRows(doc, "part"), supply: categoryRows(doc, "supply") });

export async function GET(request: Request) {
  const person = await requireStockPermission(request, "editItems");
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  try {
    return await stockRead(request, (doc) => stockJson({ ok: true, revision: doc.revision, lists: lists(doc) }));
  } catch (error) {
    console.error("Stock categories read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load categories. Try again in a moment." }, 502);
  }
}

export async function POST(request: Request) {
  const person = await requireStockPermission(request, "editItems");
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const { action, kind, name, to } = parsed.body;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const actor = actorFrom(person);
      const result =
        action === "add" ? addCategory(doc, kind, name, actor, key)
        : action === "rename" ? renameCategory(doc, kind, name, to, actor, key)
        : action === "remove" ? removeCategory(doc, kind, name, actor, key)
        : action === "keep-suggested" ? keepSuggestedCategories(doc, kind, actor, key)
        : ({ ok: false, error: "That did not work. Reload the page and try again.", status: 400 } as const);
      if (!result.ok) return result;
      return { ok: true, doc: result.doc, body: { ok: true, revision: result.doc.revision, lists: lists(result.doc), ...result.value } };
    },
    parsed.body,
  );
}
