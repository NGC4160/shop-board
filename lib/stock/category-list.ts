import { CATEGORY_MAX, type StockDocument, type StockKind } from "@/lib/stock/schema";

/** Category lists. Safe to use in the browser. */

export const NO_CATEGORY = "No category";

export const STARTER_CATEGORIES = [
  "Batteries",
  "Brakes",
  "Charging",
  "Electrical",
  "Lighting",
  "Motor and drive",
  "Steering and suspension",
  "Tires and wheels",
  "Body and seats",
  "Other",
];

export type CategoryLists = Record<StockKind, string[]>;
export type CategoryRow = { name: string; count: number };

export const cleanCategory = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");
export const categoryKey = (value: string) => cleanCategory(value).toLowerCase();
export const findCategory = (list: readonly string[], name: string) => list.find((entry) => categoryKey(entry) === categoryKey(name));

export function sortCategories<T>(rows: T[], name: (row: T) => string): T[] {
  // "Other" reads best last.
  const last = (row: T) => (categoryKey(name(row)) === "other" ? 1 : 0);
  return [...rows].sort((a, b) => last(a) - last(b) || name(a).localeCompare(name(b), "en", { sensitivity: "base" }));
}

export function categoryProblem(value: unknown): string {
  const name = cleanCategory(value);
  if (!name) return "Enter a category name.";
  if (name.length > CATEGORY_MAX) return `Keep the category name to ${CATEGORY_MAX} characters.`;
  if (categoryKey(name) === categoryKey(NO_CATEGORY)) return "Pick a different name.";
  return "";
}

/** The list for one kind: saved categories plus any an item already uses. */
export function categoryRows(doc: Pick<StockDocument, "items" | "categories">, kind: StockKind): { rows: CategoryRow[]; suggested: boolean } {
  const stored = (doc.categories ?? []).filter((row) => row.kind === kind);
  const found = new Map<string, CategoryRow>();
  for (const row of stored) if (row.deletedAt == null) found.set(categoryKey(row.name), { name: row.name, count: 0 });
  for (const item of doc.items) {
    if (item.deletedAt != null || item.kind !== kind || !item.category?.trim()) continue;
    const key = categoryKey(item.category);
    const row = found.get(key) ?? { name: cleanCategory(item.category), count: 0 };
    row.count += 1;
    found.set(key, row);
  }
  if (kind === "part" && stored.length === 0 && found.size === 0) {
    return { rows: sortCategories(STARTER_CATEGORIES.map((name) => ({ name, count: 0 })), (row) => row.name), suggested: true };
  }
  return { rows: sortCategories([...found.values()], (row) => row.name), suggested: false };
}

export function categoryLists(doc: Pick<StockDocument, "items" | "categories">): CategoryLists {
  const names = (kind: StockKind) => categoryRows(doc, kind).rows.map((row) => row.name);
  return { part: names("part"), supply: names("supply") };
}
