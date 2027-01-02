import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { anchorShift, countOrder, focusInPlace, minimalScroll, nextToCount, tallestLines, visibleSpan, type FlowLine } from "./count-flow.ts";
import { presentSession, recordMonthlyCount, startMonthlyCount } from "./monthly.ts";
import { testStockDocument } from "../supabase/seed.ts";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const line = (itemId: string, extra: Partial<FlowLine> = {}): FlowLine & { partNumber: string } => ({
  itemId, kind: "part", name: itemId, location: "A", partNumber: "", countedQty: null, recountNeeded: false, skipped: false, ...extra,
});

describe("monthly count order", () => {
  it("stays the same through a whole count, recounts included", () => {
    const started = startMonthlyCount(testStockDocument(1), ryan, {}, 10);
    assert.ok(started.ok);
    let doc = started.doc;
    const ids = (lines: FlowLine[]) => countOrder(lines).map((row) => row.itemId);
    const order = ids(started.value.lines);
    let lines = started.value.lines;
    for (const [index, row] of countOrder(lines).entries()) {
      const saved = recordMonthlyCount(doc, started.value.id, row.itemId, index % 2 ? 500 : row.expectedQty, ryan, 20 + index);
      assert.ok(saved.ok);
      doc = saved.doc;
      lines = saved.value.session.lines;
      assert.deepEqual(ids([...presentSession(saved.value.session, "admin", false).lines].reverse()), order);
    }
    assert.ok(lines.some((row) => row.recountNeeded));
  });

  it("orders parts before supplies and shelves numerically", () => {
    const rows = [line("s", { kind: "supply" }), line("b", { location: "Bin 10" }), line("a", { location: "Bin 9" }), line("x", { skipped: true })];
    assert.deepEqual(countOrder(rows).map((row) => row.itemId), ["a", "b", "s"]);
  });

  it("moves forward from the current item and wraps around", () => {
    const rows = [line("a"), line("b", { countedQty: 1, recountNeeded: true }), line("c"), line("d", { countedQty: 2 }), line("e")];
    assert.equal(nextToCount(rows, [], "me")?.itemId, "b");
    assert.equal(nextToCount(rows, [], "me", "c")?.itemId, "e");
    assert.equal(nextToCount(rows, [], "me", "e")?.itemId, "a");
    assert.equal(nextToCount([line("a", { countedQty: 1 })], [], "me", "a"), null);
  });

  it("passes over shelves claimed by someone else", () => {
    const rows = [line("a"), line("b", { location: "B" })];
    assert.equal(nextToCount(rows, [{ location: "A", actorId: "other" }], "me")?.itemId, "b");
    assert.equal(nextToCount(rows, [{ location: "A", actorId: "me" }], "me")?.itemId, "a");
  });

  it("reserves room for the longest names", () => {
    const rows = [line("a"), line("a much longer item name"), line("c")];
    assert.equal(tallestLines(rows)[0].itemId, "a much longer item name");
  });
});

describe("monthly count scrolling", () => {
  function page(top: number, options: { keyboard?: { offsetTop: number; height: number }; selectDrift?: number } = {}) {
    let y = 0;
    const calls: unknown[] = [];
    const view = {
      innerHeight: 800,
      visualViewport: options.keyboard ?? null,
      scrollBy: (_x: number, dy: number) => {
        y += dy;
        calls.push(dy);
      },
    };
    const field = {
      focus: (opts?: FocusOptions) => void calls.push(opts),
      select: () => void (y += options.selectDrift ?? 0),
      getBoundingClientRect: () => ({ top: top - y, bottom: top + 56 - y }),
    };
    return { view, field, calls, scrolled: () => y };
  }

  it("does not scroll when the field is visible", () => {
    const p = page(300);
    assert.equal(focusInPlace(p.field, p.view), 0);
    assert.deepEqual(p.calls, [{ preventScroll: true }]);
  });

  it("leaves focus alone when the field already has it", () => {
    const p = page(300);
    focusInPlace(p.field, p.view, p.field);
    assert.deepEqual(p.calls, []);
  });

  it("undoes a jump caused by selecting the text", () => {
    const p = page(300, { selectDrift: 120 });
    focusInPlace(p.field, p.view);
    assert.equal(p.scrolled(), 0);
  });

  it("scrolls only as far as needed when the field is offscreen", () => {
    const below = page(900);
    assert.equal(focusInPlace(below.field, below.view), 168);
    const above = page(-200);
    assert.equal(focusInPlace(above.field, above.view), -212);
    const withHeading = page(-200);
    assert.equal(focusInPlace(withHeading.field, withHeading.view, null, { getBoundingClientRect: () => ({ top: -300, bottom: 0 }) }), -312);
  });

  it("respects an open keyboard", () => {
    const keyboard = { offsetTop: 100, height: 400 };
    assert.deepEqual(visibleSpan({ innerHeight: 800, visualViewport: keyboard, scrollBy: () => {} }), { top: 100, bottom: 500 });
    const covered = page(600, { keyboard });
    assert.equal(focusInPlace(covered.field, covered.view), 168);
    const clear = page(300, { keyboard });
    assert.equal(focusInPlace(clear.field, clear.view), 0);
  });

  it("computes anchor corrections", () => {
    assert.equal(anchorShift(200, 260), 60);
    assert.equal(anchorShift(200, 200.2), 0);
    assert.equal(minimalScroll({ top: 0, bottom: 800 }, { top: 0, bottom: 800 }), 0);
  });

  it("never scrolls or inserts banners above the card in the screen code", () => {
    const screen = readFileSync("components/stock/monthly-session.tsx", "utf8") + readFileSync("components/stock/count-card.tsx", "utf8");
    assert.doesNotMatch(screen, /scrollIntoView|scrollTo\(|\.focus\(|autoFocus/);
    assert.match(screen, /!counting && error/);
    assert.match(screen, /!counting && message/);
  });
});
