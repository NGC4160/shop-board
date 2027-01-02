import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemForm, itemPatch } from "../../components/stock/edit-item";
import { countStock, editItem, lowStockRows, receiveStock, undoMovement, useStock as pull } from "./catalog.ts";
import { updateStockSettings } from "./monthly.ts";
import { itemUsage, orderPlan, orderPlanner, orderSettings, roundToPacks, span, suggestedOrderQty, suggestedReorderPoint, usageFor, rateLabel } from "./ordering.ts";
import { sampleStockDocument } from "./sample.ts";
import { MOVEMENT_KEEP, type StockDocument, type StockMovement } from "./schema.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 5, 1);
const S = { leadTimeDays: 7, coverDays: 14 };
const actor = { id: "a", name: "Tester", role: "admin" };
let n = 0;
const use = (qty: number, daysAgo: number, extra: Partial<StockMovement> = {}) =>
  ({ id: `m${(n += 1)}`, itemId: "i", type: "use", qtyDelta: -qty, reason: "Used stock", createdAt: NOW - daysAgo * DAY, ...extra }) as StockMovement;
const item = { id: "i", createdAt: NOW - 200 * DAY };
const stock = (qtyOnHand: number, minOnHand: number | null = 5, minOrderQty: number | null = null) => ({ qtyOnHand, minOnHand, minOrderQty });
const rate = (perDay: number) => usageFor(perDay * 90, NOW - 200 * DAY, NOW);
function ok<T extends { ok: boolean }>(r: T) {
  assert.ok(r.ok, JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
}

describe("usage", () => {
  it("averages the last 90 days", () => {
    const usage = itemUsage(item, [use(30, 1), use(60, 89), use(500, 91), use(9, 2, { itemId: "other" })], NOW);
    assert.deepEqual([usage.used, usage.dailyUse], [90, 1]);
  });

  it("ignores undone uses, counts, and receives", () => {
    const gone = use(50, 3);
    const rows = [use(9, 5), gone, use(0, 2, { type: "undo", qtyDelta: 50, reason: `Undid use ${gone.id}` }), use(40, 4, { type: "count", reason: "Count correction" }), use(0, 4, { type: "receive", qtyDelta: 20 })];
    assert.equal(itemUsage(item, rows, NOW).used, 9);
  });

  it("averages over the days an item has existed", () => {
    assert.equal(itemUsage({ id: "i", createdAt: NOW - 45 * DAY }, [use(45, 10)], NOW).dailyUse, 1);
    assert.equal(itemUsage({ id: "i", createdAt: NOW }, [], NOW).dailyUse, 0);
  });

  it("spreads a one-off spike over the window and forgets old ones", () => {
    const steady = Array.from({ length: 9 }, (_, i) => use(5, i * 10 + 1));
    assert.equal(itemUsage(item, steady, NOW).dailyUse, 0.5);
    assert.equal(itemUsage(item, [...steady, use(90, 20)], NOW).dailyUse, 1.5);
    assert.equal(itemUsage(item, [...steady, use(90, 120)], NOW).dailyUse, 0.5);
  });
});

describe("order plan", () => {
  it("covers lead time plus cover days", () => {
    const plan = orderPlan(stock(2, 3), rate(3 / 7), S);
    assert.deepEqual([plan.basis, plan.target, plan.qty], ["usage", 9, 7]);
    assert.equal(plan.why, "Uses about 3 a week. Lead time 7 days. Order 7 to cover 3 weeks.");
  });

  it("never targets less than the reorder point", () => {
    const plan = orderPlan(stock(4, 10), rate(0.1), S);
    assert.deepEqual([plan.target, plan.qty], [10, 6]);
    assert.match(plan.why, /Order 6 to get back to the reorder point of 10\./);
  });

  it("uses the item's own lead time and the shop's cover", () => {
    assert.equal(orderPlan({ ...stock(0), leadTimeDays: 14 }, rate(1), S).target, 28);
    assert.equal(orderPlan({ ...stock(0), leadTimeDays: 0 }, rate(1), { leadTimeDays: 7, coverDays: 10 }).target, 10);
    assert.deepEqual(orderSettings({}), S);
  });

  it("prefers a manual Order up to, even without history", () => {
    const plan = orderPlan({ ...stock(3, 5, 4), orderUpTo: 12 }, usageFor(0, NOW, NOW), S);
    assert.deepEqual([plan.basis, plan.qty], ["manual", 12]);
    assert.equal(plan.why, "Order 12 to get back up to 12, the level set for this item. Rounded up to packs of 4.");
    assert.equal(orderPlan({ ...stock(5), orderUpTo: 5 }, rate(1), S).qty, 0);
  });

  it("rounds up to whole packs", () => {
    assert.deepEqual([roundToPacks(0, 5), roundToPacks(1, 5), roundToPacks(10, 5), roundToPacks(11, 5), roundToPacks(2.5, null), roundToPacks(0.3, 0.1)], [0, 5, 10, 15, 3, 0.3]);
    assert.equal(orderPlan(stock(2, 5, 6), rate(1), S).qty, 24);
  });

  it("suggests nothing when stock is not low", () => {
    for (const usage of [rate(5), usageFor(0, NOW, NOW)]) assert.equal(orderPlan(stock(50), usage, S).qty, 0);
    assert.equal(orderPlan({ ...stock(50), orderUpTo: 100 }, rate(5), S).qty, 0);
  });

  it("falls back with no history, little history, or no use", () => {
    const low = stock(2, 6, 10);
    const none = orderPlan(low, usageFor(0, NOW, NOW), S);
    assert.deepEqual([none.basis, none.qty, none.suggestedReorderAt], ["new", suggestedOrderQty(low), null]);
    assert.equal(none.why, "Less than 30 days of history. Order 10 to get back to the reorder point of 6.");
    assert.equal(orderPlan(low, usageFor(20, NOW - 29 * DAY, NOW), S).basis, "new");
    assert.equal(orderPlan(low, usageFor(20, NOW - 30 * DAY, NOW), S).basis, "usage");
    const idle = orderPlan(low, usageFor(0, NOW - 300 * DAY, NOW), S);
    assert.deepEqual([idle.basis, idle.qty], ["unused", 10]);
    assert.match(idle.why, /^None used in the last 90 days\./);
    assert.match(orderPlan(stock(6, 6), usageFor(0, NOW, NOW), S).why, /Set a reorder point/);
  });

  it("suggests a reorder point with a safety margin", () => {
    assert.equal(suggestedReorderPoint(rate(4 / 7), 7), 6);
    assert.equal(suggestedReorderPoint(rate(0.01), 7), 2);
    assert.equal(suggestedReorderPoint(usageFor(0, 0, NOW), 7), null);
  });

  it("speaks plainly", () => {
    assert.deepEqual([rateLabel(2), rateLabel(0.5), rateLabel(0.05), rateLabel(0.01)], ["about 2 a day", "about 3.5 a week", "about 1.5 a month", "less than 1 a month"]);
    assert.deepEqual([span(7), span(21), span(10), span(1)], ["1 week", "3 weeks", "10 days", "1 day"]);
  });
});

describe("ordering in the catalog", () => {
  const FUSE = "sample-fuse-10a";
  const [A, B] = [`${FUSE}-ref-1`, `${FUSE}-ref-2`];
  function history(): StockDocument {
    let doc = sampleStockDocument(NOW - 120 * DAY);
    doc = ok(receiveStock(doc, FUSE, 30, "", actor, "1", NOW - 80 * DAY, A)).doc;
    doc = ok(receiveStock(doc, FUSE, 30, "", actor, "2", NOW - 80 * DAY, B)).doc;
    doc = ok(pull(doc, FUSE, 30, "", "", actor, "3", NOW - 40 * DAY, A)).doc;
    doc = ok(pull(doc, FUSE, 30, "", "", actor, "4", NOW - 10 * DAY, B)).doc;
    const oops = ok(pull(doc, FUSE, 2, "", "", actor, "5", NOW - 5 * DAY, A));
    doc = ok(undoMovement(oops.doc, oops.value.movement.id, actor, "6", NOW - 4 * DAY)).doc;
    return ok(countStock(doc, FUSE, 2, "Count correction", actor, "7", NOW - 2 * DAY, A)).doc;
  }

  it("combines vendor lines", () => {
    const row = lowStockRows(history(), "all", NOW).find((r) => r.item.id === FUSE)!;
    // 60 used in 90 days → 14 for 21 days, 3 on hand, packs of 10.
    assert.equal(row.suggestedOrderQty, 20);
    assert.match(row.why, /Uses about 4\.7 a week/);
  });

  it("saves item and shop settings", () => {
    let doc = ok(editItem(history(), FUSE, { leadTimeDays: 30, orderUpTo: 40 }, actor, "e", NOW)).doc;
    assert.match(doc.movements.at(-1)!.reason, /Lead time blank → 30, Order up to blank → 40/);
    assert.equal(orderPlanner(doc, NOW)(doc.items[0]).target, 40);
    doc = ok(editItem(doc, FUSE, { orderUpTo: null }, actor, "e", NOW)).doc;
    doc = ok(updateStockSettings(doc, { coverDays: 15, leadTimeDays: 3 })).doc;
    assert.equal(orderPlanner(doc, NOW)(doc.items[0]).target, 30);
    for (const bad of [-1, 1.5, 400, "7"]) {
      assert.equal(updateStockSettings(doc, { coverDays: bad }).ok, false);
      assert.equal(editItem(doc, FUSE, { leadTimeDays: bad }, actor, "e").ok, false);
    }
    assert.equal(editItem(doc, FUSE, { orderUpTo: -2 }, actor, "e").ok, false);
    const form = itemForm(doc.items[0]);
    assert.deepEqual(itemPatch(form, { ...form, leadTime: "", orderUpTo: "8" }), { ok: true, patch: { leadTimeDays: null, orderUpTo: 8 } });
    assert.equal(itemPatch(form, { ...form, leadTime: "x" }).ok, false);
  });

  it("does not count trimmed history as idle time", () => {
    const doc = sampleStockDocument(NOW - 300 * DAY);
    const rows = Array.from({ length: MOVEMENT_KEEP }, () => use(1, 45, { itemId: "x" }));
    rows[0] = use(45, 45, { itemId: FUSE });
    assert.equal(orderPlanner({ ...doc, movements: rows }, NOW)(doc.items[0]).target, 21);
  });
});
