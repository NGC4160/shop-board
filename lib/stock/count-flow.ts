/** Ordering, focus, and scroll rules for the monthly count screen. */

export type FlowLine = {
  itemId: string;
  kind: "part" | "supply";
  name: string;
  location: string;
  countedQty: number | null;
  recountNeeded: boolean;
  skipped: boolean;
  lineId?: string;
  lineLabel?: string;
  lineOrder?: number;
};

/** Identifies one row: an item, or one vendor line of it. Matches the server. */
export function lineKey(line: { itemId: string; lineId?: string }): string {
  return line.lineId ? `${line.itemId}~${line.lineId}` : line.itemId;
}

/** Sum of an item's vendor lines once all of them are counted. */
export function itemTotal(lines: readonly FlowLine[], itemId: string): { total: number | null; count: number; done: number } {
  const rows = lines.filter((line) => line.itemId === itemId && !line.skipped);
  const done = rows.filter((line) => line.countedQty != null && !line.recountNeeded);
  const total = done.length === rows.length ? Math.round(done.reduce((sum, line) => sum + (line.countedQty ?? 0), 0) * 1000) / 1000 : null;
  return { total, count: rows.length, done: done.length };
}

type Claim = { location: string; actorId: string };

/**
 * Every item in shelf order. The order depends only on fields fixed when the
 * count started, so saving a count never moves a row.
 */
export function countOrder<T extends FlowLine>(lines: readonly T[]): T[] {
  return lines
    .filter((line) => !line.skipped)
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "part" ? -1 : 1;
      const shelf = a.location.localeCompare(b.location, undefined, { sensitivity: "base", numeric: true });
      if (shelf !== 0) return shelf;
      return (
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
        (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0) ||
        (a.lineOrder ?? 0) - (b.lineOrder ?? 0)
      );
    });
}

export const needsCount = (line: FlowLine) => !line.skipped && (line.countedQty == null || line.recountNeeded);

/**
 * The next item to count after `fromId`, wrapping to the start. Without
 * `fromId`, recounts come first. Shelves someone else claimed are passed over
 * while other shelves remain.
 */
export function nextToCount<T extends FlowLine>(lines: readonly T[], claims: readonly Claim[], meId: string, fromId?: string | null): T | null {
  const open = countOrder(lines);
  const elsewhere = new Set(claims.filter((claim) => claim.actorId !== meId).map((claim) => claim.location));
  const free = open.filter((line) => !elsewhere.has(line.location));
  const pool = new Set((free.length > 0 ? free : open).map(lineKey));
  const candidates = open.filter((line) => pool.has(lineKey(line)));
  const at = fromId ? open.findIndex((line) => lineKey(line) === fromId) : -1;
  if (at < 0) return candidates.find((line) => line.recountNeeded) ?? candidates.find(needsCount) ?? null;
  const around = [...open.slice(at + 1), ...open.slice(0, at + 1)];
  return around.find((line) => pool.has(lineKey(line)) && needsCount(line)) ?? null;
}

/** The lines most likely to need the tallest heading. The card reserves room for them. */
export function tallestLines<T extends FlowLine & { partNumber: string }>(lines: readonly T[], count = 4): T[] {
  const weight = (line: T) => line.name.length + line.location.length + (line.lineLabel ?? line.partNumber).length;
  const open = countOrder(lines);
  const byWeight = [...open].sort((a, b) => weight(b) - weight(a)).slice(0, count);
  const byName = [...open].sort((a, b) => b.name.length - a.name.length).slice(0, 2);
  return [...new Set([...byWeight, ...byName])];
}

export type Span = { top: number; bottom: number };

const EDGE = 12;

/**
 * Smallest scroll that brings `field` fully into `view`. Zero when it is
 * already visible. Scrolling up also uncovers `contextTop`, the heading that
 * names the item, when both fit.
 */
export function minimalScroll(field: Span, view: Span, contextTop = field.top, margin = EDGE): number {
  if (field.top >= view.top && field.bottom <= view.bottom) return 0;
  if (field.top < view.top) {
    const top = field.bottom - contextTop + margin * 2 <= view.bottom - view.top ? Math.min(contextTop, field.top) : field.top;
    return Math.floor(top - view.top - margin);
  }
  return Math.ceil(field.bottom - view.bottom + margin);
}

/** Scroll that puts an anchor back where it was on screen. */
export function anchorShift(before: number, after: number): number {
  const shift = Math.round(after - before);
  return Math.abs(shift) < 1 ? 0 : shift;
}

type ViewportLike = {
  innerHeight: number;
  visualViewport?: { offsetTop: number; height: number } | null;
  scrollBy(x: number, y: number): void;
};

/** The part of the layout viewport not covered by an on-screen keyboard. */
export function visibleSpan(view: ViewportLike): Span {
  const visual = view.visualViewport;
  return visual ? { top: visual.offsetTop, bottom: visual.offsetTop + visual.height } : { top: 0, bottom: view.innerHeight };
}

type FieldLike = {
  focus(options?: FocusOptions): void;
  select(): void;
  getBoundingClientRect(): Span;
};

/** Focuses a field in place. Scrolls only when the field is offscreen, and only as far as needed. */
export function focusInPlace(field: FieldLike, view: ViewportLike, active?: unknown, context?: { getBoundingClientRect(): Span } | null): number {
  const before = field.getBoundingClientRect().top;
  if (active !== field) field.focus({ preventScroll: true });
  field.select();
  // Some browsers still scroll on select(). Undo that first.
  const drift = anchorShift(before, field.getBoundingClientRect().top);
  if (drift) view.scrollBy(0, drift);
  const shift = minimalScroll(field.getBoundingClientRect(), visibleSpan(view), context?.getBoundingClientRect().top);
  if (shift) view.scrollBy(0, shift);
  return shift;
}
