import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import * as countApi from "../../app/api/stock/count/[id]/route.ts";
import * as countsApi from "../../app/api/stock/count/route.ts";
import * as receiveApi from "../../app/api/stock/items/[id]/receive/route.ts";
import * as itemApi from "../../app/api/stock/items/[id]/route.ts";
import * as useApi from "../../app/api/stock/items/[id]/use/route.ts";
import * as lowApi from "../../app/api/stock/low/route.ts";
import * as scanApi from "../../app/api/stock/scan/route.ts";
import * as settingsApi from "../../app/api/stock/settings/route.ts";
import { DOC_KEYS, openTarget, storedDoc } from "../supabase/cli.ts";
import { setSupabaseFetchForTests, type SupabaseStore } from "../supabase/client.ts";
import { testStockDocument } from "../supabase/seed.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { fakeSupabase, liveEnv, raceOnce, type FakeSupabase } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { addCrossRef, countStock, createItemWithCount, lastReceivedLines, lowStockRows, receiveStock, removeCrossRef, undoMovement, useStock } from "./catalog.ts";
import { countOrder, itemTotal, lineKey, nextToCount } from "./count-flow.ts";
import { commitImport, parseInventoryCsv } from "./import.ts";
import { migrateStockDocument, rollbackStockDocument } from "./migrations.ts";
import { countLineKey, finishMonthlyCount, markCountRecount, presentSession, recordMonthlyCount, reviewCount, startMonthlyCount, updateStockSettings } from "./monthly.ts";
import { lineLabel, preselectLine, scannedLine, vendorLines } from "./numbers.ts";
import { projectOnHand } from "./offline-queue.ts";
import { presentItem } from "./present.ts";
import { sampleStockDocument } from "./sample.ts";
import { emptyStockDocument, type StockDocument } from "./schema.ts";
import { resetStockStoreForTests } from "./store.ts";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const FUSE = "sample-fuse-10a";
const A = `${FUSE}-ref-1`;
const B = `${FUSE}-ref-2`;

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
const item = (doc: StockDocument, id = FUSE) => doc.items.find((row) => row.id === id)!;
const qtys = (doc: StockDocument, id = FUSE) => vendorLines(item(doc, id)).map((line) => line.qty);

function assertBalanced(doc: StockDocument) {
  for (const row of doc.items) {
    const lines = vendorLines(row);
    assert.ok(lines.length > 0, row.id);
    assert.ok(lines.every((line) => line.qty >= 0), row.id);
    assert.equal(row.qtyOnHand, lines.reduce((sum, line) => sum + line.qty, 0), row.id);
  }
}

describe("vendor line quantities", () => {
  it("start balanced in sample and TEST data", () => {
    assertBalanced(sampleStockDocument(1));
    assertBalanced(testStockDocument(1));
    assert.deepEqual(qtys(sampleStockDocument(1)), [3, 1]);
  });

  it("stay balanced through any mix of changes", () => {
    let doc = sampleStockDocument(1);
    let seed = 7;
    const rand = (n: number) => ((seed = (seed * 48271) % 2147483647), seed % n);
    for (let i = 0; i < 300; i += 1) {
      const target = doc.items[rand(doc.items.length)]!;
      const lines = vendorLines(target);
      const line = rand(4) === 0 ? undefined : lines[rand(lines.length)]!.id;
      const now = 100 + i;
      const op = rand(7);
      const last = doc.movements.at(-1);
      const result =
        op === 0 ? receiveStock(doc, target.id, 1 + rand(5), "", ryan, `k${i}`, now, line)
        : op === 1 ? useStock(doc, target.id, 1 + rand(5), "", "", ryan, `k${i}`, now, line)
        : op === 2 ? countStock(doc, target.id, rand(9), "", ryan, `k${i}`, now, line)
        : op === 3 ? addCrossRef(doc, target.id, { vendor: "V", partNumber: `N-${i}` }, ryan, `k${i}`, now)
        : op === 4 ? removeCrossRef(doc, target.id, lines[rand(lines.length)]!.id, ryan, `k${i}`, now)
        : op === 5 && last ? undoMovement(doc, last.id, ryan, `k${i}`, now)
        : receiveStock(doc, target.id, 2, "", ryan, `k${i}`, now);
      if (!result.ok) continue;
      doc = result.doc;
      assertBalanced(doc);
      const move = doc.movements.at(-1)!;
      if (move.lineChanges) assert.equal(move.lineChanges.reduce((sum, c) => sum + c.after - c.before, 0), move.qtyDelta);
    }
    assert.ok(doc.movements.length > 100);
  });

  it("records the line on each movement and undoes onto the same line", () => {
    const got = ok(receiveStock(sampleStockDocument(1), FUSE, 5, "", ryan, "a", 10, B));
    assert.deepEqual(qtys(got.doc), [3, 6]);
    assert.deepEqual([got.value.movement.qtyBefore, got.value.movement.qtyAfter], [4, 9]);
    assert.deepEqual(got.value.movement.lineChanges, [{ lineId: B, label: "Example Parts Co · EX-4410", before: 1, after: 6 }]);
    const short = useStock(got.doc, FUSE, 4, "", "", ryan, "b", 11, A);
    assert.deepEqual(short, { ok: false, error: "Not enough on hand. 3 on the shelf for this vendor.", status: 400 });
    assert.deepEqual(qtys(ok(undoMovement(got.doc, got.value.movement.id, ryan, "c", 12)).doc), [3, 1]);
    assert.deepEqual(qtys(ok(countStock(got.doc, FUSE, 0, "", ryan, "d", 13, A)).doc), [0, 6]);
    assert.equal(receiveStock(got.doc, FUSE, 1, "", ryan, "e", 14, "nope").ok, false);
  });

  it("spreads a combined change over the lines", () => {
    const used = ok(useStock(sampleStockDocument(1), FUSE, 4, "", "", ryan, "a", 10));
    assert.deepEqual(qtys(used.doc), [0, 0]);
    assert.equal(used.value.movement.lineChanges?.length, 2);
    assert.deepEqual(qtys(ok(undoMovement(used.doc, used.value.movement.id, ryan, "b", 11)).doc), [3, 1]);
  });

  it("puts a starting count on the vendor line from the form", () => {
    const make = (extra: object) => ok(createItemWithCount(emptyStockDocument(1), { name: "X", startingCount: 6, ...extra }, ryan, "k", 5)).value;
    const show = (made: ReturnType<typeof make>) => vendorLines(made).map((line) => [lineLabel(line), line.qty]);
    assert.deepEqual(show(make({ vendor: "Acme", partNumber: "P1" })), [["Acme · P1", 6]]);
    assert.deepEqual(show(make({ vendor: "Acme" })), [["Acme", 6]]);
    assert.deepEqual(show(make({})), [["No vendor listed", 6]]);
  });

  it("moves stock when lines are added or removed", () => {
    const removed = ok(removeCrossRef(sampleStockDocument(1), FUSE, A, ryan, "a", 10)).doc;
    assert.deepEqual(qtys(removed), [4]);
    const none = ok(removeCrossRef(removed, FUSE, B, ryan, "b", 11)).doc;
    assert.deepEqual(vendorLines(item(none)).map((l) => [lineLabel(l), l.qty]), [["No vendor listed", 4]]);
    const back = ok(addCrossRef(none, FUSE, { vendor: "New", partNumber: "N1" }, ryan, "c", 12)).doc;
    assert.deepEqual(vendorLines(item(back)).map((l) => [lineLabel(l), l.qty]), [["New · N1", 4]]);
  });

  it("keeps imports balanced", () => {
    const parsed = ok(parseInventoryCsv("Location,Item Description,New Count,Part Number\nA,Fuse,1,EX-4410\nB,New,3,\n", "part")).parsed;
    assertBalanced(ok(commitImport(sampleStockDocument(1), parsed.rows, ryan, "i", 9)).doc);
  });

  it("judges low stock on the total and names the last vendor received from", () => {
    let doc = ok(receiveStock(sampleStockDocument(1), FUSE, 1, "", ryan, "a", 10, B)).doc;
    assert.ok(lowStockRows(doc).some((row) => row.item.id === FUSE));
    assert.equal(lastReceivedLines(doc).get(FUSE)?.vendor, "Example Parts Co");
    const more = ok(receiveStock(doc, FUSE, 5, "", ryan, "b", 11, A));
    assert.ok(!lowStockRows(more.doc).some((row) => row.item.id === FUSE));
    doc = ok(undoMovement(more.doc, more.value.movement.id, ryan, "c", 12)).doc;
    assert.equal(lastReceivedLines(doc).get(FUSE)?.vendor, "Example Parts Co");
  });

  it("projects waiting saves per line", () => {
    const waiting = [{ id: "w", url: `/api/stock/items/${FUSE}/count`, body: { counted: 5, lineId: B } }];
    const out = projectOnHand({ itemId: FUSE, qty: 4, revision: 1, appliedKeys: [], sent: [], waiting, lines: [{ id: A, qty: 3 }, { id: B, qty: 1 }] });
    assert.equal(out.qty, 8);
    assert.deepEqual(out.lines, { [A]: 3, [B]: 5 });
  });
});

describe("migration to vendor lines", () => {
  it("moves on-hand to the first line and leaves history alone", () => {
    const v4 = ok(receiveStock(sampleStockDocument(1), FUSE, 1, "", ryan, "a", 10)).doc;
    const v3 = {
      ...v4,
      version: 3,
      settings: { blindCount: true, recountAbsDiff: 3, recountPctDiff: 0.25 },
      movements: v4.movements.map(({ lineChanges: _l, ...m }) => (void _l, m)),
      items: v4.items.map((row) => ({ ...row, crossRefs: row.crossRefs.filter((r) => !r.isDefault).map(({ qty: _q, ...r }) => (void _q, r)) })),
    };
    const { doc, applied } = ok(migrateStockDocument(v3));
    assert.deepEqual(applied, ["per-vendor-counts"]);
    assert.deepEqual(qtys(doc), [5, 0]);
    assert.deepEqual(vendorLines(item(doc, "sample-shop-towels")).map((l) => [lineLabel(l), l.qty]), [["No vendor listed", 2]]);
    assert.deepEqual(doc.movements, v3.movements);
    assert.equal(doc.settings.perVendorCounts, true);
    assertBalanced(doc);
    assert.deepEqual(qtys(ok(undoMovement(doc, doc.movements[0].id, ryan, "u", 20)).doc), [4, 0]);
    const down = ok(rollbackStockDocument(doc, 3)).doc;
    assert.equal(item(down, "sample-shop-towels").crossRefs.length, 0);
    assertBalanced(ok(migrateStockDocument(down)).doc);
  });
});

describe("choosing a line", () => {
  const lines = vendorLines(item(sampleStockDocument(1)));
  it("preselects a scanned vendor number or the only line", () => {
    assert.equal(scannedLine(lines, "ex-4410"), B);
    assert.equal(scannedLine(lines, "NGC-P-00001"), null);
    assert.equal(preselectLine(lines, B), B);
    assert.equal(preselectLine(lines, null), null);
    assert.equal(preselectLine(lines, "gone"), null);
    assert.equal(preselectLine([lines[0]], null), A);
  });
});

describe("monthly count per vendor line", () => {
  function counted(overrides: Record<string, number> = {}) {
    const started = ok(startMonthlyCount(sampleStockDocument(1), ryan, {}, 10));
    let doc = started.doc;
    for (const line of started.value.lines) doc = ok(recordMonthlyCount(doc, started.value.id, line.itemId, overrides[line.lineId!] ?? line.expectedQty, ryan, 20, false, line.lineId)).doc;
    return { doc, id: started.value.id, session: started.value };
  }

  it("counts each line blind and in a stable order", () => {
    const started = ok(startMonthlyCount(sampleStockDocument(1), ryan, {}, 10));
    const shown = presentSession(started.value, "tech", false).lines;
    assert.equal(shown.length, 8);
    assert.ok(shown.every((line) => line.expectedQty === null));
    const order = countOrder(shown).map(lineKey);
    assert.deepEqual(order.slice(0, 2), [`${FUSE}~${A}`, `${FUSE}~${B}`]);
    assert.deepEqual(shown.map(lineKey), shown.map(countLineKey));
    assert.equal(lineKey(nextToCount(shown, [], "me", order[0])!), order[1]);
    const one = ok(recordMonthlyCount(started.doc, started.value.id, FUSE, 3, ryan, 20, false, A)).value.session;
    assert.deepEqual(countOrder(one.lines).map(lineKey), order);
    assert.deepEqual(itemTotal(one.lines, FUSE), { total: null, count: 2, done: 1 });
    const two = ok(recordMonthlyCount(started.doc, started.value.id, FUSE, 9, ryan, 20, false, B)).value.line;
    assert.equal(two.recountNeeded, true);
  });

  it("reviews per line and applies once", () => {
    const { doc: base, id } = counted({ [A]: 2, [B]: 2 });
    const doc = ok(receiveStock(base, FUSE, 4, "", ryan, "r", 30, B)).doc;
    const review = reviewCount(doc, doc.countSessions[0]).filter((row) => row.itemId === FUSE);
    assert.deepEqual(review.map((r) => [r.lineId, r.currentQty, r.adjustedQty, r.difference, r.stockChanged]), [[A, 3, 2, -1, false], [B, 5, 6, 1, true]]);
    const done = ok(finishMonthlyCount(doc, id, ryan, "f", 40));
    assert.deepEqual(qtys(done.doc), [2, 6]);
    assertBalanced(done.doc);
    assert.equal(done.doc.movements.filter((m) => m.idempotencyKey === `f:${FUSE}`).length, 1);
    const snap = done.value.snapshot.lines.find((l) => l.itemId === FUSE)!;
    assert.deepEqual([snap.expectedQty, snap.countedQty, snap.finalQty, snap.difference], [4, 4, 8, 0]);
    assert.deepEqual(snap.vendorLines!.map((l) => [l.countedQty, l.finalQty, l.difference]), [[2, 2, -1], [2, 6, 1]]);
  });

  it("recounts one line and protects lines in an open count", () => {
    const { doc, id } = counted();
    const again = ok(markCountRecount(doc, id, FUSE, 30, B)).value;
    assert.deepEqual(again.lines.filter((l) => l.recountNeeded).map((l) => l.lineId), [B]);
    assert.equal(removeCrossRef(doc, FUSE, A, ryan, "x").ok, false);
    const added = ok(addCrossRef(doc, "sample-shop-towels", { partNumber: "T1" }, ryan, "y", 30)).doc;
    assertBalanced(ok(finishMonthlyCount(added, id, ryan, "f", 40)).doc);
  });

  it("switches back to one combined count and keeps line data", () => {
    const off = ok(updateStockSettings(sampleStockDocument(1), { perVendorCounts: false })).doc;
    assert.equal(ok(startMonthlyCount(off, ryan, {}, 10)).value.lines.length, 6);
    assert.deepEqual(presentItem(item(off), "admin", false).lines, []);
    const on = ok(updateStockSettings(off, { perVendorCounts: true })).doc;
    assert.deepEqual(qtys(on), [3, 1]);
  });
});

describe("vendor lines over the API", () => {
  let fake: FakeSupabase;
  let store: SupabaseStore;
  let restore = () => {};
  const req = (url: string, body?: unknown, method = body ? "POST" : "GET") =>
    new Request(`http://localhost${url}`, {
      method,
      headers: { cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession("ryan-white"))}`, "idempotency-key": Math.random().toString(36) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const ctx = { params: Promise.resolve({ id: FUSE }) };
  const stored = async () => storedDoc(await store.read(DOC_KEYS.stock)) as unknown as StockDocument;

  before(async () => {
    fake = await fakeSupabase();
    setSupabaseFetchForTests(fake.fetcher);
    restore = useEnv({ ...liveEnv, TECH_APP_SESSION_SECRET: "s" });
  });
  after(async () => {
    restore();
    setSupabaseFetchForTests(null);
    await fake.close();
  });
  beforeEach(async () => {
    await fake.reset();
    resetStockStoreForTests();
    store = await openTarget("live", liveEnv);
    await store.write(DOC_KEYS.stock, sampleStockDocument(1), null);
  });

  it("keeps both of two racing changes", async () => {
    const rival = ok(receiveStock(sampleStockDocument(1), FUSE, 10, "", ryan, "rival", 5, A)).doc;
    raceOnce(fake, () => rival);
    const quiet = console.error;
    console.error = () => undefined;
    try {
      const results = await Promise.all([
        receiveApi.POST(req("/x", { qty: 2, lineId: B }), ctx),
        useApi.POST(req("/x", { qty: 1, lineId: A }), ctx),
      ]);
      assert.deepEqual(results.map((r) => r.status), [200, 200]);
    } finally {
      console.error = quiet;
    }
    const doc = await stored();
    assert.deepEqual(qtys(doc), [12, 3]);
    assertBalanced(doc);
  });

  it("serves scan, low stock, counts, and the setting", async () => {
    const scan = async (code: string) => (await (await scanApi.GET(req(`/api/stock/scan?code=${code}`))).json()).items[0];
    assert.equal((await scan("EX-4410")).scannedLineId, B);
    assert.equal((await scan("NGC-P-00001")).scannedLineId, null);
    await receiveApi.POST(req("/x", { qty: 1, lineId: B }), ctx);
    const low = (await (await lowApi.GET(req("/api/stock/low"))).json()).rows.find((r: { item: { id: string } }) => r.item.id === FUSE);
    assert.equal(low.orderFrom, "Example Parts Co");
    assert.deepEqual(low.item.lines.map((l: { qty: number }) => l.qty), [3, 2]);

    const { session } = await (await countsApi.POST(req("/x", {}))).json();
    const saved = await (await countApi.POST(req("/x", { action: "count", itemId: FUSE, lineId: B, counted: 2 }), { params: Promise.resolve({ id: session.id }) })).json();
    assert.deepEqual([saved.line.lineId, saved.line.countedQty, saved.line.expectedQty], [B, 2, null]);

    assert.equal((await settingsApi.PATCH(req("/x", { perVendorCounts: false }, "PATCH"))).status, 200);
    assert.deepEqual((await (await itemApi.GET(req("/x"), ctx)).json()).item.lines, []);
    assert.deepEqual(qtys(await stored()), [3, 2]);
  });
});
