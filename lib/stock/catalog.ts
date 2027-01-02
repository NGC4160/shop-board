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
  type StockCategory,
  type LineChange,
  type MovementType,
  type StockActor,
  type StockDocument,
  type StockItem,
  type StockKind,
  type StockMovement,
} from "@/lib/stock/schema";
import { categoryKey, categoryRows, cleanCategory, findCategory, NO_CATEGORY } from "@/lib/stock/category-list";
import { parseCostCents } from "@/lib/stock/money";
import { parseWholeQty, STARTING_COUNT_REASON } from "@/lib/stock/new-item";
import {
  activeCrossRefs,
  crossRefLabel,
  defaultLine,
  countsPerVendor,
  ensureLines,
  findSameLine,
  lineLabel,
  nextNgcNumber,
  ngcCounters,
  parseNgcNumber,
  roundQty,
  samePartNumber,
  setLineQtys,
  spreadTotal,
  vendorLines,
  withCrossRefs,
} from "@/lib/stock/numbers";
import { isDays, isLowStock, MAX_DAYS, orderPlanner } from "@/lib/stock/ordering";

export type CatalogResult<T> = { ok: true; doc: StockDocument; value: T } | { ok: false; error: string; status?: number };

function bump(doc: StockDocument, now: number): StockDocument {
  return { ...doc, revision: doc.revision + 1, updatedAt: now };
}

function liveItem(doc: StockDocument, id: string): StockItem | null {
  const item = doc.items.find((row) => row.id === id);
  if (!item || item.deletedAt != null) return null;
  return ensureLines(item);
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

/** Saves the current list for a kind, so later changes have something to edit. */
export function settleCategories(doc: StockDocument, kind: StockKind, now: number): StockDocument {
  const stored = doc.categories ?? [];
  const have = new Set(stored.filter((row) => row.kind === kind && row.deletedAt == null).map((row) => categoryKey(row.name)));
  const added: StockCategory[] = categoryRows(doc, kind)
    .rows.filter((row) => !have.has(categoryKey(row.name)))
    .map((row) => ({ id: createStockId(), kind, name: row.name, createdAt: now, updatedAt: now, deletedAt: null }));
  return added.length > 0 ? { ...doc, categories: [...stored, ...added] } : doc;
}

/** Records a category change. Without an item it is a change to the list itself. */
export function logCategory(doc: StockDocument, item: StockItem | null, reason: string, actor: StockActor, idempotencyKey: string, now: number, grouped = false): StockDocument {
  const subject = item ?? ({ id: "", qtyOnHand: 0, unitCostCents: null } as StockItem);
  const row = movement({ item: subject, type: "category", qtyBefore: subject.qtyOnHand, qtyAfter: subject.qtyOnHand, actor, reason, idempotencyKey, now });
  return appendMovement(doc, grouped ? { ...row, grouped: true } : row);
}

export const categoryListName = (kind: StockKind) => (kind === "supply" ? "shop supply" : "parts");

/** Makes sure a category is on its list and returns the spelling in use. */
export function ensureCategory(doc: StockDocument, kind: StockKind, name: string, actor: StockActor, idempotencyKey: string, now: number): { doc: StockDocument; name: string } {
  const clean = cleanCategory(name);
  if (!clean) return { doc, name: "" };
  const settled = settleCategories(doc, kind, now);
  const known = findCategory(categoryRows(settled, kind).rows.map((row) => row.name), clean);
  if (known) return { doc: settled, name: known };
  const entry: StockCategory = { id: createStockId(), kind, name: clean, createdAt: now, updatedAt: now, deletedAt: null };
  const next = { ...settled, categories: [...(settled.categories ?? []), entry] };
  return { doc: logCategory(next, null, `Added ${categoryListName(kind)} category ${clean}`, actor, idempotencyKey, now), name: clean };
}

function movement(input: {
  item: StockItem;
  type: MovementType;
  qtyBefore: number;
  qtyAfter: number;
  actor: StockActor;
  reason: string;
  jobNumber?: string | null;
  lineChanges?: LineChange[];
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
    ...(input.lineChanges ? { lineChanges: input.lineChanges } : {}),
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
  leadTimeDays?: unknown;
  orderUpTo?: unknown;
  unitCostCents?: unknown;
  unitCost?: unknown;
  photoUrl?: unknown;
  note?: unknown;
};

function applyDraft(base: StockItem, draft: ItemDraft, now: number): { ok: true; item: StockItem } | { ok: false; error: string } {
  const kind = draft.kind !== undefined ? draft.kind : base.kind;
  if (!isStockKind(kind)) return { ok: false, error: "Choose part or shop supply" };
  const name = draft.name !== undefined ? clipText(draft.name, NAME_MAX) : base.name;
  if (!name) return { ok: false, error: "Name is required" };
  const qtyOnHand = draft.qtyOnHand !== undefined ? parseQty(draft.qtyOnHand) : base.qtyOnHand;
  if (qtyOnHand == null) return { ok: false, error: "Quantity must be zero or more" };
  const minOnHand = draft.minOnHand !== undefined ? parseOptionalQty(draft.minOnHand) : base.minOnHand;
  if (minOnHand === undefined) return { ok: false, error: "Min on-hand must be zero or more" };
  const minOrderQty = draft.minOrderQty !== undefined ? parseOptionalQty(draft.minOrderQty) : base.minOrderQty;
  if (minOrderQty === undefined) return { ok: false, error: "Min order must be zero or more" };
  const ordering: Pick<StockItem, "leadTimeDays" | "orderUpTo"> = {};
  if (draft.leadTimeDays !== undefined) {
    const lead = draft.leadTimeDays === "" ? null : draft.leadTimeDays;
    if (lead !== null && !isDays(lead)) return { ok: false, error: `Lead time must be a whole number of days, 0 to ${MAX_DAYS}` };
    ordering.leadTimeDays = lead;
  }
  if (draft.orderUpTo !== undefined) {
    const blank = draft.orderUpTo == null || draft.orderUpTo === "";
    const target = blank ? null : parseQty(draft.orderUpTo);
    if (!blank && target == null) return { ok: false, error: "Order up to must be zero or more" };
    ordering.orderUpTo = target;
  }
  let unitCostCents = base.unitCostCents;
  if (draft.unitCostCents !== undefined) {
    const parsed = parseCostCents(draft.unitCostCents);
    if (parsed === undefined) return { ok: false, error: "Cost must be a dollar amount" };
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
      ...ordering,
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
    refs.push({ id: createStockId(), ...fields.value, qty: 0, createdAt: now, updatedAt: now, deletedAt: null });
  }
  const start = applied.item.qtyOnHand;
  if (refs.length === 0) refs.push(defaultLine(applied.item, start, now, applied.item.vendor));
  else refs[0] = { ...refs[0]!, qty: start };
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
        lineChanges: start > 0 ? [{ lineId: refs[0]!.id, label: lineLabel(refs[0]!), before: 0, after: start }] : undefined,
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
  const kind = isStockKind(rest.kind) ? rest.kind : "part";
  const category = rest.category !== undefined ? ensureCategory(doc, kind, clipText(rest.category, CATEGORY_MAX), actor, idempotencyKey, now) : null;
  const created = createItem(
    category?.doc ?? doc,
    { ...rest, ...(category ? { category: category.name } : {}), ...(reorderAt !== undefined ? { minOnHand: reorder.value } : {}), ...(start.value != null ? { qtyOnHand: 0 } : {}) },
    actor,
    idempotencyKey,
    now,
  );
  if (!created.ok || start.value == null) return created;
  const counted = countStock(created.doc, created.value.id, start.value, STARTING_COUNT_REASON, actor, idempotencyKey, now, vendorLines(created.value)[0]!.id);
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
  let moved = false;
  if (draft.category !== undefined && (item.category !== current.category || item.kind !== current.kind)) {
    // Keep the old category on the list even when its last item leaves.
    const category = ensureCategory(current.category ? settleCategories(base, current.kind, now) : base, item.kind, item.category, actor, idempotencyKey, now);
    base = category.doc;
    item = { ...item, category: category.name };
    moved = item.category !== current.category;
    if (moved) base = logCategory(base, item, `Category changed from ${current.category || NO_CATEGORY} to ${item.category || NO_CATEGORY}`, actor, idempotencyKey, now);
  }
  const other = (Object.keys(item) as (keyof StockItem)[]).some((field) => field !== "category" && field !== "updatedAt" && JSON.stringify(item[field]) !== JSON.stringify(current[field]));
  const nextDoc = bump(
    moved && !other
      ? replaceItem(base, item)
      : appendMovement(
          replaceItem(base, item),
          movement({
            item,
            type: "edit",
            qtyBefore: current.qtyOnHand,
            qtyAfter: current.qtyOnHand,
            actor,
            reason: editReason(current, item),
            idempotencyKey,
            now,
          }),
        ),
    now,
  );
  return { ok: true, doc: nextDoc, value: item };
}

function editReason(before: StockItem, after: StockItem): string {
  const show = (value: number | null | undefined) => (value == null ? "blank" : String(value));
  const notes = [
    before.minOnHand !== after.minOnHand ? `Reorder at ${show(before.minOnHand)} → ${show(after.minOnHand)}` : "",
    (before.leadTimeDays ?? null) !== (after.leadTimeDays ?? null) ? `Lead time ${show(before.leadTimeDays)} → ${show(after.leadTimeDays)}` : "",
    (before.orderUpTo ?? null) !== (after.orderUpTo ?? null) ? `Order up to ${show(before.orderUpTo)} → ${show(after.orderUpTo)}` : "",
  ].filter(Boolean);
  return notes.length ? `Edited item details: ${notes.join(", ")}` : "Edited item details";
}

type CrossRefFields = Pick<CrossRef, "vendor" | "partNumber" | "note">;
type CrossRefResult = CatalogResult<{ item: StockItem; crossRef: CrossRef; movement: StockMovement }>;

function readCrossRef(
  draft: CrossRefDraft,
  current: CrossRef | null,
  others: CrossRef[],
  numberOptional = false,
): { ok: true; value: CrossRefFields } | { ok: false; error: string; status: number } {
  const pick = (field: keyof CrossRefFields, max: number) => (draft[field] !== undefined ? clipText(draft[field], max) : (current?.[field] ?? ""));
  const value = { vendor: pick("vendor", VENDOR_MAX), partNumber: pick("partNumber", PART_NUMBER_MAX), note: pick("note", CROSS_REF_NOTE_MAX) };
  if (numberOptional && !value.partNumber && !value.vendor) return { ok: false, error: "Enter the vendor name", status: 400 };
  if (!numberOptional && !value.partNumber) return { ok: false, error: "Enter the vendor part number", status: 400 };
  if (parseNgcNumber(value.partNumber)) return { ok: false, error: "That is an NGC number. Enter the vendor's part number.", status: 400 };
  const clash = others.some(
    (ref) => ref.deletedAt == null && !ref.isDefault && ref.id !== current?.id && samePartNumber(ref.partNumber, value.partNumber) && samePartNumber(ref.vendor, value.vendor),
  );
  if (clash) return { ok: false, error: value.partNumber ? "This item already has that vendor part number" : "This item already has that vendor", status: 409 };
  return { ok: true, value };
}

/** True while an open monthly count is counting this line on its own. */
function lineInOpenCount(doc: StockDocument, itemId: string, lineId: string): boolean {
  return (doc.countSessions ?? []).some(
    (session) => session.status !== "finished" && session.lines.some((line) => line.itemId === itemId && line.lineId === lineId && !line.skipped),
  );
}

function saveLines(
  doc: StockDocument,
  item: StockItem,
  refs: CrossRef[],
  crossRef: CrossRef,
  reason: string,
  actor: StockActor,
  idempotencyKey: string,
  now: number,
  lineChanges?: LineChange[],
): CrossRefResult {
  const updated = { ...withCrossRefs(item, refs), updatedAt: now };
  const row = movement({ item: updated, type: "crossref", qtyBefore: item.qtyOnHand, qtyAfter: updated.qtyOnHand, actor, reason, lineChanges, idempotencyKey, now });
  return { ok: true, doc: bump(appendMovement(replaceItem(doc, updated), row), now), value: { item: updated, crossRef, movement: row } };
}

/** Retires `from` and hands its stock to `to`. */
function handOver(refs: CrossRef[], from: CrossRef, to: CrossRef, now: number) {
  const gone: CrossRef = { ...from, qty: 0, updatedAt: now, deletedAt: now };
  const heir: CrossRef = { ...to, qty: roundQty(to.qty + from.qty) };
  const next = refs.map((ref) => (ref.id === from.id ? gone : ref.id === to.id ? heir : ref));
  if (!next.some((ref) => ref.id === to.id)) next.push(heir);
  const changes: LineChange[] | undefined =
    from.qty > 0
      ? [
          { lineId: from.id, label: lineLabel(from), before: from.qty, after: 0 },
          { lineId: to.id, label: lineLabel(to), before: to.qty, after: heir.qty },
        ]
      : undefined;
  return { refs: next, gone, heir, changes };
}

export function addCrossRef(doc: StockDocument, id: string, draft: CrossRefDraft, actor: StockActor, idempotencyKey: string, now = Date.now()): CrossRefResult {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  const fields = readCrossRef(draft, null, item.crossRefs);
  if (!fields.ok) return fields;
  const ref: CrossRef = { id: createStockId(), ...fields.value, qty: 0, createdAt: now, updatedAt: now, deletedAt: null };
  const added = `Added vendor number ${crossRefLabel(ref)}`;
  // The first real vendor line takes over from the placeholder, unless a count is using it.
  const placeholder = vendorLines(item).find((line) => line.isDefault);
  if (placeholder && !lineInOpenCount(doc, id, placeholder.id)) {
    const moved = handOver(item.crossRefs, placeholder, ref, now);
    const note = placeholder.qty > 0 ? `. Moved ${placeholder.qty} on hand to it` : "";
    return saveLines(doc, item, moved.refs, moved.heir, added + note, actor, idempotencyKey, now, moved.changes);
  }
  return saveLines(doc, item, [...item.crossRefs, ref], ref, added, actor, idempotencyKey, now);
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
  const fields = readCrossRef(draft, current, item.crossRefs, !current.partNumber);
  if (!fields.ok) return fields;
  const { vendor, partNumber, note } = fields.value;
  if (vendor === current.vendor && partNumber === current.partNumber && note === current.note) {
    return { ok: false, error: "Nothing changed", status: 400 };
  }
  const ref: CrossRef = { ...current, ...fields.value, updatedAt: now };
  const refs = item.crossRefs.map((row) => (row.id === refId ? ref : row));
  return saveLines(doc, item, refs, ref, `Changed vendor number ${crossRefLabel(current)} to ${crossRefLabel(ref)}`, actor, idempotencyKey, now);
}

/** Soft delete. The entry stays in the document, and its stock moves to another line. */
export function removeCrossRef(doc: StockDocument, id: string, refId: string, actor: StockActor, idempotencyKey: string, now = Date.now()): CrossRefResult {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  const current = activeCrossRefs(item).find((ref) => ref.id === refId);
  if (!current) return { ok: false, error: "That vendor number was already removed", status: 404 };
  if (lineInOpenCount(doc, id, refId)) {
    return { ok: false, error: "This vendor line is in the open monthly count. Remove it after the count is finished.", status: 409 };
  }
  const heir = vendorLines(item).find((line) => line.id !== refId) ?? defaultLine(item, 0, now);
  const moved = handOver(item.crossRefs, current, heir, now);
  const note = current.qty > 0 ? `. Moved ${current.qty} on hand to ${lineLabel(heir)}` : "";
  return saveLines(doc, item, moved.refs, moved.gone, `Removed vendor number ${crossRefLabel(current)}${note}`, actor, idempotencyKey, now, moved.changes);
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

type QtyResult = CatalogResult<{ item: StockItem; movement: StockMovement }>;

function applyQtyChange(
  doc: StockDocument,
  current: StockItem,
  next: Map<string, number>,
  type: MovementType,
  actor: StockActor,
  reason: string,
  jobNumber: string | null,
  idempotencyKey: string,
  now: number,
): QtyResult {
  for (const qty of next.values()) if (qty < 0) return { ok: false, error: "Quantity cannot go below zero", status: 400 };
  const changed = setLineQtys(current, next);
  const updated = { ...changed.item, updatedAt: now };
  const row = movement({
    item: updated,
    type,
    qtyBefore: current.qtyOnHand,
    qtyAfter: updated.qtyOnHand,
    actor,
    reason,
    jobNumber,
    lineChanges: changed.changes,
    idempotencyKey,
    now,
  });
  return {
    ok: true,
    doc: bump(appendMovement(replaceItem(doc, updated), row), now),
    value: { item: updated, movement: row },
  };
}

type Target = { ok: true; item: StockItem; line: CrossRef | null } | { ok: false; error: string; status: number };

/** Without a line id the change applies to the item total. */
function target(doc: StockDocument, id: string, lineId: unknown): Target {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  if (lineId == null || lineId === "") return { ok: true, item, line: null };
  const line = vendorLines(item).find((row) => row.id === lineId);
  if (!line) return { ok: false, error: "That vendor line is gone. Pick another.", status: 409 };
  return { ok: true, item, line };
}

function shift({ item, line }: { item: StockItem; line: CrossRef | null }, delta: number): Map<string, number> {
  return line ? new Map([[line.id, roundQty(line.qty + delta)]]) : spreadTotal(item, roundQty(item.qtyOnHand + delta));
}

export function receiveStock(
  doc: StockDocument,
  id: string,
  qty: unknown,
  reason: unknown,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
  lineId?: unknown,
): QtyResult {
  const amount = parseQty(qty);
  if (amount == null || amount <= 0) return { ok: false, error: "Receive quantity must be greater than zero", status: 400 };
  const found = target(doc, id, lineId);
  if (!found.ok) return found;
  const note = clipText(reason, REASON_MAX) || "Received stock";
  return applyQtyChange(doc, found.item, shift(found, amount), "receive", actor, note, null, idempotencyKey, now);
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
  lineId?: unknown,
): QtyResult {
  const amount = parseQty(qty);
  if (amount == null || amount <= 0) return { ok: false, error: "Used quantity must be greater than zero", status: 400 };
  const found = target(doc, id, lineId);
  if (!found.ok) return found;
  const onHand = found.line ? found.line.qty : found.item.qtyOnHand;
  if (amount > onHand) {
    const where = found.line && vendorLines(found.item).length > 1 ? "on the shelf for this vendor" : "on the shelf";
    return { ok: false, error: `Not enough on hand. ${onHand} ${where}.`, status: 400 };
  }
  const job = clipText(jobNumber, JOB_MAX);
  if (job && !/^[0-9]+(?:-[0-9]+)?$/.test(job)) {
    return { ok: false, error: "Job number must be digits, like 173128", status: 400 };
  }
  const note = clipText(reason, REASON_MAX) || (job ? `Used on job ${job}` : "Used stock");
  return applyQtyChange(doc, found.item, shift(found, -amount), "use", actor, note, job || null, idempotencyKey, now);
}

const UNDOABLE: MovementType[] = ["receive", "use", "count", "return"];

export function undoMovement(
  doc: StockDocument,
  movementId: string,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): QtyResult {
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
  const current = liveItem(doc, original.itemId);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  if (original.qtyBefore < 0) return { ok: false, error: "Quantity cannot go below zero", status: 400 };
  // Put the stock back on the same lines when they still allow it.
  const lines = vendorLines(current);
  let next = spreadTotal(current, original.qtyBefore);
  if (original.lineChanges?.length && current.qtyOnHand === original.qtyAfter) {
    const exact = new Map<string, number>();
    const fits = original.lineChanges.every((change) => {
      const line = lines.find((row) => row.id === change.lineId);
      if (!line) return false;
      const qty = roundQty(line.qty - (change.after - change.before));
      exact.set(line.id, qty);
      return qty >= 0;
    });
    if (fits) next = exact;
  }
  return applyQtyChange(doc, current, next, "undo", actor, `Undid ${original.type} ${original.id}`, original.jobNumber, idempotencyKey, now);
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
  lineId?: unknown,
): QtyResult {
  const amount = parseQty(counted);
  if (amount == null) return { ok: false, error: "Counted quantity must be zero or more", status: 400 };
  const found = target(doc, id, lineId);
  if (!found.ok) return found;
  const note = clipText(reason, REASON_MAX) || "Shelf count";
  const next = found.line ? new Map([[found.line.id, amount]]) : spreadTotal(found.item, amount);
  return applyQtyChange(doc, found.item, next, "count", actor, note, null, idempotencyKey, now);
}

/** Every vendor name in use, most used first. */
export function knownVendors(doc: StockDocument): string[] {
  const seen = new Map<string, { name: string; uses: number }>();
  for (const item of activeItems(doc)) {
    const names = new Map<string, string>();
    for (const name of [item.vendor, ...vendorLines(item).map((line) => line.vendor)]) if (name?.trim()) names.set(name.trim().toLowerCase(), name.trim());
    for (const [key, name] of names) {
      const entry = seen.get(key) ?? { name, uses: 0 };
      entry.uses += 1;
      seen.set(key, entry);
    }
  }
  return [...seen.values()].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)).map((entry) => entry.name);
}

/**
 * Finds or adds the line for a vendor typed while receiving or counting, then
 * applies the change to it. Both land in the same document write.
 */
export function withNewVendor(
  doc: StockDocument,
  id: string,
  input: unknown,
  actor: StockActor,
  idempotencyKey: string,
  now: number,
  apply: (doc: StockDocument, lineId: string) => QtyResult,
): QtyResult {
  const item = liveItem(doc, id);
  if (!item) return { ok: false, error: "Item not found", status: 404 };
  if (!countsPerVendor(doc)) return { ok: false, error: "Counting by vendor is turned off", status: 409 };
  const draft = (input && typeof input === "object" ? input : {}) as CrossRefDraft;
  const typed = clipText(draft.vendor, VENDOR_MAX);
  if (!typed) return { ok: false, error: "Enter the vendor name", status: 400 };
  // Keep the spelling the catalog already uses.
  const vendor = knownVendors(doc).find((name) => samePartNumber(name, typed)) ?? typed;
  // Someone else may have added the same line a moment ago.
  const same = findSameLine(vendorLines(item), vendor, clipText(draft.partNumber, PART_NUMBER_MAX));
  if (same) return apply(doc, same.id);
  const fields = readCrossRef({ vendor, partNumber: draft.partNumber, note: draft.note }, null, item.crossRefs, true);
  if (!fields.ok) return fields;
  const line: CrossRef = { id: createStockId(), ...fields.value, qty: 0, createdAt: now, updatedAt: now, deletedAt: null };
  // The new line starts empty. An empty placeholder steps aside; one holding stock stays.
  const refs = item.crossRefs.map((ref) =>
    ref.isDefault && !ref.vendor && ref.deletedAt == null && ref.qty === 0 && !lineInOpenCount(doc, id, ref.id) ? { ...ref, updatedAt: now, deletedAt: now } : ref,
  );
  const added = saveLines(doc, item, [...refs, line], line, `Added vendor ${crossRefLabel(line)}`, actor, idempotencyKey, now);
  if (!added.ok) return added;
  const result = apply(added.doc, line.id);
  return result.ok ? { ...result, doc: { ...result.doc, revision: doc.revision + 1 } } : result;
}

/** Sets several lines of one item in a single movement. */
export function countLines(
  doc: StockDocument,
  id: string,
  counts: Map<string, number>,
  reason: string,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): QtyResult {
  const current = liveItem(doc, id);
  if (!current) return { ok: false, error: "Item not found", status: 404 };
  return applyQtyChange(doc, current, counts, "count", actor, clipText(reason, REASON_MAX) || "Shelf count", null, idempotencyKey, now);
}

/** Logs a changed monthly count entry. On-hand does not move until the count is finished. */
export function logCountEdit(doc: StockDocument, id: string, reason: string, actor: StockActor, now: number): StockDocument {
  const item = doc.items.find((row) => row.id === id);
  if (!item) return doc;
  return appendMovement(doc, movement({ item, type: "countedit", qtyBefore: item.qtyOnHand, qtyAfter: item.qtyOnHand, actor, reason, idempotencyKey: "", now }));
}

/** For each item, the vendor line most recently received. */
export function lastReceivedLines(doc: StockDocument): Map<string, CrossRef> {
  const items = new Map(activeItems(doc).map((item) => [item.id, item]));
  const undone = new Set(doc.movements.filter((row) => row.type === "undo").map((row) => row.reason.split(" ").pop()));
  const found = new Map<string, CrossRef>();
  for (let i = doc.movements.length - 1; i >= 0; i -= 1) {
    const row = doc.movements[i]!;
    if (row.type !== "receive" || found.has(row.itemId) || undone.has(row.id)) continue;
    const item = items.get(row.itemId);
    const line = item && row.lineChanges?.length === 1 ? vendorLines(item).find((ref) => ref.id === row.lineChanges![0]!.lineId) : undefined;
    if (line?.vendor) found.set(row.itemId, line);
  }
  return found;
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

export function lowStockRows(doc: StockDocument, kind?: StockKind | "all", now = Date.now()) {
  const plan = orderPlanner(doc, now);
  return listItems(doc, { kind, low: true }).map((item) => {
    const order = plan(item);
    return { item, suggestedOrderQty: order.qty, why: order.why };
  });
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
