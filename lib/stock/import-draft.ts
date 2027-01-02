import { categoryKey, categoryLists, cleanCategory, findCategory, NO_CATEGORY, type CategoryLists } from "@/lib/stock/category-list";
import { formatCents, lineValueCents } from "@/lib/stock/money";
import { MAX_STARTING_QTY } from "@/lib/stock/new-item";
import { activeCrossRefs, nextNgcNumber, ngcCounters, parseNgcNumber, roundQty, vendorLines } from "@/lib/stock/numbers";
import {
  BARCODE_MAX,
  CATEGORY_MAX,
  isStockKind,
  LOCATION_MAX,
  NAME_MAX,
  NOTE_MAX,
  PART_NUMBER_MAX,
  VENDOR_MAX,
  type NgcCounters,
  type StockDocument,
  type StockKind,
} from "@/lib/stock/schema";

/**
 * The editable import preview. The browser and the server run the same checks,
 * so what a card shows is what the import saves.
 */

export const IMPORT_ROWS_MAX = 2000;
const COST_MAX_CENTS = 100_000_000;
const RAW_MAX = 1000;

/** Everything stays text while it is being edited. */
export type DraftFields = {
  kind: StockKind;
  name: string;
  location: string;
  qty: string;
  cost: string;
  reorderAt: string;
  minOrder: string;
  vendor: string;
  partNumber: string;
  note: string;
  ngcNumber: string;
  barcode: string;
  category: string;
};

export type DraftField = keyof DraftFields;

export const FIELD_LABELS: Record<DraftField, string> = {
  kind: "Type",
  name: "Name",
  location: "Shelf",
  qty: "Quantity",
  cost: "Unit cost",
  reorderAt: "Reorder at",
  minOrder: "Min order",
  vendor: "Vendor",
  partNumber: "Vendor part number",
  note: "Notes",
  ngcNumber: "NGC number",
  barcode: "Barcode",
  category: "Category",
};

export const TEXT_LIMITS: Partial<Record<DraftField, number>> = {
  name: NAME_MAX,
  location: LOCATION_MAX,
  vendor: VENDOR_MAX,
  partNumber: PART_NUMBER_MAX,
  note: NOTE_MAX,
  ngcNumber: PART_NUMBER_MAX,
  barcode: BARCODE_MAX,
  category: CATEGORY_MAX,
};

const FIELDS = Object.keys(FIELD_LABELS) as DraftField[];

export type DraftRow = {
  id: string;
  /** Position in the pasted list, starting at 1. */
  row: number;
  fields: DraftFields;
  skip: boolean;
};

/** A row as the browser keeps it. */
export type EditRow = DraftRow & {
  original: DraftFields;
  /** New Count was blank, so the quantity came from Original Qty. */
  fromOriginal?: boolean;
};

export type KnownItem = {
  id: string;
  ngcNumber: string;
  kind: StockKind;
  name: string;
  location: string;
  qty: number;
  costCents: number | null;
  reorderAt: number | null;
  minOrder: number | null;
  vendor: string;
  refs: { id: string; vendor: string; partNumber: string }[];
  lineCount: number;
  note: string;
  barcode: string;
  category: string;
};

export type KnownCatalog = { items: KnownItem[]; counters: NgcCounters; categories?: CategoryLists };

export function knownCatalog(doc: StockDocument): KnownCatalog {
  return {
    counters: ngcCounters(doc),
    categories: categoryLists(doc),
    items: doc.items
      .filter((item) => item.deletedAt == null)
      .map((item) => ({
        id: item.id,
        ngcNumber: item.ngcNumber,
        kind: item.kind,
        name: item.name,
        location: item.location,
        qty: item.qtyOnHand,
        costCents: item.unitCostCents,
        reorderAt: item.minOnHand,
        minOrder: item.minOrderQty,
        vendor: item.vendor,
        refs: activeCrossRefs(item).map((ref) => ({ id: ref.id, vendor: ref.vendor, partNumber: ref.partNumber })),
        lineCount: vendorLines(item).length,
        note: item.note,
        barcode: item.barcode,
        category: item.category,
      })),
  };
}

const fold = (value: string) => value.trim().toLowerCase();
const same = (a: string, b: string) => fold(a) === fold(b);

export function costText(cents: number | null): string {
  return cents == null ? "" : (cents / 100).toFixed(2);
}

const qtyText = (value: number | null) => (value == null ? "" : String(value));

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** "1,200" and "12.5" are numbers. */
function plainNumber(raw: string): string | null {
  const text = raw.trim();
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) return text.replace(/,/g, "");
  return /^(\d+(\.\d*)?|\.\d+)$/.test(text) ? text : null;
}

export function readQty(raw: string, label: string): Parsed<number | null> {
  if (!raw.trim()) return { ok: true, value: null };
  const text = plainNumber(raw);
  if (text == null) return { ok: false, error: `${label} must be a number, 0 or more. "${raw.trim().slice(0, 30)}" is not.` };
  const value = roundQty(Number(text));
  if (value > MAX_STARTING_QTY) return { ok: false, error: `${label} cannot be more than ${MAX_STARTING_QTY.toLocaleString("en-US")}.` };
  return { ok: true, value };
}

export function readCost(raw: string): Parsed<number | null> {
  if (!raw.trim()) return { ok: true, value: null };
  const text = plainNumber(raw.trim().replace(/^\$\s*/, ""));
  if (text == null) return { ok: false, error: `Unit cost must be a dollar amount, like 12.50. "${raw.trim().slice(0, 30)}" is not.` };
  const cents = Math.round(Number(text) * 100);
  if (cents > COST_MAX_CENTS) return { ok: false, error: `Unit cost cannot be more than ${formatCents(COST_MAX_CENTS)}.` };
  return { ok: true, value: cents };
}

/** A typed cost in dollars, or the text itself when it is not an amount. */
export function shownCost(raw: string): string {
  const parsed = readCost(raw);
  return parsed.ok ? formatCents(parsed.value) || "—" : raw.trim();
}

export type ImportValues = {
  kind: StockKind;
  name: string;
  location: string;
  qty: number;
  costCents: number | null;
  reorderAt: number | null;
  minOrder: number | null;
  vendor: string;
  partNumber: string;
  note: string;
  barcode: string;
  category: string;
};

export type VendorChange = { type: "add" } | { type: "rename"; refId: string } | null;

export type RowProblem = { field: DraftField | null; message: string };

export type RowChange = { field: DraftField; before: string; after: string };

export type RowAction = "add" | "update" | "unchanged" | "skip" | "invalid";

export type CheckedRow = {
  id: string;
  action: RowAction;
  existing: KnownItem | null;
  ngcNumber: string;
  /** What will be saved. Null while the row has problems. */
  values: ImportValues | null;
  vendorChange: VendorChange;
  changes: RowChange[];
  problems: RowProblem[];
  valueCents: number;
};

export type ImportTotals = { add: number; update: number; unchanged: number; skip: number; invalid: number; partsCents: number; suppliesCents: number; totalCents: number; noCost: number };

export type ImportSummary = { added: number; updated: number; unchanged: number; skipped: number; partsCents: number; suppliesCents: number; totalCents: number; noCost: number };

type Index = { categories: CategoryLists; byNgc: Map<string, KnownItem>; byPart: Map<string, KnownItem[]>; byName: Map<string, KnownItem> };

const partKey = (kind: string, partNumber: string) => `${kind}\n${fold(partNumber)}`;
const nameKey = (kind: string, name: string, location: string) => `${kind}\n${fold(name)}\n${fold(location)}`;

function indexCatalog(catalog: KnownCatalog): Index {
  const index: Index = { categories: catalog.categories ?? { part: [], supply: [] }, byNgc: new Map(), byPart: new Map(), byName: new Map() };
  for (const item of catalog.items) {
    if (item.ngcNumber) index.byNgc.set(item.ngcNumber, item);
    for (const ref of item.refs) {
      if (!ref.partNumber) continue;
      const key = partKey(item.kind, ref.partNumber);
      const list = index.byPart.get(key) ?? [];
      if (!list.includes(item)) list.push(item);
      index.byPart.set(key, list);
    }
    const key = nameKey(item.kind, item.name, item.location);
    if (!index.byName.has(key)) index.byName.set(key, item);
  }
  return index;
}

const kindName = (kind: StockKind) => (kind === "supply" ? "shop supply" : "part");
export const kindLabel = (kind: StockKind) => (kind === "supply" ? "Shop supply" : "Part");

function matchItem(index: Index, fields: DraftFields): KnownItem | null {
  if (fields.ngcNumber.trim()) {
    const found = index.byNgc.get(parseNgcNumber(fields.ngcNumber)?.number ?? "");
    return found && found.kind === fields.kind ? found : null;
  }
  if (fields.partNumber.trim()) {
    const hits = index.byPart.get(partKey(fields.kind, fields.partNumber)) ?? [];
    const exact = hits.find((item) => item.refs.some((ref) => same(ref.partNumber, fields.partNumber) && same(ref.vendor, fields.vendor)));
    if (hits.length > 0) return exact ?? hits[0]!;
  }
  if (!fields.name.trim()) return null;
  return index.byName.get(nameKey(fields.kind, fields.name, fields.location)) ?? null;
}

/** The vendor line of an existing item that this row talks about. */
function matchRef(item: KnownItem, partNumber: string, vendor: string) {
  if (!partNumber.trim()) return null;
  const hits = item.refs.filter((ref) => ref.partNumber && same(ref.partNumber, partNumber));
  return hits.find((ref) => same(ref.vendor, vendor)) ?? hits[0] ?? null;
}

function currentVendor(item: KnownItem, partNumber: string, vendor: string): string {
  return matchRef(item, partNumber, vendor)?.vendor || item.vendor;
}

/** The values on file for a matched item, as text for the form. */
export function fieldsOnFile(item: KnownItem, fields: DraftFields): Partial<Record<DraftField, string>> {
  return {
    name: item.name,
    location: item.location,
    qty: qtyText(item.qty),
    cost: costText(item.costCents),
    reorderAt: qtyText(item.reorderAt),
    minOrder: qtyText(item.minOrder),
    vendor: currentVendor(item, fields.partNumber, fields.vendor),
    note: item.note,
    barcode: item.barcode,
    category: item.category,
  };
}

const KEEPABLE: DraftField[] = ["location", "qty", "cost", "reorderAt", "minOrder", "vendor", "note", "barcode", "category"];

/** Fills blank cells of matched rows with what is on file, so the form shows it. */
function fillFromCatalog(fields: DraftFields, index: Index): DraftFields {
  const item = matchItem(index, fields);
  if (!item) return fields;
  const onFile = fieldsOnFile(item, fields);
  const next = { ...fields };
  for (const field of KEEPABLE) if (!next[field].trim()) (next as Record<DraftField, string>)[field] = onFile[field] ?? "";
  return next;
}

export function fillAllFromCatalog(rows: DraftFields[], catalog: KnownCatalog): DraftFields[] {
  const index = indexCatalog(catalog);
  return rows.map((fields) => fillFromCatalog(fields, index));
}

const shown = (value: string | number | null) => (value == null || value === "" ? "blank" : String(value));
const money = (cents: number | null) => (cents == null ? "blank" : formatCents(cents));

function checkRow(row: DraftRow, index: Index): CheckedRow {
  const f = row.fields;
  const existing = matchItem(index, f);
  const base: CheckedRow = { id: row.id, action: "skip", existing, ngcNumber: existing?.ngcNumber ?? "", values: null, vendorChange: null, changes: [], problems: [], valueCents: 0 };
  if (row.skip) return base;

  const problems: RowProblem[] = [];
  const problem = (field: DraftField | null, message: string) => problems.push({ field, message });
  const text = (field: DraftField) => f[field].trim();
  for (const [field, max] of Object.entries(TEXT_LIMITS) as [DraftField, number][]) {
    if (text(field).length > max) problem(field, `${FIELD_LABELS[field]} is too long. Keep it to ${max} characters.`);
  }
  const take = (field: DraftField, parsed: Parsed<number | null>) => {
    if (parsed.ok) return parsed.value;
    problem(field, parsed.error);
    return null;
  };

  const name = text("name");
  if (!name) problem("name", "Enter a name.");
  const location = text("location") || (existing?.location ?? "");
  if (!location) problem("location", "Enter a shelf.");
  const qty = take("qty", readQty(f.qty, "Quantity")) ?? (text("qty") ? 0 : (existing?.qty ?? null));
  if (qty == null) problem("qty", "Enter a quantity. Use 0 if there are none.");
  const cost = take("cost", readCost(f.cost));
  const reorderAt = take("reorderAt", readQty(f.reorderAt, "Reorder at"));
  const minOrder = take("minOrder", readQty(f.minOrder, "Min order"));

  if (text("ngcNumber") && !existing) {
    const parsed = parseNgcNumber(f.ngcNumber);
    if (!parsed) problem("ngcNumber", `"${text("ngcNumber").slice(0, 30)}" is not an NGC number.`);
    else if (parsed.kind !== f.kind && index.byNgc.has(parsed.number)) problem("ngcNumber", `${parsed.number} is a ${kindName(parsed.kind)}. Switch the type back, or clear the NGC number to add a new ${kindName(f.kind)}.`);
    else problem("ngcNumber", `No item has ${parsed.number}. Clear it to add a new item.`);
  }
  const partNumber = text("partNumber");
  if (parseNgcNumber(partNumber)) problem("partNumber", "That is an NGC number. Enter the vendor's part number.");

  const typedCategory = cleanCategory(f.category);
  const category = typedCategory ? (findCategory(index.categories[f.kind], typedCategory) ?? typedCategory) : "";
  if (categoryKey(category) === categoryKey(NO_CATEGORY)) problem("category", "Pick a different category, or leave it blank.");

  // A blank cell on a matched item keeps what is on file.
  const values: ImportValues = {
    kind: f.kind,
    name,
    location,
    qty: qty ?? 0,
    costCents: cost ?? existing?.costCents ?? null,
    reorderAt: reorderAt ?? existing?.reorderAt ?? null,
    minOrder: minOrder ?? existing?.minOrder ?? null,
    vendor: text("vendor") || (existing ? currentVendor(existing, partNumber, "") : ""),
    partNumber,
    note: text("note") || (existing?.note ?? ""),
    barcode: text("barcode") || (existing?.barcode ?? ""),
    category: category || (existing?.category ?? ""),
  };

  let vendorChange: VendorChange = null;
  const changes: RowChange[] = [];
  if (existing) {
    const ref = matchRef(existing, partNumber, values.vendor);
    const before = currentVendor(existing, partNumber, values.vendor);
    if (partNumber && !ref) {
      vendorChange = { type: "add" };
      const other = (index.byPart.get(partKey(f.kind, partNumber)) ?? []).find((item) => item.id !== existing.id);
      if (other) problem("partNumber", `${other.name} (${other.ngcNumber}) already has vendor part number ${partNumber}.`);
    } else if (ref && values.vendor && !same(ref.vendor, values.vendor) && (ref.vendor || !same(existing.vendor, values.vendor))) {
      vendorChange = { type: "rename", refId: ref.id };
    }
    const diff = (field: DraftField, was: string, now: string, differs = was !== now) => {
      if (differs) changes.push({ field, before: was, after: now });
    };
    diff("name", shown(existing.name), shown(values.name));
    diff("location", shown(existing.location), shown(values.location));
    diff("qty", shown(existing.qty), shown(values.qty));
    diff("cost", money(existing.costCents), money(values.costCents));
    diff("reorderAt", shown(existing.reorderAt), shown(values.reorderAt));
    diff("minOrder", shown(existing.minOrder), shown(values.minOrder));
    diff("vendor", shown(before), shown(values.vendor), !same(before, values.vendor));
    if (vendorChange?.type === "add") diff("partNumber", existing.refs.map((r) => r.partNumber).filter(Boolean).join(", ") || "blank", `adds ${partNumber}`, true);
    diff("note", shown(existing.note), shown(values.note));
    diff("barcode", shown(existing.barcode), shown(values.barcode));
    diff("category", shown(existing.category), shown(values.category), categoryKey(existing.category) !== categoryKey(values.category));
  }

  if (problems.length > 0) return { ...base, action: "invalid", problems };
  return {
    ...base,
    action: !existing ? "add" : changes.length > 0 ? "update" : "unchanged",
    values,
    vendorChange,
    changes,
    valueCents: lineValueCents(values.qty, values.costCents),
  };
}

/** Checks every row, including clashes between rows, and adds up the totals. */
export function checkDraft(rows: readonly DraftRow[], catalog: KnownCatalog): { rows: CheckedRow[]; totals: ImportTotals } {
  const index = indexCatalog(catalog);
  const checked = rows.map((row) => checkRow(row, index));

  const groups = new Map<string, { at: number; field: DraftField; what: string }[]>();
  const join = (key: string, at: number, field: DraftField, what: string) => {
    const list = groups.get(key);
    if (list) list.push({ at, field, what });
    else groups.set(key, [{ at, field, what }]);
  };
  rows.forEach((row, at) => {
    if (row.skip) return;
    const f = row.fields;
    const existing = checked[at]!.existing;
    if (f.partNumber.trim()) {
      const who = f.vendor.trim() ? `the same vendor and part number` : `the same part number`;
      join(`p\n${partKey(f.kind, f.partNumber)}\n${fold(f.vendor)}`, at, "partNumber", `has ${who}`);
    }
    if (existing) join(`e\n${existing.id}`, at, f.partNumber.trim() ? "partNumber" : "name", `also updates ${existing.name}`);
    else if (f.name.trim() && f.location.trim()) join(`n\n${nameKey(f.kind, f.name, f.location)}`, at, "name", "has the same name and shelf");
  });
  const clashed = new Set<string>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (const mine of list) {
      const other = list.find((entry) => entry !== mine)!;
      const pair = `${mine.at}:${other.at}`;
      if (clashed.has(pair)) continue;
      clashed.add(pair);
      const more = list.length > 2 ? ` (and ${list.length - 2} more)` : "";
      checked[mine.at]!.problems.push({ field: mine.field, message: `Row ${rows[other.at]!.row}${more} ${mine.what}. Fix or skip one of them.` });
    }
  }

  const totals: ImportTotals = { add: 0, update: 0, unchanged: 0, skip: 0, invalid: 0, partsCents: 0, suppliesCents: 0, totalCents: 0, noCost: 0 };
  let counters = catalog.counters;
  for (const row of checked) {
    if (row.problems.length > 0) Object.assign(row, { action: "invalid", values: null, changes: [], vendorChange: null, valueCents: 0 });
    totals[row.action] += 1;
    if (!row.values) continue;
    if (row.action === "add") {
      const next = nextNgcNumber(counters, row.values.kind);
      row.ngcNumber = next.ngcNumber;
      counters = next.counters;
    }
    if (row.values.costCents == null) totals.noCost += 1;
    if (row.values.kind === "supply") totals.suppliesCents += row.valueCents;
    else totals.partsCents += row.valueCents;
    totals.totalCents += row.valueCents;
  }
  return { rows: checked, totals };
}

/** Short fingerprint for spotting changes. Not for security. */
export function shortHash(text: string): string {
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b, 33) ^ code;
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}-${text.length}`;
}

export type NewCategory = { kind: StockKind; name: string; rows: number };

/** Category names in the list that inventory does not have yet. */
export function newCategories(rows: readonly CheckedRow[], catalog: KnownCatalog): NewCategory[] {
  const found = new Map<string, NewCategory>();
  for (const row of rows) {
    if (!row.values?.category || row.action === "unchanged") continue;
    const { kind, category } = row.values;
    if (findCategory(catalog.categories?.[kind] ?? [], category)) continue;
    const key = `${kind}\n${categoryKey(category)}`;
    const entry = found.get(key) ?? { kind, name: category, rows: 0 };
    entry.rows += 1;
    found.set(key, entry);
  }
  return [...found.values()];
}

/** Clears one category from every row that uses it. */
export function withoutCategory<T extends DraftRow>(rows: readonly T[], kind: StockKind, name: string): T[] {
  return rows.map((row) => (row.fields.kind === kind && categoryKey(row.fields.category) === categoryKey(name) ? { ...row, fields: { ...row.fields, category: "" } } : row));
}

/** What the person saw for one row. The server refuses to save anything else. */
export function rowStamp(row: CheckedRow): string {
  return row.existing ? `${row.action}:${shortHash(JSON.stringify(row.existing))}` : row.action;
}

export type SentRow = DraftRow & { stamp: string };

export function rowsToSend(rows: readonly DraftRow[], checked: readonly CheckedRow[]): SentRow[] {
  return rows.map((row, at) => ({ id: row.id, row: row.row, fields: row.fields, skip: row.skip, stamp: row.skip ? "skip" : rowStamp(checked[at]!) }));
}

export function readFields(input: unknown): DraftFields | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  if (!isStockKind(raw.kind)) return null;
  const fields = { kind: raw.kind } as DraftFields;
  for (const field of FIELDS) {
    if (field === "kind") continue;
    const value = raw[field] ?? "";
    if (typeof value !== "string" || value.length > RAW_MAX) return null;
    fields[field] = value;
  }
  return fields;
}

export const clipRaw = (value: string | undefined) => (value ?? "").trim().slice(0, RAW_MAX);

export function readSentRows(input: unknown): SentRow[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > IMPORT_ROWS_MAX) return null;
  const rows: SentRow[] = [];
  const ids = new Set<string>();
  for (const entry of input as Record<string, unknown>[]) {
    const fields = readFields(entry?.fields);
    if (!fields || typeof entry.id !== "string" || ids.has(entry.id) || typeof entry.row !== "number" || typeof entry.stamp !== "string") return null;
    ids.add(entry.id);
    rows.push({ id: entry.id, row: entry.row, fields, skip: entry.skip === true, stamp: entry.stamp });
  }
  return rows;
}

/* Browser-side helpers for the preview screen. */

export function editedFields(row: EditRow): DraftField[] {
  return FIELDS.filter((field) => row.fields[field].trim() !== row.original[field].trim());
}

export function needFixLabel(count: number): string {
  return count === 1 ? "1 row needs a fix" : `${count} rows need a fix`;
}

export type DraftFilter = "all" | "invalid" | "add" | "update" | "unchanged" | "skip" | "edited" | "uncounted";

export function isUncounted(row: EditRow): boolean {
  return Boolean(row.fromOriginal) && !row.skip && row.fields.qty === row.original.qty;
}

export function matchesFilter(filter: DraftFilter, row: EditRow, checked: CheckedRow): boolean {
  if (filter === "all") return true;
  if (filter === "edited") return editedFields(row).length > 0;
  if (filter === "uncounted") return isUncounted(row);
  return checked.action === filter;
}

export function matchesSearch(query: string, row: EditRow, checked: CheckedRow): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const f = row.fields;
  const hay = fold([f.name, f.location, f.vendor, f.partNumber, f.note, f.ngcNumber, f.barcode, f.category, checked.ngcNumber, checked.existing?.name ?? "", `row ${row.row}`].join(" "));
  return words.every((word) => hay.includes(word));
}

/** Ids in screen order: rows with problems first, each group in list order. */
export function draftOrder(rows: readonly EditRow[], checked: readonly CheckedRow[], filter: DraftFilter, query: string): string[] {
  const top: string[] = [];
  const rest: string[] = [];
  rows.forEach((row, at) => {
    const result = checked[at]!;
    if (!matchesFilter(filter, row, result) || !matchesSearch(query, row, result)) return;
    (result.action === "invalid" ? top : rest).push(row.id);
  });
  return [...top, ...rest];
}

export type ImportDraft = {
  version: 1;
  owner: string;
  savedAt: number;
  kind: StockKind;
  csv: string;
  source: { kind: StockKind; csv: string };
  rows: EditRow[];
  removed: number;
  catalog: KnownCatalog;
  unknownHeaders: string[];
  ignoreUnknown: boolean;
  /** Reused when the same import is sent again, so it cannot apply twice. */
  attempt: { key: string; hash: string } | null;
};

export const IMPORT_DRAFT_KEY = "ngc-stock-import-draft";

export function draftHasEdits(draft: Pick<ImportDraft, "rows" | "removed">): boolean {
  return draft.removed > 0 || draft.rows.some((row) => row.skip || editedFields(row).length > 0);
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function saveDraft(store: Store, draft: ImportDraft): boolean {
  try {
    store.setItem(IMPORT_DRAFT_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(store: Store): void {
  try {
    store.removeItem(IMPORT_DRAFT_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** The saved draft, only for the person who made it. */
export function loadDraft(store: Store, owner: string): ImportDraft | null {
  try {
    const draft = JSON.parse(store.getItem(IMPORT_DRAFT_KEY) ?? "null") as ImportDraft | null;
    if (!draft || draft.version !== 1 || !owner || draft.owner !== owner) return null;
    if (!Array.isArray(draft.rows) || !Array.isArray(draft.catalog?.items) || !draft.source) return null;
    if (!draft.rows.every((row) => readFields(row.fields) && readFields(row.original))) return null;
    return draft;
  } catch {
    return null;
  }
}
