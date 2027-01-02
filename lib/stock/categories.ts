import { categoryListName, ensureCategory, logCategory, settleCategories, type CatalogResult } from "@/lib/stock/catalog";
import { categoryKey, categoryProblem, categoryRows, cleanCategory, findCategory, NO_CATEGORY } from "@/lib/stock/category-list";
import { isStockKind, type StockActor, type StockDocument, type StockItem, type StockKind } from "@/lib/stock/schema";

type Result = CatalogResult<{ name: string; moved: number }>;

const fail = (error: string, status = 400) => ({ ok: false as const, error, status });
const names = (doc: StockDocument, kind: StockKind) => categoryRows(doc, kind).rows.map((row) => row.name);
const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;
const done = (doc: StockDocument, next: StockDocument, now: number, name: string, moved = 0): Result => ({
  ok: true,
  doc: { ...next, revision: doc.revision + 1, updatedAt: now },
  value: { name, moved },
});

export function addCategory(doc: StockDocument, kind: unknown, name: unknown, actor: StockActor, key: string, now = Date.now()): Result {
  if (!isStockKind(kind)) return fail("Choose parts or shop supplies.");
  const problem = categoryProblem(name);
  if (problem) return fail(problem);
  const known = findCategory(names(doc, kind), cleanCategory(name));
  if (known) return fail(`${known} is already on the list.`, 409);
  const added = ensureCategory(doc, kind, cleanCategory(name), actor, key, now);
  return done(doc, added.doc, now, added.name);
}

/** Saves the suggested starting list as it is. */
export function keepSuggestedCategories(doc: StockDocument, kind: unknown, actor: StockActor, key: string, now = Date.now()): Result {
  if (!isStockKind(kind)) return fail("Choose parts or shop supplies.");
  if (!categoryRows(doc, kind).suggested) return fail("This list already has categories.", 409);
  const next = logCategory(settleCategories(doc, kind, now), null, `Added ${names(doc, kind).length} suggested ${categoryListName(kind)} categories`, actor, key, now);
  return done(doc, next, now, "");
}

function moveItems(doc: StockDocument, kind: StockKind, from: string, to: string, reason: string, actor: StockActor, key: string, now: number) {
  const hit = (item: StockItem) => item.deletedAt == null && item.kind === kind && categoryKey(item.category ?? "") === categoryKey(from);
  const moving = doc.items.filter(hit).map((item) => ({ ...item, category: to, updatedAt: now }));
  const byId = new Map(moving.map((item) => [item.id, item]));
  let next: StockDocument = { ...doc, items: doc.items.map((item) => byId.get(item.id) ?? item) };
  for (const item of moving) next = logCategory(next, item, reason, actor, key, now, true);
  return { doc: next, moved: moving.length };
}

export function renameCategory(doc: StockDocument, kind: unknown, name: unknown, to: unknown, actor: StockActor, key: string, now = Date.now()): Result {
  if (!isStockKind(kind)) return fail("Choose parts or shop supplies.");
  const list = names(doc, kind);
  const from = findCategory(list, cleanCategory(name));
  if (!from) return fail("That category is no longer on the list.", 404);
  const problem = categoryProblem(to);
  if (problem) return fail(problem);
  const target = cleanCategory(to);
  if (target === from) return fail("Nothing changed.");
  const clash = findCategory(list, target);
  if (clash && clash !== from) return fail(`${clash} is already on the list.`, 409);
  const settled = settleCategories(doc, kind, now);
  const categories = (settled.categories ?? []).map((row) =>
    row.kind === kind && row.deletedAt == null && categoryKey(row.name) === categoryKey(from) ? { ...row, name: target, updatedAt: now } : row,
  );
  const result = moveItems({ ...settled, categories }, kind, from, target, `Category renamed from ${from} to ${target}`, actor, key, now);
  const next = logCategory(result.doc, null, `Renamed ${categoryListName(kind)} category ${from} to ${target} (${items(result.moved)})`, actor, key, now);
  return done(doc, next, now, target, result.moved);
}

/** Soft removal. Its items move to No category. */
export function removeCategory(doc: StockDocument, kind: unknown, name: unknown, actor: StockActor, key: string, now = Date.now()): Result {
  if (!isStockKind(kind)) return fail("Choose parts or shop supplies.");
  const from = findCategory(names(doc, kind), cleanCategory(name));
  if (!from) return fail("That category is no longer on the list.", 404);
  const settled = settleCategories(doc, kind, now);
  const categories = (settled.categories ?? []).map((row) =>
    row.kind === kind && row.deletedAt == null && categoryKey(row.name) === categoryKey(from) ? { ...row, updatedAt: now, deletedAt: now } : row,
  );
  const result = moveItems({ ...settled, categories }, kind, from, "", `Category ${from} was removed. Now ${NO_CATEGORY}`, actor, key, now);
  const next = logCategory(result.doc, null, `Removed ${categoryListName(kind)} category ${from}. ${items(result.moved)} moved to ${NO_CATEGORY}`, actor, key, now);
  return done(doc, next, now, from, result.moved);
}
