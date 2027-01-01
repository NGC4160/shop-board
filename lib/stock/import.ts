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

export type ImportRow = {
  kind: StockKind;
  name: string;
  location: string;
  qtyOnHand: number;
  minOrderQty: number | null;
  minOnHand: number | null;
  partNumber: string;
  vendor: string;
  unitCostCents: number | null;
  note: string;
  barcode: string;
  category: string;
};

export type ImportDiffRow = {
  action: "add" | "update" | "unchanged" | "skip";
  reason: string;
  incoming: ImportRow;
  existingId: string | null;
  changes: string[];
};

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

function headerKey(value: string): string {
  return value.replace(/^\s+|\s+$/g, "").toLowerCase();
}

function qtyFrom(row: Record<string, string>): number {
  const next = row["new count"]?.trim();
  const original = row["original qty"]?.trim();
  const raw = next || original || "0";
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function optionalNumber(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function parseInventoryCsv(csv: string, kind: StockKind): { ok: true; rows: ImportRow[] } | { ok: false; error: string } {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim());
  const headerIndex = lines.findIndex(
    (line) => /item description/i.test(line) || (/name/i.test(line) && /location/i.test(line)),
  );
  if (headerIndex < 0) return { ok: false, error: "CSV needs a header row with Item Description (or Name) and Location" };
  const headers = splitCsvLine(lines[headerIndex]!).map(headerKey);
  const rows: ImportRow[] = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = cells[index] ?? "";
    });
    const name = clipText(row["item description"] || row["name"] || "", NAME_MAX);
    if (!name) continue;
    rows.push({
      kind,
      name,
      location: clipText(row.location || "", 80),
      qtyOnHand: qtyFrom(row),
      minOrderQty: optionalNumber(row["min order"]),
      minOnHand: optionalNumber(row["min on-hand"] || row["min on hand"]),
      partNumber: clipText(row["part number"] || "", 80),
      vendor: clipText(row.vendor || "", 80),
      unitCostCents: dollarsToCents(row["unit landed cost"] || row.cost || ""),
      note: clipText(row.notes || row.note || "", 400),
      barcode: clipText(row.barcode || "", 80),
      category: clipText(row.category || (kind === "supply" ? "Shop supplies" : ""), 80),
    });
  }
  return { ok: true, rows };
}

function matchExisting(items: StockItem[], row: ImportRow): StockItem | undefined {
  const live = items.filter((item) => item.deletedAt == null && item.kind === row.kind);
  if (row.partNumber) {
    const byNumber = live.find((item) => item.partNumber.trim().toLowerCase() === row.partNumber.trim().toLowerCase());
    if (byNumber) return byNumber;
  }
  return live.find(
    (item) =>
      item.name.trim().toLowerCase() === row.name.trim().toLowerCase() &&
      item.location.trim().toLowerCase() === row.location.trim().toLowerCase(),
  );
}

export function previewImport(doc: StockDocument, rows: ImportRow[]): ImportDiffRow[] {
  return rows.map((incoming) => {
    const existing = matchExisting(doc.items, incoming);
    if (!existing) {
      return { action: "add", reason: "New item", incoming, existingId: null, changes: ["create"] };
    }
    const changes: string[] = [];
    if (existing.qtyOnHand !== incoming.qtyOnHand) changes.push(`qty ${existing.qtyOnHand} → ${incoming.qtyOnHand}`);
    if (existing.location !== incoming.location) changes.push("location");
    if (existing.vendor !== incoming.vendor) changes.push("vendor");
    if (existing.minOnHand !== incoming.minOnHand) changes.push("min on-hand");
    if (existing.minOrderQty !== incoming.minOrderQty) changes.push("min order");
    if (existing.unitCostCents !== incoming.unitCostCents) changes.push("cost");
    if (existing.note !== incoming.note) changes.push("note");
    if (changes.length === 0) {
      return { action: "unchanged", reason: "Already matches", incoming, existingId: existing.id, changes };
    }
    return { action: "update", reason: "Fields differ", incoming, existingId: existing.id, changes };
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
  const preview = previewImport(doc, rows);
  for (const [index, diff] of preview.entries()) {
    const key = `${idempotencyKey}:${index}`;
    if (diff.action === "unchanged") {
      unchanged += 1;
      continue;
    }
    if (diff.action === "add") {
      const created = createItem(
        next,
        {
          ...diff.incoming,
          qtyOnHand: 0,
        },
        actor,
        `${key}:create`,
        now,
      );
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
        const counted = countStock(
          next,
          diff.existingId,
          diff.incoming.qtyOnHand,
          "Imported count",
          actor,
          `${key}:count`,
          now,
        );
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
