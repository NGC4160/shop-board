import { assignNgcNumbers, ensureLines } from "@/lib/stock/numbers";
import {
  STOCK_SCHEMA_VERSION,
  emptyQboSync,
  emptyStockDocument,
  emptyStockSettings,
  type StockDocument,
} from "@/lib/stock/schema";

export type Migration = {
  version: number;
  name: string;
  up: (doc: StockDocument) => StockDocument;
  down: (doc: StockDocument) => StockDocument;
};

/**
 * Forward and rollback steps. Version 1 is the Phase 1 layout.
 * Add version 2 here when the shape changes; never rewrite history in place
 * without a matching down().
 */
export const STOCK_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "phase1-catalog",
    up: (doc) => ({
      ...emptyStockDocument(doc.updatedAt),
      ...doc,
      version: 1,
      items: Array.isArray(doc.items) ? doc.items : [],
      movements: Array.isArray(doc.movements) ? doc.movements : [],
      idempotency: Array.isArray(doc.idempotency) ? doc.idempotency : [],
      qboSync: doc.qboSync ?? emptyQboSync(),
    }),
    down: (doc) => ({
      ...doc,
      version: 0,
    }),
  },
  {
    version: 2,
    name: "monthly-count-snapshots",
    up: (doc) => ({
      ...doc,
      version: 2,
      settings: doc.settings ?? emptyStockSettings(),
      countSessions: Array.isArray(doc.countSessions) ? doc.countSessions : [],
      snapshots: Array.isArray(doc.snapshots) ? doc.snapshots : [],
    }),
    down: (doc) => {
      const { settings: _s, countSessions: _c, snapshots: _n, ...rest } = doc;
      void _s;
      void _c;
      void _n;
      return { ...(rest as StockDocument), version: 1, settings: emptyStockSettings(), countSessions: [], snapshots: [] };
    },
  },
  {
    version: 3,
    name: "ngc-numbers-and-cross-refs",
    up: (doc) => ({ ...assignNgcNumbers(doc), version: 3 }),
    // partNumber already mirrors the first cross-reference. The NGC fields stay
    // in the document, ignored by version 2, so numbers survive a rollback.
    down: (doc) => ({ ...doc, version: 2 }),
  },
  {
    version: 4,
    name: "per-vendor-counts",
    // Each item's on-hand moves to its first vendor line. History and past counts are untouched.
    up: (doc) => ({
      ...doc,
      version: 4,
      items: doc.items.map(ensureLines),
      settings: { ...doc.settings, perVendorCounts: doc.settings?.perVendorCounts ?? true },
    }),
    // qtyOnHand already holds the total. Dropping the default lines leaves plain cross-references.
    down: (doc) => ({
      ...doc,
      version: 3,
      items: doc.items.map((item) => ({ ...item, crossRefs: (item.crossRefs ?? []).filter((ref) => !ref.isDefault) })),
    }),
  },
];

export function migrateStockDocument(
  input: unknown,
  target = STOCK_SCHEMA_VERSION,
): { ok: true; doc: StockDocument; applied: string[] } | { ok: false; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Stock document is not an object" };
  }
  let doc = { ...emptyStockDocument(), ...(input as Partial<StockDocument>) } as StockDocument;
  const current = typeof doc.version === "number" && Number.isFinite(doc.version) ? doc.version : 0;
  const applied: string[] = [];
  if (current > target) {
    return { ok: false, error: `Stock document version ${current} is newer than this app (${target})` };
  }
  for (const migration of STOCK_MIGRATIONS) {
    if (migration.version <= current) continue;
    if (migration.version > target) break;
    doc = migration.up(doc);
    applied.push(migration.name);
  }
  doc.version = target;
  // Repairs a version 3 document that arrived without numbers, such as a hand-built import.
  if (target >= 3 && Array.isArray(doc.items) && doc.items.some((item) => !item.ngcNumber || !Array.isArray(item.crossRefs))) {
    doc = assignNgcNumbers(doc);
  }
  if (target >= 4 && Array.isArray(doc.items) && doc.items.some((item) => !item.crossRefs.some((ref) => ref.deletedAt == null && typeof ref.qty === "number"))) {
    doc = { ...doc, items: doc.items.map(ensureLines) };
  }
  return { ok: true, doc, applied };
}

export function rollbackStockDocument(
  input: StockDocument,
  targetVersion: number,
): { ok: true; doc: StockDocument; rolledBack: string[] } | { ok: false; error: string } {
  let doc = { ...input };
  const rolledBack: string[] = [];
  const pending = [...STOCK_MIGRATIONS].reverse();
  for (const migration of pending) {
    if (migration.version <= targetVersion) break;
    if (doc.version < migration.version) continue;
    doc = migration.down(doc);
    rolledBack.push(migration.name);
  }
  return { ok: true, doc, rolledBack };
}
