import { MOVEMENT_KEEP, type StockDocument, type StockItem, type StockMovement, type StockSettings } from "@/lib/stock/schema";

/** How much to order, from recent use. Pure and safe in the browser. */

const DAY = 86_400_000;
export const USAGE_DAYS = 90;
export const MIN_HISTORY_DAYS = 30;
export const DEFAULT_LEAD_DAYS = 7;
export const DEFAULT_COVER_DAYS = 14;
export const MAX_DAYS = 365;

type Stocked = Pick<StockItem, "qtyOnHand" | "minOnHand" | "minOrderQty"> & { deletedAt?: number | null; leadTimeDays?: number | null; orderUpTo?: number | null };

export function isLowStock(item: Pick<StockItem, "qtyOnHand" | "minOnHand"> & { deletedAt?: number | null }): boolean {
  if (item.deletedAt != null) return false;
  if (item.qtyOnHand <= 0) return true;
  if (item.minOnHand == null) return false;
  return item.qtyOnHand <= item.minOnHand;
}

/** The basic rule: order enough to get back to the reorder point, at least the minimum order. */
export function suggestedOrderQty(item: Pick<StockItem, "qtyOnHand" | "minOnHand" | "minOrderQty">): number {
  const floor = item.minOnHand ?? 0;
  const deficit = Math.max(0, floor - item.qtyOnHand);
  const minOrder = item.minOrderQty ?? 0;
  if (item.qtyOnHand <= 0 && floor <= 0 && minOrder <= 0) return 1;
  if (deficit <= 0 && item.qtyOnHand > floor) return 0;
  if (minOrder > 0) {
    if (deficit <= 0) return minOrder;
    return Math.ceil(deficit / minOrder) * minOrder;
  }
  return deficit > 0 ? deficit : 0;
}

// Guards against 2.0000000001 becoming 3.
const up = (value: number) => Math.ceil(Math.round(value * 1e6) / 1e6);

/** Rounds up to whole packs, or whole units without a pack size. */
export function roundToPacks(need: number, pack: number | null | undefined): number {
  if (need <= 0) return 0;
  return pack && pack > 0 ? Math.round(up(need / pack) * pack * 1000) / 1000 : up(need);
}

export type OrderSettings = { leadTimeDays: number; coverDays: number };

export function orderSettings(settings: Partial<StockSettings> | undefined): OrderSettings {
  return { leadTimeDays: settings?.leadTimeDays ?? DEFAULT_LEAD_DAYS, coverDays: settings?.coverDays ?? DEFAULT_COVER_DAYS };
}

export const isDays = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_DAYS;

export type Usage = { used: number; historyDays: number; dailyUse: number };

type UseRow = Pick<StockMovement, "id" | "itemId" | "type" | "qtyDelta" | "reason" | "createdAt">;

/** Total used per item in the last 90 days. Only Use entries count, and undone ones do not. */
export function recentUse(movements: readonly UseRow[], now: number): Map<string, number> {
  const since = now - USAGE_DAYS * DAY;
  const undone = new Set<string>();
  for (const row of movements) if (row.type === "undo" && row.createdAt >= since) undone.add(row.reason.split(" ").pop() ?? "");
  const used = new Map<string, number>();
  for (const row of movements) {
    if (row.type !== "use" || row.createdAt < since || row.createdAt > now || undone.has(row.id)) continue;
    used.set(row.itemId, (used.get(row.itemId) ?? 0) + Math.abs(row.qtyDelta));
  }
  return used;
}

export function usageFor(used: number, since: number, now: number): Usage {
  const historyDays = Math.max(0, (now - since) / DAY);
  const days = Math.min(USAGE_DAYS, historyDays);
  return { used, historyDays, dailyUse: days > 0 ? used / days : 0 };
}

export function itemUsage(item: Pick<StockItem, "id" | "createdAt">, movements: readonly UseRow[], now: number): Usage {
  return usageFor(recentUse(movements.filter((row) => row.itemId === item.id), now).get(item.id) ?? 0, item.createdAt, now);
}

const hasEnough = (usage: Usage) => usage.historyDays >= MIN_HISTORY_DAYS && usage.used > 0;

/** Use during the lead time plus half as much again for safety, at least 1. */
export function suggestedReorderPoint(usage: Usage, leadTimeDays: number): number | null {
  if (!hasEnough(usage)) return null;
  const during = usage.dailyUse * leadTimeDays;
  return up(during) + Math.max(1, up(during / 2));
}

export type OrderPlan = {
  qty: number;
  basis: "manual" | "usage" | "new" | "unused";
  target: number;
  why: string;
  suggestedReorderAt: number | null;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const about = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);

export function rateLabel(dailyUse: number): string {
  if (dailyUse >= 1) return `about ${about(dailyUse)} a day`;
  if (dailyUse * 7 >= 1) return `about ${about(dailyUse * 7)} a week`;
  if (dailyUse * 30 >= 1) return `about ${about(dailyUse * 30)} a month`;
  return "less than 1 a month";
}

export function span(days: number): string {
  return days >= 7 && days % 7 === 0 ? plural(days / 7, "week") : plural(days, "day");
}

export function orderPlan(item: Stocked, usage: Usage, settings: OrderSettings): OrderPlan {
  const lead = item.leadTimeDays ?? settings.leadTimeDays;
  const suggestedReorderAt = suggestedReorderPoint(usage, lead);
  const low = isLowStock(item);
  const pack = item.minOrderQty ?? 0;
  const size = (target: number) => (low ? roundToPacks(Math.max(0, target - item.qtyOnHand), pack) : 0);
  const packs = (target: number) => (pack > 0 && target - item.qtyOnHand > 0 && (target - item.qtyOnHand) % pack !== 0 ? ` Rounded up to packs of ${pack}.` : "");

  if (item.orderUpTo != null) {
    const qty = size(item.orderUpTo);
    const why = !low ? "" : qty > 0 ? `Order ${qty} to get back up to ${item.orderUpTo}, the level set for this item.${packs(item.orderUpTo)}` : `Already at ${item.orderUpTo}, the level set for this item.`;
    return { qty, basis: "manual", target: item.orderUpTo, why, suggestedReorderAt };
  }

  const floor = item.minOnHand ?? 0;
  if (!hasEnough(usage)) {
    const qty = low ? suggestedOrderQty(item) : 0;
    const fresh = usage.historyDays < MIN_HISTORY_DAYS;
    const cause = fresh ? `Less than ${MIN_HISTORY_DAYS} days of history.` : `None used in the last ${Math.min(USAGE_DAYS, Math.floor(usage.historyDays))} days.`;
    const action = qty <= 0 ? "Set a reorder point to get a suggestion." : floor > 0 ? `Order ${qty} to get back to the reorder point of ${floor}.` : `Order ${qty}.`;
    return { qty, basis: fresh ? "new" : "unused", target: floor, why: low ? `${cause} ${action}` : "", suggestedReorderAt };
  }

  const days = lead + settings.coverDays;
  const demand = up(usage.dailyUse * days);
  const target = Math.max(floor, demand);
  const qty = size(target);
  const facts = `Uses ${rateLabel(usage.dailyUse)}. Lead time ${plural(lead, "day")}.`;
  const action = qty <= 0 ? "Enough on hand for now." : demand >= floor ? `Order ${qty} to cover ${span(days)}.${packs(target)}` : `Order ${qty} to get back to the reorder point of ${floor}.${packs(target)}`;
  return { qty, basis: "usage", target, why: low ? `${facts} ${action}` : facts, suggestedReorderAt };
}

/** Plans for any item in a document, reading history once. */
export function orderPlanner(doc: Pick<StockDocument, "movements" | "settings">, now = Date.now()) {
  const settings = orderSettings(doc.settings);
  let used: Map<string, number> | null = null;
  // Once old history is trimmed, nothing before the oldest entry is known.
  const trimmed = doc.movements.length >= MOVEMENT_KEEP ? doc.movements[0]!.createdAt : -Infinity;
  return (item: StockItem): OrderPlan => {
    used ??= recentUse(doc.movements, now);
    return orderPlan(item, usageFor(used.get(item.id) ?? 0, Math.max(item.createdAt ?? now, trimmed), now), settings);
  };
}
