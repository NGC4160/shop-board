import {
  BARCODE_MAX,
  CATEGORY_MAX,
  CROSS_REF_NOTE_MAX,
  JOB_MAX,
  LOCATION_MAX,
  MOVEMENT_KEEP,
  NAME_MAX,
  NOTE_MAX,
  PART_NUMBER_MAX,
  PHOTO_MAX,
  REASON_MAX,
  VENDOR_MAX,
  clipText,
  createStockId,
  isStockKind,
  parseOptionalQty,
  parseQty,
  stockIdError,
  type CrossRef,
  type MovementType,
  type StockActor,
  type StockDocument,
  type StockItem,
  type StockKind,
  type StockMovement,
} from "@/lib/stock/schema";
import { parseCostCents } from "@/lib/stock/money";
import { parseWholeQty, STARTING_COUNT_REASON } from "@/lib/stock/new-item";
import { activeCrossRefs, crossRefLabel, nextNgcNumber, ngcCounters, parseNgcNumber, samePartNumber, withCrossRefs } from "@/lib/stock/numbers";
import { isLowStock, suggestedOrderQty } from "@/lib/stock/present";

export type CatalogResult<T> = { ok: true; doc: StockDocument; value: T } | { ok: false; error: string; status?: number };

function bump(doc: StockDocument, now: number): StockDocument {
  return { ...doc, revision: doc.revision + 1, updatedAt: now };
}

function liveItem(doc: StockDocument, id: string): StockItem | null {
  const item = doc.items.find((row) => row.id === id);
  if (!item || item.deletedAt != null) return null;
  return item;
}

function replaceItem(doc: StockDocument, next: StockItem): StockDocument {
  return {
    ...doc,
    items: doc.items.map((row) => (row.id === next.id ? next : row)),
  };
}

function appendMovement(doc: StockDocument, movement: StockMovement): StockDocument {
  const movements = [...doc.movements, movement];
  return {
    ...doc,
    movements: movements.length > MOVEMENT_KEEP ? movements.slice(movements.length - MOVEMENT_KEEP) : movements,
  };
}

function movement(input: {
  item: StockItem;
  type: MovementType;
  qtyBefore: number;
  qtyAfter: number;
  actor: StockActor;
  reason: string;
  jobNumber?: string | null;
  idempotencyKey: string;
  now: number;
}): StockMovement {
  return {
    id: createStockId(),
    itemId: input.item.id,
    type: input.type,
    qtyDelta: Math.round((input.qtyAfter - input.qtyBefore) * 1000) / 1000,
    qtyBefore: input.qtyBefore,
    qtyAfter: input.qtyAfter,
    unitCostCents: input.item.unitCostCents,
    jobNumber: input.jobNumber ?? null,
    reason: input.reason,
    actorId: input.actor.id,
    actorName: input.actor.name,
    createdAt: input.now,
    idempotencyKey: input.idempotencyKey,
  };
}

export type CrossRefDraft = { vendor?: unknown; partNumber?: unknown; note?: unknown };

export type ItemDraft = {
  /** Only accepted when it equals the item's current number. */
  ngcNumber?: unknown;
  crossRefs?: unknown;
  kind?: unknown;
  name?: unknown;
  partNumber?: unknown;
  barcode?: unknown;
  location?: unknown;
  category?: unknown;
  vendor?: unknown;
  qtyOnHand?: unknown;
  minOnHand?: unknown;
  minOrderQty?: unknown;
  unitCostCents?: unknown;
  unitCost?: unknown;
  photoUrl?: unknown;
  note?: unknown;
};

function applyDraft(base: StockItem, draft: ItemDraft, now: number): { ok: true; item: StockItem } | { ok: false; error: string } {
  const kind = draft.kind !== undefined ? draft.kind : base.kind;
  if (!isStockKind(kind)) return { ok: false, error: "Kind must be part or supply" };
  const name = draft.name !== undefined ? clipText(draft.name, NAME_MAX) : base.name;
  if (!name) return { ok: false, error: "Name is required" };
  const qtyOnHand = draft.qtyOnHand !== undefined ? parseQty(draft.qtyOnHand) : base.qtyOnHand;
  if (qtyOnHand == null) return { ok: false, error: "Quantity must be zero or more" };
  const minOnHand = draft.minOnHand !== undefined ? parseOptionalQty(draft.minOnHand) : base.minOnHand;
  if (minOnHand === undefined) return { ok: false, error: "Min on-hand must be zero or more" };
  const minOrderQty = draft.minOrderQty !== undefined ? parseOptionalQty(draft.minOrderQty) : base.minOrderQty;
  if (minOrderQty === undefined) return { ok: false, error: "Min order must be zero or more" };
  let unitCostCents = base.unitCostCents;
  if (draft.unitCostCents !== undefined) {
    const parsed = parseCostCents(draft.unitCostCents);
    if (parsed === undefined) return { ok: false, error: "Cost must be a whole number of cents" };
    unitCostCents = parsed;
  } else if (draft.unitCost !== undefined) {
    const parsed = parseCostCents(draft.unitCost);
    if (parsed === undefined) return { ok: false, error: "Cost must be a dollar amount" };
    unitCostCents = parsed;
  }
  return {
    ok: true,
    item: {
      ...base,
      kind,
      name,
      partNumber: draft.partNumber !== undefined ? clipText(draft.partNumber, PART_NUMBER_MAX) : base.partNumber,
      barcode: draft.barcode !== undefined ? clipText(draft.barcode, BARCODE_MAX) : base.barcode,
      location: draft.location !== undefined ? clipText(draft.location, LOCATION_MAX) : base.location,
      category: draft.category !== undefined ? clipText(draft.category, CATEGORY_MAX) : base.category,
      vendor: draft.vendor !== undefined ? clipText(draft.vendor, VENDOR_MAX) : base.vendor,
      qtyOnHand,
      minOnHand,
      minOrderQty,
      unitCostCents,
      photoUrl: draft.photoUrl !== undefined ? clipText(draft.photoUrl, PHOTO_MAX) : base.photoUrl,
      note: draft.note !== undefined ? clipText(draft.note, NOTE_MAX) : base.note,
      updatedAt: now,
    },
  };
}

export function createItem(
  doc: StockDocument,
  draft: ItemDraft,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<StockItem> {
  if (draft.ngcNumber !== undefined && draft.ngcNumber !== "") {
    return { ok: false, error: "NGC numbers are assigned automatically", status: 400 };
  }
  const blank: StockItem = {
    id: createStockId(),
    ngcNumber: "",
    kind: "part",
    name: "",
    partNumber: "",
    crossRefs: [],
    barcode: "",
    location: "",
    category: "",
    vendor: "",
    qtyOnHand: 0,
    minOnHand: null,
    minOrderQty: null,
    unitCostCents: null,
    photoUrl: "",
    note: "",
    qboItemId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  const applied = applyDraft(blank, { ...draft, qtyOnHand: draft.qtyOnHand ?? 0 }, now);
  if (!applied.ok) return applied;
  const { ngcNumber, counters } = nextNgcNumber(ngcCounters(doc), applied.item.kind);
  const seeds: unknown[] = [
    ...(applied.item.partNumber ? [{ vendor: applied.item.vendor, partNumber: applied.item.partNumber }] : []),
    ...(Array.isArray(draft.crossRefs) ? draft.crossRefs : []),
  ];
  const refs: CrossRef[] = [];
  for (const seed of seeds) {
    const fields = readCrossRef(seed && typeof seed === "object" ? (seed as CrossRefDraft) : {}, null, refs);
    if (!fields.ok) return fields;
    refs.push({ id: createStockId(), ...fields.value, createdAt: now, updatedAt: now, deletedAt: null });
  }
  const item = withCrossRefs({ ...applied.item, ngcNumber }, refs);
  const nextDoc = bump(
    appendMovement(
      { ...doc, ngcCounters: counters, items: [...doc.items, item] },
      movement({
        item,
        type: "create",
        qtyBefore: 0,
        qtyAfter: item.qtyOnHand,
        actor,
        reason: "Created item",
        idempotencyKey,
        now,
      }),
    ),
    now,
  );
  return { ok: true, doc: nextDoc, value: item };
}

/**
 * Creates an item from the Add form. A starting count is its own movement in
 * the same document, so both land in one write.
 */
export function createItemWithCount(
  doc: StockDocument,
  draft: ItemDraft & { startingCount?: unknown; reorderAt?: unknown },
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<StockItem> {
  const { startingCount, reorderAt, ...rest } = draft;
  const start = parseWholeQty(startingCount, "Starting count");
  if (!start.ok) return { ok: false, error: start.error, status: 400 };
  const reorder = parseWholeQty(reorderAt, "Reorder at");
  if (!reorder.ok) return { ok: false, error: reorder.error, status: 400 };
  const created = createItem(
    doc,
    { ...rest, ...(reorderAt !== undefined ? { minOnHand: reorder.value } : {}), ...(start.value != null ? { qtyOnHand: 0 } : {}) },
    actor,
    idempotencyKey,
    now,
  );
  if (!created.ok || start.value == null) return created;
  const counted = countStock(created.doc, created.value.id, start.value, STARTING_COUNT_REASON, actor, idempotencyKey, now);
  if (!counted.ok) return counted;
  return { ok: true, doc: { ...counted.doc, revision: created.doc.revision }, value: counted.value.item };
}

export function editItem(
  doc: StockDocument,
  id: string,
  draft: ItemDraft,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<StockItem> {
  const idError = stockIdError(id);
  if (idError) return { ok: false, error: idError, status: 400 };
  const current = liveItem(doc, id);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  if (draft.ngcNumber !== undefined && draft.ngcNumber !== current.ngcNumber) {
    return { ok: false, error: "An NGC number cannot be changed", status: 400 };
  }
  const { qtyOnHand: _ignored, partNumber, ...safe } = draft;
  void _ignored;
  const applied = applyDraft(current, safe, now);
  if (!applied.ok) return applied;
  // The legacy field can add a vendor number. It never replaces or removes one.
  const legacy = clipText(partNumber, PART_NUMBER_MAX);
  let base = doc;
  let item = applied.item;
  if (legacy && !activeCrossRefs(current).some((ref) => samePartNumber(ref.partNumber, legacy))) {
    const added = addCrossRef(replaceItem(doc, item), id, { vendor: item.vendor, partNumber: legacy }, actor, idempotencyKey, now);
    if (!added.ok) return added;
    base = { ...added.doc, revision: doc.revision };
    item = added.value.item;
  }
  const nextDoc = bump(
    appendMovement(
      replaceItem(base, item),
      movement({
        item,
        type: "edit",
        qtyBefore: current.qtyOnHand,
        qtyAfter: current.qtyOnHand,
        actor,
        reason: "Edited item details",
        idempotencyKey,
        now,
      }),
    ),
    now,
  );
  return { ok: true, doc: nextDoc, value: item };
}

type CrossRefFields = Pick<CrossRef, "vendor" | "partNumber" | "note">;
type CrossRefResult = CatalogResult<{ item: StockItem; crossRef: CrossRef; movement: StockMovement }>;

function readCrossRef(
  draft: CrossRefDraft,
  current: CrossRef | null,
  others: CrossRef[],
): { ok: true; value: CrossRefFields } | { ok: false; error: string; status: number } {
  const pick = (field: keyof CrossRefFields, max: number) => (draft[field] !== undefined ? clipText(draft[field], max) : (current?.[field] ?? ""));
  const value = { vendor: pick("vendor", VENDOR_MAX), partNumber: pick("partNumber", PART_NUMBER_MAX), note: pick("note", CROSS_REF_NOTE_MAX) };
  if (!value.partNumber) return { ok: false, error: "Enter the vendor part number", status: 400 };
  if (parseNgcNumber(value.partNumber)) return { ok: false, error: "That is an NGC number. Enter the vendor's part number.", status: 400 };
  const clash = others.some(
    (ref) => ref.deletedAt == null && ref.id !== current?.id && samePartNumber(ref.partNumber, value.partNumber) && samePartNumber(ref.vendor, value.vendor),
  );
  if (clash) return { ok: false, error: "This item already has that vendor part number", status: 409 };
  return { ok: true, value };
}

function saveCrossRef(
  doc: StockDocument,
  item: StockItem,
  crossRef: CrossRef,
  reason: string,
  actor: StockActor,
  idempotencyKey: string,
  now: number,
): CrossRefResult {
  const refs = item.crossRefs ?? [];
  const next = refs.some((ref) => ref.id === crossRef.id) ? refs.map((ref) => (ref.id === crossRef.id ? crossRef : ref)) : [...refs, crossRef];
  const updated = { ...withCrossRefs(item, next), updatedAt: now };
  const row = movement({ item: updated, type: "crossref", qtyBefore: item.qtyOnHand, qtyAfter: item.qtyOnHand, actor, reason, idempotencyKey, now });
  return { ok: true, doc: bump(appendMovement(replaceItem(doc, updated), row), now), value: { item: updated, crossRef, movement: row } };
}

export function addCrossRef(doc: StockDocument, id: string, draft: CrossRefDraft, actor: StockActor, idempotencyKey: string, now = Date.now()): CrossRefResult {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  const fields = readCrossRef(draft, null, item.crossRefs ?? []);
  if (!fields.ok) return fields;
  const ref: CrossRef = { id: createStockId(), ...fields.value, createdAt: now, updatedAt: now, deletedAt: null };
  return saveCrossRef(doc, item, ref, `Added vendor number ${crossRefLabel(ref)}`, actor, idempotencyKey, now);
}

export function editCrossRef(
  doc: StockDocument,
  id: string,
  refId: string,
  draft: CrossRefDraft,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CrossRefResult {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  const current = activeCrossRefs(item).find((ref) => ref.id === refId);
  if (!current) return { ok: false, error: "That vendor number was removed", status: 404 };
  const fields = readCrossRef(draft, current, item.crossRefs);
  if (!fields.ok) return fields;
  const { vendor, partNumber, note } = fields.value;
  if (vendor === current.vendor && partNumber === current.partNumber && note === current.note) {
    return { ok: false, error: "Nothing changed", status: 400 };
  }
  const ref: CrossRef = { ...current, ...fields.value, updatedAt: now };
  return saveCrossRef(doc, item, ref, `Changed vendor number ${crossRefLabel(current)} to ${crossRefLabel(ref)}`, actor, idempotencyKey, now);
}

/** Soft delete. The entry stays in the document and in history. */
export function removeCrossRef(doc: StockDocument, id: string, refId: string, actor: StockActor, idempotencyKey: string, now = Date.now()): CrossRefResult {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  const current = activeCrossRefs(item).find((ref) => ref.id === refId);
  if (!current) return { ok: false, error: "That vendor number was already removed", status: 404 };
  return saveCrossRef(doc, item, { ...current, updatedAt: now, deletedAt: now }, `Removed vendor number ${crossRefLabel(current)}`, actor, idempotencyKey, now);
}

export function softDeleteItem(
  doc: StockDocument,
  id: string,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<StockItem> {
  const current = liveItem(doc, id);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  const removed = { ...current, deletedAt: now, updatedAt: now };
  const nextDoc = bump(
    appendMovement(
      replaceItem(doc, removed),
      movement({
        item: removed,
        type: "delete",
        qtyBefore: current.qtyOnHand,
        qtyAfter: current.qtyOnHand,
        actor,
        reason: "Removed from the list",
        idempotencyKey,
        now,
      }),
    ),
    now,
  );
  return { ok: true, doc: nextDoc, value: removed };
}

function applyQtyChange(
  doc: StockDocument,
  id: string,
  nextQty: number,
  type: MovementType,
  actor: StockActor,
  reason: string,
  jobNumber: string | null,
  idempotencyKey: string,
  now: number,
): CatalogResult<{ item: StockItem; movement: StockMovement }> {
  const current = liveItem(doc, id);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  if (nextQty < 0) return { ok: false, error: "Quantity cannot go below zero", status: 400 };
  const updated = { ...current, qtyOnHand: nextQty, updatedAt: now };
  const row = movement({
    item: updated,
    type,
    qtyBefore: current.qtyOnHand,
    qtyAfter: nextQty,
    actor,
    reason,
    jobNumber,
    idempotencyKey,
    now,
  });
  return {
    ok: true,
    doc: bump(appendMovement(replaceItem(doc, updated), row), now),
    value: { item: updated, movement: row },
  };
}

export function receiveStock(
  doc: StockDocument,
  id: string,
  qty: unknown,
  reason: unknown,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<{ item: StockItem; movement: StockMovement }> {
  const amount = parseQty(qty);
  if (amount == null || amount <= 0) return { ok: false, error: "Receive quantity must be greater than zero", status: 400 };
  const current = liveItem(doc, id);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  const note = clipText(reason, REASON_MAX) || "Received stock";
  return applyQtyChange(doc, id, current.qtyOnHand + amount, "receive", actor, note, null, idempotencyKey, now);
}

export function useStock(
  doc: StockDocument,
  id: string,
  qty: unknown,
  jobNumber: unknown,
  reason: unknown,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<{ item: StockItem; movement: StockMovement }> {
  const amount = parseQty(qty);
  if (amount == null || amount <= 0) return { ok: false, error: "Used quantity must be greater than zero", status: 400 };
  const current = liveItem(doc, id);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  if (amount > current.qtyOnHand) {
    return { ok: false, error: `Not enough on hand. ${current.qtyOnHand} on the shelf.`, status: 400 };
  }
  const job = clipText(jobNumber, JOB_MAX);
  if (job && !/^[0-9]+(?:-[0-9]+)?$/.test(job)) {
    return { ok: false, error: "Job number must be digits, like 173128", status: 400 };
  }
  const note = clipText(reason, REASON_MAX) || (job ? `Used on job ${job}` : "Used stock");
  return applyQtyChange(doc, id, current.qtyOnHand - amount, "use", actor, note, job || null, idempotencyKey, now);
}

const UNDOABLE: MovementType[] = ["receive", "use", "count", "return"];

export function undoMovement(
  doc: StockDocument,
  movementId: string,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<{ item: StockItem; movement: StockMovement }> {
  const original = doc.movements.find((row) => row.id === movementId);
  if (!original) return { ok: false, error: "That change was not found", status: 404 };
  if (!UNDOABLE.includes(original.type)) {
    return { ok: false, error: "That change cannot be undone", status: 400 };
  }
  const later = doc.movements.find(
    (row) => row.itemId === original.itemId && row.createdAt > original.createdAt && UNDOABLE.includes(row.type),
  );
  if (later) return { ok: false, error: "A newer count change is already saved. Open the item to fix it.", status: 409 };
  const already = doc.movements.find((row) => row.type === "undo" && row.reason.includes(original.id));
  if (already) return { ok: false, error: "That change was already undone", status: 409 };
  return applyQtyChange(
    doc,
    original.itemId,
    original.qtyBefore,
    "undo",
    actor,
    `Undid ${original.type} ${original.id}`,
    original.jobNumber,
    idempotencyKey,
    now,
  );
}

export function movementUndone(doc: StockDocument, movementId: string): boolean {
  return doc.movements.some((row) => row.type === "undo" && row.reason.includes(movementId));
}

export function movementCanUndo(doc: StockDocument, movement: StockMovement): boolean {
  if (!UNDOABLE.includes(movement.type)) return false;
  if (movementUndone(doc, movement.id)) return false;
  const later = doc.movements.find(
    (row) => row.itemId === movement.itemId && row.createdAt > movement.createdAt && UNDOABLE.includes(row.type),
  );
  return !later;
}

export function countStock(
  doc: StockDocument,
  id: string,
  counted: unknown,
  reason: unknown,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): CatalogResult<{ item: StockItem; movement: StockMovement }> {
  const amount = parseQty(counted);
  if (amount == null) return { ok: false, error: "Counted quantity must be zero or more", status: 400 };
  const note = clipText(reason, REASON_MAX) || "Shelf count";
  return applyQtyChange(doc, id, amount, "count", actor, note, null, idempotencyKey, now);
}

export type ListQuery = {
  q?: string;
  kind?: StockKind | "all";
  location?: string;
  category?: string;
  low?: boolean;
};

export function activeItems(doc: StockDocument): StockItem[] {
  return doc.items.filter((item) => item.deletedAt == null);
}

export function listItems(doc: StockDocument, query: ListQuery = {}): StockItem[] {
  const needle = foldSearch(query.q ?? "");
  const ngc = parseNgcNumber(needle);
  const location = (query.location ?? "").trim().toLowerCase();
  const category = (query.category ?? "").trim().toLowerCase();
  return activeItems(doc)
    .filter((item) => {
      if (query.kind && query.kind !== "all" && item.kind !== query.kind) return false;
      if (location && item.location.trim().toLowerCase() !== location) return false;
      if (category && item.category.trim().toLowerCase() !== category) return false;
      if (query.low && !isLowStock(item)) return false;
      if (!needle) return true;
      if (ngc && item.ngcNumber === ngc.number) return true;
      const refs = activeCrossRefs(item).flatMap((ref) => [ref.partNumber, ref.vendor]);
      return foldSearch([item.ngcNumber, item.name, item.partNumber, ...refs, item.barcode, item.location, item.vendor].join(" ")).includes(needle);
    })
    .sort((a, b) => {
      const loc = a.location.localeCompare(b.location, undefined, { sensitivity: "base" });
      if (loc !== 0) return loc;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
}

export function foldSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim()
    .toLowerCase();
}

function editDistance(left: string, right: string): number {
  const a = foldSearch(left);
  const b = foldSearch(right);
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) rows[0]![j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
    }
  }
  return rows[a.length]![b.length]!;
}

export function suggestItems(doc: StockDocument, query: string, kind?: StockKind | "all"): StockItem[] {
  const needle = foldSearch(query);
  if (needle.length < 3) return [];
  return activeItems(doc)
    .filter((item) => !kind || kind === "all" || item.kind === kind)
    .map((item) => {
      const words = foldSearch(`${item.name} ${item.partNumber}`).split(/\s+/).filter(Boolean);
      const score = Math.min(editDistance(needle, item.name), ...words.map((word) => editDistance(needle, word)));
      return { item, score };
    })
    .filter((row) => row.score > 0 && row.score <= 2)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((row) => row.item);
}

export function findByBarcode(doc: StockDocument, barcode: string): StockItem[] {
  const needle = barcode.trim().toLowerCase();
  if (!needle) return [];
  const items = activeItems(doc);
  // An NGC number names exactly one item.
  const ngc = parseNgcNumber(needle);
  const own = ngc ? items.filter((item) => item.ngcNumber === ngc.number) : [];
  if (own.length > 0) return own;
  return items.filter(
    (item) =>
      item.barcode.trim().toLowerCase() === needle ||
      item.partNumber.trim().toLowerCase() === needle ||
      activeCrossRefs(item).some((ref) => ref.partNumber.trim().toLowerCase() === needle),
  );
}

export function itemHistory(doc: StockDocument, itemId: string): StockMovement[] {
  // Reversed first so that, within the same millisecond, the later entry leads.
  return doc.movements.filter((row) => row.itemId === itemId).reverse().sort((a, b) => b.createdAt - a.createdAt);
}

export function lowStockRows(doc: StockDocument, kind?: StockKind | "all") {
  return listItems(doc, { kind, low: true }).map((item) => ({
    item,
    suggestedOrderQty: suggestedOrderQty(item),
  }));
}

export function catalogFacets(doc: StockDocument, kind?: StockKind | "all") {
  const items = listItems(doc, { kind });
  const locations = [...new Set(items.map((item) => item.location).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
  const categories = [...new Set(items.map((item) => item.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
  return { locations, categories };
}

export function findIdempotent(doc: StockDocument, key: string) {
  if (!key) return null;
  return doc.idempotency.find((row) => row.key === key) ?? null;
}

export function rememberIdempotent(
  doc: StockDocument,
  key: string,
  status: number,
  body: unknown,
  now = Date.now(),
): StockDocument {
  if (!key) return doc;
  const next = [{ key, at: now, status, body }, ...doc.idempotency.filter((row) => row.key !== key)];
  return { ...doc, idempotency: next.slice(0, 200) };
}
