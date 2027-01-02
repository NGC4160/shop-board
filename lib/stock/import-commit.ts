import { addCrossRef, countStock, createItem, editCrossRef, editItem, ensureCategory, settleCategories } from "@/lib/stock/catalog";
import { DRAFT_HEADERS } from "@/lib/stock/import";
import {
  checkDraft,
  clipRaw,
  fillAllFromCatalog,
  IMPORT_ROWS_MAX,
  knownCatalog,
  rowStamp,
  type DraftFields,
  type EditRow,
  type ImportSummary,
  type KnownCatalog,
  type SentRow,
} from "@/lib/stock/import-draft";
import { parseNgcNumber, samePartNumber } from "@/lib/stock/numbers";
import type { StockActor, StockDocument, StockKind } from "@/lib/stock/schema";

/** Reads a pasted list into editable rows and saves the edited rows. */

/** Computed columns on the shop's sheet. The app works these out itself. */
const IGNORED_HEADERS = new Set(["extended value", "extended cost", "ext value", "ext. value", "total value", "line total"]);

const ALIASES: Record<string, string> = {
  shelf: "location",
  bin: "location",
  "bin location": "location",
  description: "item description",
  "item name": "item description",
  "reorder at": "min on-hand",
  "reorder point": "min on-hand",
  "min order qty": "min order",
  "unit cost": "cost",
  "qty on hand": "qty",
  "on hand": "qty",
};

/** Splits CSV or tab-separated text. Quoted cells may hold line breaks. */
export function splitTable(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let started = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
    cell = "";
    started = false;
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"' && !started && !cell.trim()) {
      quoted = true;
      started = true;
      cell = "";
    } else if (char === separator) {
      row.push(cell);
      cell = "";
      started = false;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      endRow();
    } else cell += char;
  }
  endRow();
  return rows;
}

const headerKey = (value: string) => {
  const key = value.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ");
  return ALIASES[key] ?? key;
};

const isHeader = (cells: string[]) => {
  const keys = cells.map(headerKey);
  return keys.includes("item description") || (keys.includes("name") && keys.includes("location"));
};

export function readDraftRows(
  text: string,
  kind: StockKind,
  catalog: KnownCatalog,
): { ok: true; rows: EditRow[]; unknownHeaders: string[] } | { ok: false; error: string } {
  // Copying cells out of a spreadsheet gives tabs.
  let table = splitTable(text, "\t");
  let at = table.findIndex((cells) => cells.length > 1 && isHeader(cells));
  if (at < 0) {
    table = splitTable(text, ",");
    at = table.findIndex(isHeader);
  }
  if (at < 0) return { ok: false, error: "The list needs a header row with Item Description (or Name) and Location" };
  const raw = table[at]!;
  const headers = raw.map(headerKey);
  const unknownHeaders = raw.filter((_, i) => headers[i] && !DRAFT_HEADERS.known.has(headers[i]!) && !IGNORED_HEADERS.has(headers[i]!)).map((h) => h.trim());

  const seeds: { fields: DraftFields; fromOriginal: boolean }[] = [];
  for (const cells of table.slice(at + 1)) {
    const cell = (...names: string[]) => {
      for (const name of names) {
        const i = headers.indexOf(name);
        const value = i < 0 ? "" : clipRaw(cells[i]);
        if (value) return value;
      }
      return "";
    };
    let ngcNumber = cell(...DRAFT_HEADERS.ngc);
    let partNumber = cell(...DRAFT_HEADERS.part);
    if (!ngcNumber && parseNgcNumber(partNumber)) {
      ngcNumber = partNumber;
      partNumber = "";
    }
    const counted = cell("new count", "qty", "quantity");
    const original = cell("original qty");
    const fields: DraftFields = {
      kind,
      name: cell("item description", "name"),
      location: cell("location"),
      qty: counted || original,
      cost: cell("unit landed cost", "cost"),
      reorderAt: cell("min on-hand", "min on hand"),
      minOrder: cell("min order"),
      vendor: cell("vendor"),
      partNumber,
      note: cell("notes", "note"),
      ngcNumber: parseNgcNumber(ngcNumber)?.number ?? ngcNumber,
      barcode: cell("barcode"),
      category: cell("category"),
    };
    // Totals and spacer rows have no name. A nameless row that looks like an item stays, to be fixed.
    if (!fields.name && !fields.partNumber && !fields.ngcNumber && !(fields.location && fields.qty)) continue;
    seeds.push({ fields, fromOriginal: !counted && Boolean(original) && headers.includes("new count") });
  }
  if (seeds.length > IMPORT_ROWS_MAX) return { ok: false, error: `That list has ${seeds.length} rows. Import ${IMPORT_ROWS_MAX} or fewer at a time.` };
  const filled = fillAllFromCatalog(seeds.map((seed) => seed.fields), catalog);
  return {
    ok: true,
    unknownHeaders,
    rows: filled.map((fields, i) => ({ id: `r${i + 1}`, row: i + 1, fields, original: fields, skip: false, ...(seeds[i]!.fromOriginal ? { fromOriginal: true } : {}) })),
  };
}


export type DraftCommit =
  | { ok: true; doc: StockDocument; summary: ImportSummary }
  | { ok: false; error: string; status: number; catalog?: KnownCatalog };

export function commitDraft(doc: StockDocument, rows: SentRow[], actor: StockActor, idempotencyKey: string, now = Date.now()): DraftCommit {
  const catalog = knownCatalog(doc);
  const { rows: checked, totals } = checkDraft(rows, catalog);
  const moved = checked.filter((row, i) => !rows[i]!.skip && rowStamp(row) !== rows[i]!.stamp).length;
  if (moved > 0) {
    return {
      ok: false,
      status: 409,
      catalog,
      error: `Inventory changed since this preview, and ${moved === 1 ? "1 row is" : `${moved} rows are`} affected. Nothing was imported. Check the preview and import again.`,
    };
  }
  if (totals.invalid > 0) {
    const at = checked.findIndex((row) => row.action === "invalid");
    return { ok: false, status: 400, catalog, error: `Row ${rows[at]!.row}: ${checked[at]!.problems[0]!.message} Nothing was imported.` };
  }
  if (totals.add + totals.update === 0) return { ok: false, status: 400, error: "There is nothing new to import." };

  let next = doc;
  // Save today's lists first, so the suggested ones stay when an import adds to them.
  for (const row of checked) if (row.values?.category && row.action !== "unchanged") next = settleCategories(next, row.values.kind, now);
  for (const [i, row] of checked.entries()) {
    if (!row.values || row.action === "unchanged") continue;
    const key = `${idempotencyKey}:${i}`;
    const category = ensureCategory(next, row.values.kind, row.values.category, actor, `${key}:category`, now);
    next = category.doc;
    const v = { ...row.values, category: category.name };
    const details = {
      name: v.name,
      location: v.location,
      minOnHand: v.reorderAt,
      minOrderQty: v.minOrder,
      unitCostCents: v.costCents,
      note: v.note,
      barcode: v.barcode,
      category: v.category,
    };
    if (!row.existing) {
      const created = createItem(next, { ...details, kind: v.kind, vendor: v.vendor, partNumber: v.partNumber, qtyOnHand: 0 }, actor, `${key}:create`, now);
      if (!created.ok) return { ok: false, error: created.error, status: created.status ?? 400 };
      next = created.doc;
      if (v.qty > 0) {
        const counted = countStock(next, created.value.id, v.qty, "Imported starting count", actor, `${key}:count`, now);
        if (!counted.ok) return { ok: false, error: counted.error, status: counted.status ?? 400 };
        next = counted.doc;
      }
      continue;
    }
    const old = row.existing;
    const vendorMoved = row.changes.some((change) => change.field === "vendor");
    const change = row.vendorChange;
    let vendor = old.vendor;
    if (change?.type === "add") {
      const added = addCrossRef(next, old.id, { vendor: v.vendor, partNumber: v.partNumber }, actor, `${key}:ref`, now);
      if (!added.ok) return { ok: false, error: added.error, status: added.status ?? 400 };
      next = added.doc;
      if (vendorMoved) vendor = v.vendor;
    } else if (change?.type === "rename") {
      const was = old.refs.find((ref) => ref.id === change.refId)?.vendor ?? "";
      const renamed = editCrossRef(next, old.id, change.refId, { vendor: v.vendor }, actor, `${key}:ref`, now);
      if (!renamed.ok) return { ok: false, error: renamed.error, status: renamed.status ?? 400 };
      next = renamed.doc;
      if (!old.vendor || samePartNumber(old.vendor, was)) vendor = v.vendor;
    } else if (vendorMoved) vendor = v.vendor;

    if (vendor !== old.vendor || row.changes.some((c) => c.field !== "qty" && c.field !== "partNumber" && c.field !== "vendor")) {
      const edited = editItem(next, old.id, { ...details, vendor }, actor, `${key}:edit`, now);
      if (!edited.ok) return { ok: false, error: edited.error, status: edited.status ?? 400 };
      next = edited.doc;
    }
    if (v.qty !== old.qty) {
      const counted = countStock(next, old.id, v.qty, "Imported count", actor, `${key}:count`, now);
      if (!counted.ok) return { ok: false, error: counted.error, status: counted.status ?? 400 };
      next = counted.doc;
    }
  }
  return {
    ok: true,
    doc: { ...next, revision: doc.revision + 1, updatedAt: now },
    summary: {
      added: totals.add,
      updated: totals.update,
      unchanged: totals.unchanged,
      skipped: totals.skip,
      partsCents: totals.partsCents,
      suppliesCents: totals.suppliesCents,
      totalCents: totals.totalCents,
      noCost: totals.noCost,
    },
  };
}
