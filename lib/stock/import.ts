import { dollarsToCents } from "@/lib/stock/money";
import {
  clipText,
  createStockId,
  NAME_MAX,
  type StockActor,
  type StockDocument,
  type StockItem,
  type StockKind,
} from "@/lib/stock/schema";
import { createItem, editItem, countStock } from "@/lib/stock/catalog";
import { activeCrossRefs, nextNgcNumber, ngcCounters, parseNgcNumber, samePartNumber } from "@/lib/stock/numbers";

export type ImportRow = {
  kind: StockKind;
  name: string;
  location: string;
  qtyOnHand: number;
  minOrderQty: number | null;
  minOnHand: number | null;
  /** Only for matching an existing item. New items always get the next number. */
  ngcNumber: string;
  /** Becomes a vendor cross-reference. */
  partNumber: string;
  vendor: string;
  unitCostCents: number | null;
  note: string;
  barcode: string;
  category: string;
};

export type ImportDiffRow = {
  action: "add" | "update" | "unchanged" | "skip" | "invalid";
  reason: string;
  incoming: ImportRow;
  existingId: string | null;
  /** The existing item's number, or the one this row will get. */
  ngcNumber: string;
  crossRef: { vendor: string; partNumber: string; isNew: boolean } | null;
  changes: string[];
  errors: string[];
};

export type ImportParse = {
  rows: ImportRow[];
  previewSeed: { incoming: ImportRow; errors: string[] }[];
  unknownHeaders: string[];
  valid: boolean;
};

const PART_HEADERS = ["part number", "part_number", "partnumber", "part #", "part no", "vendor part number", "vendor part #", "vendor part no"];
const NGC_HEADERS = ["ngc number", "ngc part number", "ngc #", "ngc part #", "ngc internal part number", "internal part number"];

const KNOWN_HEADERS = new Set([
  ...PART_HEADERS,
  ...NGC_HEADERS,
  "location",
  "item description",
  "name",
  "original qty",
  "new count",
  "qty",
  "quantity",
  "min order",
  "min on-hand",
  "min on hand",
  "vendor",
  "unit landed cost",
  "cost",
  "notes",
  "note",
  "barcode",
  "category",
]);

export const DRAFT_HEADERS = { part: PART_HEADERS, ngc: NGC_HEADERS, known: KNOWN_HEADERS };

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

function firstCell(row: Record<string, string>, headers: string[]): string {
  for (const header of headers) if (row[header]?.trim()) return clipText(row[header], 80);
  return "";
}

function headerKey(value: string): string {
  return value.replace(/^\s+|\s+$/g, "").toLowerCase();
}

function rawQty(row: Record<string, string>): string {
  return (row["new count"] || row.qty || row.quantity || row["original qty"] || "").trim();
}

function parseQtyField(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  if (!raw) return { ok: true, value: 0 };
  if (!/^\d+(\.\d+)?$/.test(raw)) return { ok: false, error: `Quantity "${raw}" is not a number` };
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return { ok: false, error: `Quantity "${raw}" is not a number` };
  return { ok: true, value: parsed };
}

function optionalNumber(value: string | undefined, label: string, errors: string[]): number | null {
  if (!value?.trim()) return null;
  const raw = value.trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    errors.push(`${label} "${raw}" is not a number`);
    return null;
  }
  return Number(raw);
}

export function parseInventoryCsv(
  csv: string,
  kind: StockKind,
): { ok: true; parsed: ImportParse } | { ok: false; error: string } {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim());
  const headerIndex = lines.findIndex(
    (line) => /item description/i.test(line) || (/name/i.test(line) && /location/i.test(line)),
  );
  if (headerIndex < 0) return { ok: false, error: "The list needs a header row with Item Description (or Name) and Location" };
  const headers = splitCsvLine(lines[headerIndex]!).map(headerKey);
  const unknownHeaders = headers.filter((header) => header && !KNOWN_HEADERS.has(header));
  const rows: ImportRow[] = [];
  const previewSeed: { incoming: ImportRow; errors: string[] }[] = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    const name = clipText(row["item description"] || row["name"] || "", NAME_MAX);
    if (!name) continue;
    const errors: string[] = [];
    const qty = parseQtyField(rawQty(row));
    if (!qty.ok) errors.push(qty.error);
    const location = clipText(row.location || "", 80);
    if (!location) errors.push("Location is missing");
    let ngcNumber = firstCell(row, NGC_HEADERS);
    let partNumber = firstCell(row, PART_HEADERS);
    // An NGC number typed into the part number column still identifies the item.
    if (!ngcNumber && parseNgcNumber(partNumber)) {
      ngcNumber = partNumber;
      partNumber = "";
    }
    if (ngcNumber && !parseNgcNumber(ngcNumber)) errors.push(`"${ngcNumber}" is not an NGC number`);
    if (parseNgcNumber(partNumber)) errors.push("Put the NGC number in its own NGC Number column");
    const incoming: ImportRow = {
      kind,
      name,
      location,
      qtyOnHand: qty.ok ? qty.value : 0,
      minOrderQty: optionalNumber(row["min order"], "Min order", errors),
      minOnHand: optionalNumber(row["min on-hand"] || row["min on hand"], "Min on-hand", errors),
      ngcNumber: parseNgcNumber(ngcNumber)?.number ?? ngcNumber,
      partNumber,
      vendor: clipText(row.vendor || "", 80),
      unitCostCents: dollarsToCents(row["unit landed cost"] || row.cost || ""),
      note: clipText(row.notes || row.note || "", 400),
      barcode: clipText(row.barcode || "", 80),
      category: clipText(row.category || (kind === "supply" ? "Shop supplies" : ""), 80),
    };
    const costRaw = (row["unit landed cost"] || row.cost || "").trim();
    if (costRaw && incoming.unitCostCents == null) errors.push(`Cost "${costRaw}" is not a dollar amount`);
    previewSeed.push({ incoming, errors });
    if (errors.length === 0) rows.push(incoming);
  }
  return {
    ok: true,
    parsed: {
      rows,
      previewSeed,
      unknownHeaders,
      valid: previewSeed.length > 0 && previewSeed.every((row) => row.errors.length === 0) && unknownHeaders.length === 0,
    },
  };
}

function hasCrossRef(item: StockItem, partNumber: string): boolean {
  return activeCrossRefs(item).some((ref) => samePartNumber(ref.partNumber, partNumber));
}

function matchExisting(items: StockItem[], row: ImportRow): StockItem | undefined {
  const live = items.filter((item) => item.deletedAt == null && item.kind === row.kind);
  if (row.ngcNumber) return live.find((item) => item.ngcNumber === row.ngcNumber);
  if (row.partNumber) {
    const byNumber = live.find((item) => hasCrossRef(item, row.partNumber));
    if (byNumber) return byNumber;
  }
  return live.find(
    (item) =>
      item.name.trim().toLowerCase() === row.name.trim().toLowerCase() &&
      item.location.trim().toLowerCase() === row.location.trim().toLowerCase(),
  );
}

export function previewImport(doc: StockDocument, parsed: ImportParse): ImportDiffRow[] {
  let counters = ngcCounters(doc);
  const invalid = (incoming: ImportRow, errors: string[]): ImportDiffRow => ({
    action: "invalid",
    reason: errors.join(". "),
    incoming,
    existingId: null,
    ngcNumber: "",
    crossRef: null,
    changes: [],
    errors,
  });
  return parsed.previewSeed.map(({ incoming, errors }) => {
    if (errors.length > 0) return invalid(incoming, errors);
    const existing = matchExisting(doc.items, incoming);
    if (!existing && incoming.ngcNumber) {
      return invalid(incoming, [`No ${incoming.kind === "supply" ? "shop supply" : "part"} has ${incoming.ngcNumber}. Clear it to add a new item`]);
    }
    const crossRef = incoming.partNumber
      ? { vendor: incoming.vendor, partNumber: incoming.partNumber, isNew: !existing || !hasCrossRef(existing, incoming.partNumber) }
      : null;
    if (!existing) {
      const next = nextNgcNumber(counters, incoming.kind);
      counters = next.counters;
      return { action: "add", reason: "New item", incoming, existingId: null, ngcNumber: next.ngcNumber, crossRef, changes: ["create"], errors: [] };
    }
    const known = { incoming, existingId: existing.id, ngcNumber: existing.ngcNumber, crossRef };
    const changes: string[] = [];
    if (crossRef?.isNew) changes.push("new vendor number");
    if (existing.qtyOnHand !== incoming.qtyOnHand) changes.push(`qty ${existing.qtyOnHand} → ${incoming.qtyOnHand}`);
    if (existing.location !== incoming.location) changes.push("location");
    if (existing.vendor !== incoming.vendor) changes.push("vendor");
    if (existing.minOnHand !== incoming.minOnHand) changes.push("min on-hand");
    if (existing.minOrderQty !== incoming.minOrderQty) changes.push("min order");
    if (existing.unitCostCents !== incoming.unitCostCents) changes.push("cost");
    if (existing.note !== incoming.note) changes.push("note");
    if (changes.length === 0) {
      return { action: "unchanged", reason: "Already matches", ...known, changes, errors: [] };
    }
    return { action: "update", reason: "Fields differ", ...known, changes, errors: [] };
  });
}

export function commitImport(
  doc: StockDocument,
  rows: ImportRow[],
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): { ok: true; doc: StockDocument; added: number; updated: number; unchanged: number } | { ok: false; error: string } {
  let next = doc;
  let added = 0;
  let updated = 0;
  let unchanged = 0;
  const preview = previewImport(doc, {
    rows,
    previewSeed: rows.map((incoming) => ({ incoming, errors: [] })),
    unknownHeaders: [],
    valid: true,
  });
  const bad = preview.find((diff) => diff.action === "invalid");
  if (bad) return { ok: false, error: bad.reason };
  for (const [index, diff] of preview.entries()) {
    const key = `${idempotencyKey}:${index}`;
    if (diff.action === "unchanged") {
      unchanged += 1;
      continue;
    }
    if (diff.action === "add") {
      const created = createItem(next, { ...diff.incoming, ngcNumber: undefined, qtyOnHand: 0 }, actor, `${key}:create`, now);
      if (!created.ok) return created;
      next = created.doc;
      if (diff.incoming.qtyOnHand > 0) {
        const counted = countStock(next, created.value.id, diff.incoming.qtyOnHand, "Imported starting count", actor, `${key}:count`, now);
        if (!counted.ok) return counted;
        next = counted.doc;
      }
      added += 1;
      continue;
    }
    if (diff.action === "update" && diff.existingId) {
      const edited = editItem(
        next,
        diff.existingId,
        {
          location: diff.incoming.location,
          vendor: diff.incoming.vendor,
          minOnHand: diff.incoming.minOnHand,
          minOrderQty: diff.incoming.minOrderQty,
          unitCostCents: diff.incoming.unitCostCents,
          note: diff.incoming.note,
          partNumber: diff.incoming.partNumber,
          barcode: diff.incoming.barcode,
          category: diff.incoming.category,
        },
        actor,
        `${key}:edit`,
        now,
      );
      if (!edited.ok) return edited;
      next = edited.doc;
      if (edited.value.qtyOnHand !== diff.incoming.qtyOnHand) {
        const counted = countStock(next, diff.existingId, diff.incoming.qtyOnHand, "Imported count", actor, `${key}:count`, now);
        if (!counted.ok) return counted;
        next = counted.doc;
      }
      updated += 1;
    }
  }
  return { ok: true, doc: next, added, updated, unchanged };
}

export function importBatchId(): string {
  return createStockId();
}
