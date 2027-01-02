import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemHistory, movementCanUndo } from "./catalog.ts";
import { countOrder, lineKey, needsCount, nextToCount } from "./count-flow.ts";
import { finishMonthlyCount, recordMonthlyCount, reviewCount, startMonthlyCount } from "./monthly.ts";
import { vendorLines } from "./numbers.ts";
import { sampleStockDocument } from "./sample.ts";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const marlon = { id: "marlon-gray", name: "Marlon Gray", role: "tech" };
const FUSE = "sample-fuse-10a";
const A = `${FUSE}-ref-1`;
const B = `${FUSE}-ref-2`;

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}

function setup(perVendor = true) {
  const sample = sampleStockDocument(1);
  const started = ok(startMonthlyCount({ ...sample, settings: { ...sample.settings, perVendorCounts: perVendor } }, ryan, { title: "January count" }, 10));
  const state = { doc: started.doc, now: 20 };
  const id = started.value.id;
  const session = () => state.doc.countSessions[0];
  const save = (itemId: string, qty: number, lineId?: string, actor = ryan, replace = false) => {
    const result = ok(recordMonthlyCount(state.doc, id, itemId, qty, actor, (state.now += 1), replace, lineId));
    state.doc = result.doc;
    return result.value.line;
  };
  const rest = () => session().lines.filter(needsCount).forEach((line) => save(line.itemId, line.expectedQty, line.lineId));
  return { state, id, session, save, rest };
}

describe("changing a saved count", () => {
  it("replaces the last count without a conflict and logs it", () => {
    const t = setup();
    t.save(FUSE, 2, A);
    const fixed = t.save(FUSE, 3, A);
    assert.equal(fixed.countedQty, 3);
    const [entry] = itemHistory(t.state.doc, FUSE);
    assert.deepEqual([entry.type, entry.actorName, entry.qtyDelta], ["countedit", "Ryan White", 0]);
    assert.equal(entry.reason, "January count (Sample Electric · SMP-FUSE-10): changed 2 to 3");
    assert.equal(movementCanUndo(t.state.doc, entry), false);
    t.save(FUSE, 3, A);
    assert.equal(itemHistory(t.state.doc, FUSE).length, 1);
  });

  it("changes an earlier vendor line and leaves its sibling alone", () => {
    const t = setup();
    t.save(FUSE, 3, A);
    t.save(FUSE, 1, B);
    t.save("sample-obrien-cable", 3);
    t.save(FUSE, 2, B);
    const lines = t.session().lines.filter((line) => line.itemId === FUSE);
    assert.deepEqual(lines.map((line) => line.countedQty), [3, 2]);
    assert.equal(countOrder(t.session().lines).filter((line) => !needsCount(line)).length, 3);
    assert.ok(nextToCount(t.session().lines, [], ryan.id, lineKey(lines[1])));
  });

  it("uses the replaced count at review and finish", () => {
    const t = setup();
    t.save(FUSE, 2, A);
    t.rest();
    t.save(FUSE, 4, A);
    const review = reviewCount(t.state.doc, t.session()).find((row) => row.lineId === A)!;
    assert.deepEqual([review.countedQty, review.difference, review.stockChanged], [4, 1, false]);
    const done = ok(finishMonthlyCount(t.state.doc, t.id, ryan, "f", 500));
    assert.deepEqual(vendorLines(done.doc.items.find((i) => i.id === FUSE)!).map((l) => l.qty), [4, 1]);
    assert.equal(recordMonthlyCount(done.doc, t.id, FUSE, 5, ryan, 600, false, A).ok, false);
  });

  it("works the same with one combined count", () => {
    const t = setup(false);
    t.save(FUSE, 3, undefined, marlon);
    assert.equal(recordMonthlyCount(t.state.doc, t.id, FUSE, 4, ryan, 99).ok, false);
    t.save(FUSE, 4, undefined, ryan, true);
    assert.equal(itemHistory(t.state.doc, FUSE)[0].reason, "January count: changed 3 to 4, first counted by Marlon Gray");
    t.rest();
    assert.equal(ok(finishMonthlyCount(t.state.doc, t.id, ryan, "f", 500)).doc.items.find((i) => i.id === FUSE)!.qtyOnHand, 4);
  });
});
