import type { CrossRef, LineChange, NgcCounters, StockDocument, StockItem, StockKind } from "@/lib/stock/schema";

/** NGC internal numbers and vendor cross-references. Safe to use in the browser. */

const PREFIX: Record<StockKind, string> = { part: "NGC-P-", supply: "NGC-S-" };

export const UNKNOWN_VENDOR = "Unknown vendor";

export function formatNgcNumber(kind: StockKind, sequence: number): string {
  return `${PREFIX[kind]}${String(sequence).padStart(5, "0")}`;
}

/** Reads an NGC number, forgiving case, spaces, and missing dashes. */
export function parseNgcNumber(value: unknown): { kind: StockKind; sequence: number; number: string } | null {
  if (typeof value !== "string") return null;
  const match = /^NGC[\s-]?([PS])[\s-]?(\d{5,12})$/i.exec(value.trim());
  if (!match) return null;
  const kind: StockKind = match[1]!.toUpperCase() === "S" ? "supply" : "part";
  const sequence = Number(match[2]);
  return sequence > 0 ? { kind, sequence, number: formatNgcNumber(kind, sequence) } : null;
}

const whole = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0);

/** Counters that are never behind any number already on an item, removed items included. */
export function ngcCounters(doc: Pick<StockDocument, "items"> & { ngcCounters?: Partial<NgcCounters> }): NgcCounters {
  const counters = { part: whole(doc.ngcCounters?.part), supply: whole(doc.ngcCounters?.supply) };
  for (const item of doc.items) {
    const parsed = parseNgcNumber(item.ngcNumber);
    if (parsed) counters[parsed.kind] = Math.max(counters[parsed.kind], parsed.sequence);
  }
  return counters;
}

export function mergeNgcCounters(a: NgcCounters, b: NgcCounters): NgcCounters {
  return { part: Math.max(a.part, b.part), supply: Math.max(a.supply, b.supply) };
}

export function nextNgcNumber(counters: NgcCounters, kind: StockKind): { ngcNumber: string; counters: NgcCounters } {
  const sequence = counters[kind] + 1;
  return { ngcNumber: formatNgcNumber(kind, sequence), counters: { ...counters, [kind]: sequence } };
}

export const NO_VENDOR = "No vendor listed";

export const roundQty = (value: number) => Math.round(value * 1000) / 1000;

/** Every line holding stock, including the default line. */
export function vendorLines(item: Pick<StockItem, "crossRefs">): CrossRef[] {
  return (item.crossRefs ?? []).filter((ref) => ref.deletedAt == null);
}

/** Real vendor numbers only. */
export function activeCrossRefs(item: Pick<StockItem, "crossRefs">): CrossRef[] {
  return vendorLines(item).filter((ref) => !ref.isDefault);
}

export function samePartNumber(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function countsPerVendor(doc: Pick<StockDocument, "settings">): boolean {
  return doc.settings?.perVendorCounts !== false;
}

export function lineName(ref: Pick<CrossRef, "vendor" | "isDefault">): string {
  return ref.vendor || (ref.isDefault ? NO_VENDOR : UNKNOWN_VENDOR);
}

/** Short name for a line, kept on movements and counts. */
export function lineLabel(ref: Pick<CrossRef, "vendor" | "partNumber" | "isDefault">): string {
  return ref.partNumber ? `${lineName(ref)} · ${ref.partNumber}` : lineName(ref);
}

export function defaultLine(item: Pick<StockItem, "id" | "crossRefs">, qty: number, at: number, vendor = ""): CrossRef {
  const n = (item.crossRefs ?? []).length + 1;
  return { id: `${item.id}-line-${n}`, vendor, partNumber: "", note: "", qty, isDefault: true, createdAt: at, updatedAt: at, deletedAt: null };
}

/** Replaces the lines and keeps the total and the legacy partNumber in step. */
export function withCrossRefs(item: StockItem, crossRefs: CrossRef[]): StockItem {
  const live = crossRefs.filter((ref) => ref.deletedAt == null);
  return {
    ...item,
    crossRefs,
    partNumber: live.find((ref) => !ref.isDefault && ref.partNumber)?.partNumber ?? "",
    qtyOnHand: roundQty(live.reduce((sum, ref) => sum + ref.qty, 0)),
  };
}

export function crossRefLabel(ref: Pick<CrossRef, "vendor" | "partNumber" | "note">): string {
  if (!ref.partNumber) return `${ref.vendor || UNKNOWN_VENDOR}${ref.note ? ` (${ref.note})` : ""}`;
  return `${ref.partNumber} (${ref.vendor || UNKNOWN_VENDOR}${ref.note ? `, ${ref.note}` : ""})`;
}

/** Sets line quantities and reports what changed. */
export function setLineQtys(item: StockItem, next: Map<string, number>): { item: StockItem; changes: LineChange[] } {
  const changes: LineChange[] = [];
  const refs = item.crossRefs.map((ref) => {
    const after = next.get(ref.id);
    if (after === undefined || ref.deletedAt != null) return ref;
    const qty = roundQty(after);
    changes.push({ lineId: ref.id, label: lineLabel(ref), before: ref.qty, after: qty });
    return { ...ref, qty };
  });
  return { item: withCrossRefs(item, refs), changes };
}

/**
 * Spreads a change in the item total over its lines when no line was chosen.
 * Additions go to the first line. Removals come off the lines in order.
 */
export function spreadTotal(item: StockItem, total: number): Map<string, number> {
  const lines = vendorLines(item);
  const next = new Map<string, number>();
  let delta = roundQty(total - item.qtyOnHand);
  if (delta >= 0) {
    next.set(lines[0]!.id, roundQty(lines[0]!.qty + delta));
    return next;
  }
  for (const line of lines) {
    if (delta >= 0) break;
    const take = Math.min(line.qty, -delta);
    if (take <= 0) continue;
    next.set(line.id, roundQty(line.qty - take));
    delta = roundQty(delta + take);
  }
  return next;
}

/** Gives an item vendor lines whose quantities add up to its total. */
export function ensureLines(item: StockItem): StockItem {
  const refs = (item.crossRefs ?? []).map((ref) => ({ ...ref, qty: typeof ref.qty === "number" && Number.isFinite(ref.qty) ? ref.qty : 0 }));
  const total = roundQty(item.qtyOnHand ?? 0);
  const base = { ...item, crossRefs: refs };
  const live = vendorLines(base);
  if (live.length === 0) return withCrossRefs(base, [...refs, defaultLine(base, total, item.createdAt ?? 0)]);
  const summed = withCrossRefs(base, refs);
  // The total wins when they disagree, as after an older version edited it.
  return summed.qtyOnHand === total ? summed : setLineQtys(summed, spreadTotal(summed, total)).item;
}

/**
 * Gives every item without one an NGC number, oldest first, and turns a bare
 * partNumber into the first cross-reference. Deterministic, so repeated reads
 * of an unmigrated document show the same numbers and ids.
 */
export function assignNgcNumbers(doc: StockDocument): StockDocument {
  let counters = ngcCounters(doc);
  const assigned = new Map<string, string>();
  const order = doc.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !item.ngcNumber)
    .sort((a, b) => (a.item.createdAt ?? 0) - (b.item.createdAt ?? 0) || a.index - b.index);
  for (const { item } of order) {
    const next = nextNgcNumber(counters, item.kind === "supply" ? "supply" : "part");
    counters = next.counters;
    assigned.set(item.id, next.ngcNumber);
  }
  const items = doc.items.map((item) => {
    const ngcNumber = item.ngcNumber || assigned.get(item.id)!;
    const at = item.createdAt ?? 0;
    const legacy = (item.partNumber ?? "").trim();
    let refs = Array.isArray(item.crossRefs) ? item.crossRefs : [];
    // Also covers a number an older version of the app wrote after a rollback.
    if (legacy && !refs.some((ref) => ref.deletedAt == null && !ref.isDefault && samePartNumber(ref.partNumber, legacy))) {
      refs = [{ id: `${item.id}-ref-${refs.length + 1}`, vendor: "", partNumber: legacy, note: "", qty: 0, createdAt: at, updatedAt: at, deletedAt: null }, ...refs];
    }
    return ensureLines({ ...item, ngcNumber, crossRefs: refs });
  });
  const numbers = new Map(items.map((item) => [item.id, item.ngcNumber]));
  const stamp = <T extends { itemId: string; ngcNumber?: string }>(line: T): T => ({ ...line, ngcNumber: line.ngcNumber || numbers.get(line.itemId) || "" });
  return {
    ...doc,
    ngcCounters: counters,
    items,
    countSessions: (doc.countSessions ?? []).map((session) => ({ ...session, lines: session.lines.map(stamp) })),
    snapshots: (doc.snapshots ?? []).map((snap) => ({ ...snap, lines: snap.lines.map(stamp) })),
  };
}

export type ShownRef = Pick<CrossRef, "id" | "vendor" | "partNumber" | "note"> & { qty?: number; isDefault?: boolean };
export type NumberedItem = { ngcNumber?: string; partNumber?: string; crossRefs?: ShownRef[] };

/** The vendor number worth showing on a row: the one a search hit, else the first. */
export function rowVendorNumber(item: NumberedItem, query = ""): { partNumber: string; more: number } {
  const refs = (item.crossRefs ?? (item.partNumber ? [{ partNumber: item.partNumber, vendor: "" }] : [])).filter((ref) => ref.partNumber);
  if (refs.length === 0) return { partNumber: "", more: 0 };
  const needle = query.trim().toLowerCase();
  const hit = needle
    ? (refs.find((ref) => ref.partNumber.toLowerCase().includes(needle)) ?? refs.find((ref) => ref.vendor.toLowerCase().includes(needle)))
    : undefined;
  return { partNumber: (hit ?? refs[0]!).partNumber, more: refs.length - 1 };
}

/** The line a scanned code names, when exactly one vendor number matches. */
export function scannedLine(lines: readonly ShownRef[], code: string): string | null {
  if (!code.trim() || parseNgcNumber(code)) return null;
  const hits = lines.filter((line) => line.partNumber && samePartNumber(line.partNumber, code));
  return hits.length === 1 ? hits[0]!.id : null;
}

/** The line to start with: the one asked for, or the only one. */
export function preselectLine(lines: readonly ShownRef[], wanted?: string | null): string | null {
  if (wanted && lines.some((line) => line.id === wanted)) return wanted;
  return lines.length === 1 ? lines[0]!.id : null;
}

export type NewVendor = { vendor: string; partNumber: string; note: string };

/** The existing line with the same vendor and part number, ignoring case. */
export function findSameLine<T extends ShownRef>(lines: readonly T[], vendor: string, partNumber: string): T | undefined {
  if (!vendor.trim()) return undefined;
  return lines.find((line) => samePartNumber(line.vendor, vendor) && samePartNumber(line.partNumber, partNumber));
}

/** Known vendor names matching what was typed, best first. */
export function suggestVendors(known: readonly string[], typed: string, limit = 4): string[] {
  const needle = typed.trim().toLowerCase();
  const rest = known.filter((name) => name.toLowerCase() !== needle);
  if (!needle) return rest.slice(0, limit);
  const starts = rest.filter((name) => name.toLowerCase().startsWith(needle));
  const inside = rest.filter((name) => !name.toLowerCase().startsWith(needle) && name.toLowerCase().includes(needle));
  return [...starts, ...inside].slice(0, limit);
}
