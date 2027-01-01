import { chicagoParts } from "@/lib/chicago";
import { countStock } from "@/lib/stock/catalog";
import { lineValueCents } from "@/lib/stock/money";
import {
  clipText,
  createStockId,
  parseQty,
  type CountLine,
  type CountSession,
  type MonthSnapshot,
  type SnapshotLine,
  type StockActor,
  type StockDocument,
  type StockItem,
} from "@/lib/stock/schema";

export type MonthlyResult<T> = { ok: true; doc: StockDocument; value: T } | { ok: false; error: string; status?: number };

function bump(doc: StockDocument, now: number): StockDocument {
  return { ...doc, revision: doc.revision + 1, updatedAt: now };
}

export function monthKeyFrom(ms = Date.now()): string {
  const parts = chicagoParts(ms);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}`;
}

export function monthTitle(monthKey: string): string {
  const [year, month] = monthKey.split("-").map(Number);
  const label = new Date(Date.UTC(year ?? 2027, (month ?? 1) - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${label} count`;
}

export function needsRecount(
  expected: number,
  counted: number,
  absDiff: number,
  pctDiff: number,
): boolean {
  const diff = Math.abs(counted - expected);
  if (diff === 0) return false;
  if (diff >= absDiff) return true;
  if (expected > 0 && diff / expected >= pctDiff) return true;
  if (expected === 0 && counted > 0) return true;
  return false;
}

function liveItems(doc: StockDocument, includeSupplies: boolean): StockItem[] {
  return doc.items
    .filter((item) => item.deletedAt == null && (includeSupplies || item.kind === "part"))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "part" ? -1 : 1;
      const shelf = (a.location || "No shelf listed").localeCompare(b.location || "No shelf listed", undefined, {
        sensitivity: "base",
        numeric: true,
      });
      if (shelf !== 0) return shelf;
      return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    });
}

function lineFromItem(item: StockItem): CountLine {
  return {
    itemId: item.id,
    kind: item.kind,
    name: item.name,
    location: item.location || "No shelf listed",
    partNumber: item.partNumber,
    barcode: item.barcode,
    expectedQty: item.qtyOnHand,
    countedQty: null,
    countedById: null,
    countedByName: null,
    countedAt: null,
    recountNeeded: false,
    skipped: false,
  };
}

export function openSession(doc: StockDocument): CountSession | null {
  return doc.countSessions.find((session) => session.status === "open" || session.status === "paused") ?? null;
}

export function startMonthlyCount(
  doc: StockDocument,
  actor: StockActor,
  input: { title?: unknown; monthKey?: unknown; includeSupplies?: unknown },
  now = Date.now(),
): MonthlyResult<CountSession> {
  if (openSession(doc)) return { ok: false, error: "A monthly count is already open. Resume it or finish it first.", status: 409 };
  const monthKey = typeof input.monthKey === "string" && /^\d{4}-\d{2}$/.test(input.monthKey) ? input.monthKey : monthKeyFrom(now);
  const includeSupplies = input.includeSupplies !== false;
  const title = clipText(input.title, 80) || monthTitle(monthKey);
  const session: CountSession = {
    id: createStockId(),
    title,
    monthKey,
    status: "open",
    includeSupplies,
    blindCount: doc.settings.blindCount,
    startedAt: now,
    startedById: actor.id,
    startedByName: actor.name,
    finishedAt: null,
    finishedById: null,
    finishedByName: null,
    lines: liveItems(doc, includeSupplies).map(lineFromItem),
    claims: [],
  };
  return {
    ok: true,
    doc: bump({ ...doc, countSessions: [...doc.countSessions, session] }, now),
    value: session,
  };
}

function replaceSession(doc: StockDocument, session: CountSession): StockDocument {
  return { ...doc, countSessions: doc.countSessions.map((row) => (row.id === session.id ? session : row)) };
}

export function setSessionStatus(
  doc: StockDocument,
  sessionId: string,
  status: "open" | "paused",
  now = Date.now(),
): MonthlyResult<CountSession> {
  const session = doc.countSessions.find((row) => row.id === sessionId);
  if (!session) return { ok: false, error: "Count not found", status: 404 };
  if (session.status === "finished") return { ok: false, error: "That count is already finished", status: 400 };
  const next = { ...session, status };
  return { ok: true, doc: bump(replaceSession(doc, next), now), value: next };
}

export function claimLocation(
  doc: StockDocument,
  sessionId: string,
  location: string,
  actor: StockActor,
  now = Date.now(),
): MonthlyResult<CountSession> {
  const session = doc.countSessions.find((row) => row.id === sessionId);
  if (!session || session.status === "finished") return { ok: false, error: "Count not found", status: 404 };
  const loc = clipText(location, 80) || "No shelf listed";
  const existing = session.claims.find((claim) => claim.location === loc);
  if (existing && existing.actorId !== actor.id) {
    return { ok: false, error: `${existing.actorName} is already counting ${loc}`, status: 409 };
  }
  const claims = [
    ...session.claims.filter((claim) => claim.actorId !== actor.id && claim.location !== loc),
    { location: loc, actorId: actor.id, actorName: actor.name, claimedAt: now },
  ];
  const next = { ...session, status: "open" as const, claims };
  return { ok: true, doc: bump(replaceSession(doc, next), now), value: next };
}

export function recordMonthlyCount(
  doc: StockDocument,
  sessionId: string,
  itemId: string,
  counted: unknown,
  actor: StockActor,
  now = Date.now(),
  replace = false,
): MonthlyResult<{ session: CountSession; line: CountLine }> {
  const session = doc.countSessions.find((row) => row.id === sessionId);
  if (!session || session.status === "finished") return { ok: false, error: "Count not found", status: 404 };
  const amount = parseQty(counted);
  if (amount == null) return { ok: false, error: "Enter the number you counted", status: 400 };
  const line = session.lines.find((row) => row.itemId === itemId);
  if (!line) return { ok: false, error: "That item is not in this count", status: 404 };
  if (line.countedQty != null && line.countedById && line.countedById !== actor.id && !line.recountNeeded && !replace) {
    return {
      ok: false,
      error: `Already counted by ${line.countedByName}: ${line.countedQty}`,
      status: 409,
    };
  }
  const recountNeeded = line.recountNeeded
    ? false
    : needsRecount(line.expectedQty, amount, doc.settings.recountAbsDiff, doc.settings.recountPctDiff);
  const nextLine: CountLine = {
    ...line,
    countedQty: amount,
    countedById: actor.id,
    countedByName: actor.name,
    countedAt: now,
    recountNeeded,
    skipped: false,
  };
  const nextSession: CountSession = {
    ...session,
    status: "open",
    lines: session.lines.map((row) => (row.itemId === itemId ? nextLine : row)),
  };
  return { ok: true, doc: bump(replaceSession(doc, nextSession), now), value: { session: nextSession, line: nextLine } };
}

export function skipSupplySection(
  doc: StockDocument,
  sessionId: string,
  now = Date.now(),
): MonthlyResult<CountSession> {
  const session = doc.countSessions.find((row) => row.id === sessionId);
  if (!session || session.status === "finished") return { ok: false, error: "Count not found", status: 404 };
  const next: CountSession = {
    ...session,
    includeSupplies: false,
    lines: session.lines.map((line) => (line.kind === "supply" ? { ...line, skipped: true } : line)),
  };
  return { ok: true, doc: bump(replaceSession(doc, next), now), value: next };
}

export function sessionProgress(session: CountSession) {
  const active = session.lines.filter((line) => !line.skipped);
  const counted = active.filter((line) => line.countedQty != null);
  const remaining = active.filter((line) => line.countedQty == null);
  const recounts = active.filter((line) => line.recountNeeded);
  return {
    total: active.length,
    counted: counted.length,
    remaining: remaining.length,
    recounts: recounts.length,
  };
}

export function presentSession(session: CountSession, role: string | undefined, revealExpected: boolean) {
  const showExpected = revealExpected || !session.blindCount;
  void role;
  return {
    ...session,
    lines: session.lines.map((line) => ({
      ...line,
      expectedQty: showExpected ? line.expectedQty : null,
    })),
    progress: sessionProgress(session),
  };
}

export function finishMonthlyCount(
  doc: StockDocument,
  sessionId: string,
  actor: StockActor,
  idempotencyKey: string,
  now = Date.now(),
): MonthlyResult<{ session: CountSession; snapshot: MonthSnapshot }> {
  const session = doc.countSessions.find((row) => row.id === sessionId);
  if (!session) return { ok: false, error: "Count not found", status: 404 };
  if (session.status === "finished") return { ok: false, error: "That count is already finished", status: 400 };
  const progress = sessionProgress(session);
  if (progress.remaining > 0) {
    const noun = progress.remaining === 1 ? "item is" : "items are";
    return { ok: false, error: `${progress.remaining} ${noun} not counted yet`, status: 400 };
  }
  if (progress.recounts > 0) {
    const noun = progress.recounts === 1 ? "item needs" : "items need";
    return { ok: false, error: `${progress.recounts} ${noun} a recount before finishing`, status: 400 };
  }

  let next = doc;
  for (const line of session.lines.filter((row) => !row.skipped && row.countedQty != null)) {
    const counted = countStock(
      next,
      line.itemId,
      line.countedQty,
      `${session.title}: counted by ${line.countedByName ?? actor.name}`,
      { id: line.countedById ?? actor.id, name: line.countedByName ?? actor.name, role: actor.role },
      `${idempotencyKey}:${line.itemId}`,
      now,
    );
    if (!counted.ok) return counted;
    next = counted.doc;
  }

  const snapshotLines: SnapshotLine[] = session.lines
    .filter((line) => !line.skipped && line.countedQty != null)
    .map((line) => {
      const item = next.items.find((row) => row.id === line.itemId);
      const countedQty = line.countedQty ?? 0;
      const unitCostCents = item?.unitCostCents ?? null;
      return {
        itemId: line.itemId,
        kind: line.kind,
        name: line.name,
        partNumber: line.partNumber,
        location: line.location,
        expectedQty: line.expectedQty,
        countedQty,
        difference: countedQty - line.expectedQty,
        unitCostCents,
        valueCents: lineValueCents(countedQty, unitCostCents),
        countedByName: line.countedByName,
        countedAt: line.countedAt,
      };
    });
  const partsValueCents = snapshotLines.filter((line) => line.kind === "part").reduce((sum, line) => sum + line.valueCents, 0);
  const suppliesValueCents = snapshotLines
    .filter((line) => line.kind === "supply")
    .reduce((sum, line) => sum + line.valueCents, 0);
  const snapshot: MonthSnapshot = {
    id: createStockId(),
    sessionId: session.id,
    title: session.title,
    monthKey: session.monthKey,
    takenAt: now,
    takenById: actor.id,
    takenByName: actor.name,
    includeSupplies: session.includeSupplies,
    lines: snapshotLines,
    partsValueCents,
    suppliesValueCents,
    inventoryAssetCompareCents: partsValueCents,
    totalValueCents: partsValueCents + suppliesValueCents,
    qbo: { accountName: "Inventory Asset", comparedAt: null, qboBalanceCents: null },
  };
  const finished: CountSession = {
    ...session,
    status: "finished",
    finishedAt: now,
    finishedById: actor.id,
    finishedByName: actor.name,
  };
  next = bump(
    {
      ...replaceSession(next, finished),
      snapshots: [...next.snapshots, snapshot],
    },
    now,
  );
  return { ok: true, doc: next, value: { session: finished, snapshot } };
}

export function updateStockSettings(
  doc: StockDocument,
  patch: { blindCount?: unknown; recountAbsDiff?: unknown; recountPctDiff?: unknown },
  now = Date.now(),
): MonthlyResult<StockDocument["settings"]> {
  const settings = { ...doc.settings };
  if (typeof patch.blindCount === "boolean") settings.blindCount = patch.blindCount;
  if (typeof patch.recountAbsDiff === "number" && patch.recountAbsDiff >= 0) settings.recountAbsDiff = patch.recountAbsDiff;
  if (typeof patch.recountPctDiff === "number" && patch.recountPctDiff >= 0) settings.recountPctDiff = patch.recountPctDiff;
  return { ok: true, doc: bump({ ...doc, settings }, now), value: settings };
}

export function locationsForSession(session: CountSession): { location: string; total: number; counted: number; claimedBy: string | null }[] {
  const map = new Map<string, { location: string; total: number; counted: number; claimedBy: string | null }>();
  for (const line of session.lines.filter((row) => !row.skipped)) {
    const current = map.get(line.location) ?? { location: line.location, total: 0, counted: 0, claimedBy: null };
    current.total += 1;
    if (line.countedQty != null) current.counted += 1;
    map.set(line.location, current);
  }
  for (const claim of session.claims) {
    const current = map.get(claim.location);
    if (current) current.claimedBy = claim.actorName;
  }
  return [...map.values()].sort((a, b) => a.location.localeCompare(b.location, undefined, { sensitivity: "base" }));
}
