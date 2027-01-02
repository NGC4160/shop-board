import { can, type Viewer } from "@/lib/people/permissions";

/**
 * Shop stock catalog — Phase 1 document schema.
 *
 * This is the one parts list for Neighborhood Golf Carts. It is stored in its
 * own Blob object (`ngc-stock-catalog.json` on Production,
 * `ngc-stock-catalog.preview.json` in a separate preview store). It never writes
 * `ngc-parts-board.json`.
 *
 * QuickBooks stays the dollar record. Phase 1 never writes to QBO. The model
 * is ready for a later sync:
 * - stable item ids
 * - unit cost in integer cents
 * - an append-only movements ledger with qty before/after
 * - optional qboItemId on each item
 * - qboSync cursor fields on the document
 */

export const STOCK_SCHEMA_VERSION = 4;

export const STOCK_KINDS = ["part", "supply"] as const;
export type StockKind = (typeof STOCK_KINDS)[number];

export const MOVEMENT_TYPES = [
  "receive",
  "use",
  "count",
  "return",
  "import",
  "create",
  "edit",
  "crossref",
  "countedit",
  "category",
  "delete",
  "undo",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** A vendor's number for an item. Removed entries keep a deletedAt. */
export type CrossRef = {
  id: string;
  /** Empty when the vendor is unknown. */
  vendor: string;
  partNumber: string;
  note: string;
  /** On hand for this vendor line. */
  qty: number;
  /** The "No vendor listed" line that holds stock when an item has no vendor number. */
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
};

/** How one movement changed one vendor line. */
export type LineChange = { lineId: string; label: string; before: number; after: number };

/** The last NGC number handed out for each kind. Only ever goes up. */
export type NgcCounters = Record<StockKind, number>;

export type StockItem = {
  /** Stable id. Never reused. Later QBO sync keys off this. */
  id: string;
  /** NGC internal number, such as NGC-P-00001. Assigned once and never changed. */
  ngcNumber: string;
  kind: StockKind;
  name: string;
  /** Mirrors the first active cross-reference for older readers. */
  partNumber: string;
  crossRefs: CrossRef[];
  barcode: string;
  location: string;
  category: string;
  vendor: string;
  /** Always the sum of the active vendor lines. */
  qtyOnHand: number;
  minOnHand: number | null;
  minOrderQty: number | null;
  /** Days a delivery takes. Missing uses the shop default. */
  leadTimeDays?: number | null;
  /** Fixed stock level to order back up to. Missing works it out from use. */
  orderUpTo?: number | null;
  /** Integer cents. Null when cost is unknown. Never a float dollar amount. */
  unitCostCents: number | null;
  photoUrl: string;
  note: string;
  /** Reserved for a later QuickBooks item link. Always null in Phase 1. */
  qboItemId: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
};

export type StockMovement = {
  id: string;
  itemId: string;
  type: MovementType;
  qtyDelta: number;
  qtyBefore: number;
  qtyAfter: number;
  /** Vendor lines touched. qtyBefore and qtyAfter stay item totals. Missing on older entries. */
  lineChanges?: LineChange[];
  /** Part of a change to many items. All history shows the one summary entry. */
  grouped?: boolean;
  unitCostCents: number | null;
  jobNumber: string | null;
  reason: string;
  actorId: string;
  actorName: string;
  /** UTC epoch ms. Display in America/Chicago. */
  createdAt: number;
  idempotencyKey: string;
};

export type IdempotencyRecord = {
  key: string;
  at: number;
  status: number;
  body: unknown;
};

export type QboSyncState = {
  lastComparedAt: number | null;
  lastExportedMovementId: string | null;
  lastReportTotalCents: number | null;
};

export type StockSettings = {
  /** Hide the expected on-hand number during a monthly count. Default true. */
  blindCount: boolean;
  /** Flag a recount when the counted number differs by this many units. */
  recountAbsDiff: number;
  /** Also flag when the difference is at least this share of expected (0-1). */
  recountPctDiff: number;
  /** Count each vendor line separately. Off shows one combined count and keeps the line data. */
  perVendorCounts?: boolean;
  /** Shop defaults for ordering. */
  leadTimeDays?: number;
  coverDays?: number;
};

export type CountSessionStatus = "open" | "paused" | "finished";

export type CountLine = {
  itemId: string;
  kind: StockKind;
  name: string;
  location: string;
  ngcNumber?: string;
  partNumber: string;
  barcode: string;
  expectedQty: number;
  countedQty: number | null;
  countedById: string | null;
  countedByName: string | null;
  countedAt: number | null;
  recountNeeded: boolean;
  skipped: boolean;
  /** Set when each vendor line is counted on its own. */
  lineId?: string;
  lineLabel?: string;
  lineOrder?: number;
};

export type LocationClaim = {
  location: string;
  actorId: string;
  actorName: string;
  claimedAt: number;
};

export type CountSession = {
  id: string;
  title: string;
  monthKey: string;
  status: CountSessionStatus;
  includeSupplies: boolean;
  blindCount: boolean;
  startedAt: number;
  startedById: string;
  startedByName: string;
  finishedAt: number | null;
  finishedById: string | null;
  finishedByName: string | null;
  lines: CountLine[];
  claims: LocationClaim[];
};

export type SnapshotLine = {
  itemId: string;
  kind: StockKind;
  name: string;
  ngcNumber?: string;
  partNumber: string;
  location: string;
  expectedQty: number;
  countedQty: number;
  difference: number;
  unitCostCents: number | null;
  valueCents: number;
  countedByName: string | null;
  countedAt: number | null;
  /** Counted qty plus movements recorded after this item was counted. */
  finalQty?: number;
  netAfterCount?: number;
  /** Movements recorded while this count was open, in Review wording. */
  changeNote?: string | null;
  /** Per vendor line. The fields above are the item totals. */
  vendorLines?: SnapshotVendorLine[];
};

export type SnapshotVendorLine = {
  lineId: string;
  label: string;
  expectedQty: number;
  countedQty: number;
  finalQty: number;
  difference: number;
  netAfterCount: number;
  countedByName: string | null;
  countedAt: number | null;
  changeNote: string | null;
};

export type MonthSnapshot = {
  id: string;
  sessionId: string;
  title: string;
  monthKey: string;
  takenAt: number;
  takenById: string;
  takenByName: string;
  includeSupplies: boolean;
  lines: SnapshotLine[];
  partsValueCents: number;
  suppliesValueCents: number;
  /** Parts only. Phase 2 compares this to QuickBooks Inventory Asset. */
  inventoryAssetCompareCents: number;
  totalValueCents: number;
  qbo: {
    accountName: "Inventory Asset";
    comparedAt: null;
    qboBalanceCents: null;
  };
};

/** A category in the parts or shop supplies list. Removed entries keep a deletedAt. */
export type StockCategory = { id: string; kind: StockKind; name: string; createdAt: number; updatedAt: number; deletedAt: number | null };

export type StockDocument = {
  version: number;
  revision: number;
  updatedAt: number;
  ngcCounters: NgcCounters;
  items: StockItem[];
  movements: StockMovement[];
  idempotency: IdempotencyRecord[];
  qboSync: QboSyncState;
  settings: StockSettings;
  countSessions: CountSession[];
  snapshots: MonthSnapshot[];
  /** Missing until the first category change. Categories on items count either way. */
  categories?: StockCategory[];
};

export type StockActor = {
  id: string;
  name: string;
  role: string;
};

export const NAME_MAX = 200;
export const PART_NUMBER_MAX = 80;
export const BARCODE_MAX = 80;
export const LOCATION_MAX = 80;
export const CATEGORY_MAX = 80;
export const VENDOR_MAX = 80;
export const NOTE_MAX = 400;
export const PHOTO_MAX = 500;
export const REASON_MAX = 200;
export const CROSS_REF_NOTE_MAX = 120;
export const JOB_MAX = 32;
export const IDEMPOTENCY_MAX = 200;
export const MOVEMENT_KEEP = 20_000;

export function emptyQboSync(): QboSyncState {
  return {
    lastComparedAt: null,
    lastExportedMovementId: null,
    lastReportTotalCents: null,
  };
}

export function emptyStockSettings(): StockSettings {
  return { blindCount: true, recountAbsDiff: 3, recountPctDiff: 0.25, perVendorCounts: true };
}

export function emptyStockDocument(now = Date.now()): StockDocument {
  return {
    version: STOCK_SCHEMA_VERSION,
    revision: 0,
    updatedAt: now,
    ngcCounters: { part: 0, supply: 0 },
    items: [],
    movements: [],
    idempotency: [],
    qboSync: emptyQboSync(),
    settings: emptyStockSettings(),
    countSessions: [],
    snapshots: [],
  };
}

export function createStockId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `stk-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Trim ends. Keep apostrophes, accents, emoji, and inner spaces. */
export function clipText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/^\s+|\s+$/g, "").slice(0, max);
}

export function isStockKind(value: unknown): value is StockKind {
  return value === "part" || value === "supply";
}

export function isMovementType(value: unknown): value is MovementType {
  return typeof value === "string" && (MOVEMENT_TYPES as readonly string[]).includes(value);
}

export function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/** On-hand and movement qty. Allows shop-supply fractions (0.5). */
export function parseQty(value: unknown): number | null {
  const parsed = finiteNumber(value);
  if (parsed === undefined || parsed < 0) return null;
  return Math.round(parsed * 1000) / 1000;
}

export function parseOptionalQty(value: unknown): number | null | undefined {
  if (value == null || value === "") return null;
  const parsed = parseQty(value);
  return parsed;
}

export function normalizeStockId(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 128);
}

export function stockIdError(value: unknown): string | null {
  const id = normalizeStockId(value);
  if (!id) return "That item link is incomplete";
  if (/\s/.test(id)) return "That item link is not valid";
  return null;
}

export function canSeeCosts(viewer: Viewer): boolean {
  return can(viewer, "seeCosts");
}

export function canImportStock(viewer: Viewer): boolean {
  return can(viewer, "importStock");
}

export function canEditCatalog(viewer: Viewer): boolean {
  return can(viewer, "editItems");
}

/** Anyone signed in may receive, use, count, search, and scan. */
export function canMoveStock(role: string | undefined): boolean {
  return Boolean(role);
}
