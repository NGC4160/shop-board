import type { CrossRef, NgcCounters, StockDocument, StockItem, StockKind } from "@/lib/stock/schema";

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

export function activeCrossRefs(item: Pick<StockItem, "crossRefs">): CrossRef[] {
  return (item.crossRefs ?? []).filter((ref) => ref.deletedAt == null);
}

export function samePartNumber(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Replaces the cross-references and keeps the legacy partNumber in step. */
export function withCrossRefs(item: StockItem, crossRefs: CrossRef[]): StockItem {
  return { ...item, crossRefs, partNumber: crossRefs.find((ref) => ref.deletedAt == null)?.partNumber ?? "" };
}

export function crossRefLabel(ref: Pick<CrossRef, "vendor" | "partNumber" | "note">): string {
  return `${ref.partNumber} (${ref.vendor || UNKNOWN_VENDOR}${ref.note ? `, ${ref.note}` : ""})`;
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
    if (legacy && !refs.some((ref) => ref.deletedAt == null && samePartNumber(ref.partNumber, legacy))) {
      refs = [{ id: `${item.id}-ref-${refs.length + 1}`, vendor: "", partNumber: legacy, note: "", createdAt: at, updatedAt: at, deletedAt: null }, ...refs];
    }
    return withCrossRefs({ ...item, ngcNumber }, refs);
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

export type ShownRef = Pick<CrossRef, "id" | "vendor" | "partNumber" | "note">;
export type NumberedItem = { ngcNumber?: string; partNumber?: string; crossRefs?: ShownRef[] };

/** The vendor number worth showing on a row: the one a search hit, else the first. */
export function rowVendorNumber(item: NumberedItem, query = ""): { partNumber: string; more: number } {
  const refs = item.crossRefs ?? (item.partNumber ? [{ partNumber: item.partNumber, vendor: "" }] : []);
  if (refs.length === 0) return { partNumber: "", more: 0 };
  const needle = query.trim().toLowerCase();
  const hit = needle
    ? (refs.find((ref) => ref.partNumber.toLowerCase().includes(needle)) ?? refs.find((ref) => ref.vendor.toLowerCase().includes(needle)))
    : undefined;
  return { partNumber: (hit ?? refs[0]!).partNumber, more: refs.length - 1 };
}
