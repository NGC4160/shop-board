import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import * as shelfCountApi from "../../app/api/stock/items/[id]/count/route.ts";
import * as receiveApi from "../../app/api/stock/items/[id]/receive/route.ts";
import * as itemApi from "../../app/api/stock/items/[id]/route.ts";
import { DOC_KEYS, openTarget, storedDoc } from "../supabase/cli.ts";
import { setSupabaseFetchForTests, type SupabaseStore } from "../supabase/client.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { fakeSupabase, liveEnv, raceOnce, type FakeSupabase } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { countStock, createItem, editCrossRef, findByBarcode, knownVendors, listItems, receiveStock, removeCrossRef, softDeleteItem, undoMovement, withNewVendor } from "./catalog.ts";
import { finishMonthlyCount, recordMonthlyCount, startMonthlyCount } from "./monthly.ts";
import { checkNewVendor } from "./new-vendor.ts";
import { assignNgcNumbers, findSameLine, rowVendorNumber, suggestVendors, vendorLines } from "./numbers.ts";
import { projectOnHand } from "./offline-queue.ts";
import { sampleStockDocument } from "./sample.ts";
import type { StockDocument } from "./schema.ts";
import { resetStockStoreForTests } from "./store.ts";

const actor = { id: "ryan-white", name: "Ryan White", role: "admin" };
const FUSE = "sample-fuse-10a";
const TOWELS = "sample-shop-towels";
const acme = { vendor: "Acme Supply", partNumber: "AC-9", note: "Aftermarket" };

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
const item = (doc: StockDocument, id = FUSE) => doc.items.find((row) => row.id === id)!;
const lines = (doc: StockDocument, id = FUSE) => vendorLines(item(doc, id));
const receive = (doc: StockDocument, vendor: unknown, qty: unknown = 5, id = FUSE) =>
  withNewVendor(doc, id, vendor, actor, "k", 10, (from, lineId) => receiveStock(from, id, qty, "", actor, "k", 10, lineId));
const count = (doc: StockDocument, vendor: unknown, qty: unknown = 5, id = FUSE) =>
  withNewVendor(doc, id, vendor, actor, "k", 10, (from, lineId) => countStock(from, id, qty, "", actor, "k", 10, lineId));

describe("adding a vendor while receiving or counting", () => {
  it("creates the line at the received quantity in one change", () => {
    const base = sampleStockDocument(1);
    const { doc, value } = ok(receive(base, acme));
    const line = lines(doc)[2];
    assert.deepEqual([line.vendor, line.partNumber, line.note, line.qty], ["Acme Supply", "AC-9", "Aftermarket", 5]);
    assert.equal(value.item.qtyOnHand, 9);
    assert.equal(doc.revision, base.revision + 1);
    assert.deepEqual(value.movement.lineChanges, [{ lineId: line.id, label: "Acme Supply · AC-9", before: 0, after: 5 }]);
    assert.deepEqual(doc.movements.slice(-2).map((row) => row.type), ["crossref", "receive"]);
    assert.equal(doc.movements.at(-2)!.reason, "Added vendor AC-9 (Acme Supply, Aftermarket)");
    assert.equal(findByBarcode(doc, "ac-9")[0].id, FUSE);
    assert.equal(item(ok(undoMovement(doc, value.movement.id, actor, "u", 20)).doc).qtyOnHand, 4);
  });

  it("counts onto a new line without touching the others", () => {
    const { doc, value } = ok(count(sampleStockDocument(1), acme, 7));
    assert.deepEqual(lines(doc).map((line) => line.qty), [3, 1, 7]);
    assert.equal(value.item.qtyOnHand, 11);
    assert.equal(value.movement.type, "count");
  });

  it("needs only a vendor name", () => {
    const base = sampleStockDocument(1);
    for (const bad of [{}, { vendor: "  ", partNumber: "X" }, "Acme", { vendor: "Acme", partNumber: "NGC-P-00001" }]) assert.equal(receive(base, bad).ok, false);
    assert.equal(receive(base, acme, 0).ok, false);
    assert.equal(receive(base, acme, 1, "missing").ok, false);
    assert.equal(receive({ ...base, settings: { ...base.settings, perVendorCounts: false } }, acme).ok, false);

    const { doc } = ok(receive(base, { vendor: "Acme Supply" }));
    const line = lines(doc)[2];
    assert.equal(doc.movements.at(-2)!.reason, "Added vendor Acme Supply");
    assert.equal(item(doc).partNumber, "SMP-FUSE-10");
    assert.deepEqual(rowVendorNumber(item(doc)), { partNumber: "SMP-FUSE-10", more: 1 });
    assert.equal(listItems(doc, { q: "acme" })[0].id, FUSE);
    assert.deepEqual(lines(assignNgcNumbers(doc)), lines(doc));
    assert.equal(lines(ok(editCrossRef(doc, FUSE, line.id, { note: "OEM" }, actor, "e", 11)).doc)[2].note, "OEM");
    assert.equal(editCrossRef(doc, FUSE, line.id, { vendor: "" }, actor, "e", 11).ok, false);
    assert.equal(lines(ok(removeCrossRef(doc, FUSE, line.id, actor, "r", 11)).doc).length, 2);
  });

  it("uses the existing line for the same vendor and part number", () => {
    const { doc } = ok(receive(sampleStockDocument(1), { vendor: "example parts co", partNumber: "ex-4410" }, 2));
    assert.deepEqual(lines(doc).map((line) => line.qty), [3, 3]);
    assert.equal(doc.movements.some((row) => row.type === "crossref"), false);
    const other = ok(receive(sampleStockDocument(1), { vendor: "example parts co", partNumber: "EX-5000" }, 2)).doc;
    assert.equal(lines(other)[2].vendor, "Example Parts Co");
  });

  it("leaves stock with no vendor where it is", () => {
    const base = sampleStockDocument(1);
    const held = item(base, TOWELS).qtyOnHand;
    assert.ok(held > 0);
    assert.deepEqual(lines(ok(receive(base, acme, 2, TOWELS)).doc, TOWELS).map((line) => line.qty), [held, 2]);
    const made = ok(createItem(base, { name: "Empty" }, actor, "c", 5));
    const { doc } = ok(receive(made.doc, { vendor: "Acme Supply" }, 2, made.value.id));
    assert.deepEqual(lines(doc, made.value.id).map((line) => [line.vendor, line.qty]), [["Acme Supply", 2]]);
  });

  it("survives finishing a monthly count that started earlier", () => {
    const started = ok(startMonthlyCount(sampleStockDocument(1), actor, { monthKey: "2027-01" }, 5));
    let doc = ok(receive(started.doc, acme)).doc;
    for (const line of started.value.lines) doc = ok(recordMonthlyCount(doc, started.value.id, line.itemId, line.expectedQty, actor, 20, false, line.lineId)).doc;
    doc = ok(finishMonthlyCount(doc, started.value.id, actor, "f", 30)).doc;
    assert.deepEqual(lines(doc).map((line) => line.qty), [3, 1, 5]);
    assert.equal(item(doc).qtyOnHand, 9);
  });
});

describe("vendor suggestions and checks", () => {
  it("lists every vendor in use once, most used first", () => {
    const doc = ok(receive(sampleStockDocument(1), { vendor: "sample electric", partNumber: "Z" })).doc;
    assert.deepEqual(knownVendors(doc), ["Sample Electric", "Sample Warehouse", "Example Parts Co", "O'Brien Supply", "Sample Motors"]);
    const gone = ok(softDeleteItem(doc, "sample-jose-filter", actor, "d", 20)).doc;
    assert.ok(!knownVendors(gone).includes("Sample Motors"));
  });

  it("suggests matches as you type", () => {
    const known = ["Big Acme", "Acme Supply", "Other"];
    assert.deepEqual(suggestVendors(known, ""), known);
    assert.deepEqual(suggestVendors(known, "ac"), ["Acme Supply", "Big Acme"]);
    assert.deepEqual(suggestVendors(known, "acme supply"), []);
    assert.equal(suggestVendors(known, "", 2).length, 2);
  });

  it("checks the form before saving", () => {
    const have = lines(sampleStockDocument(1));
    assert.deepEqual(checkNewVendor({ ...acme, vendor: " Acme Supply " }, have, "receive", "2"), { kind: "new", vendor: acme });
    assert.equal(checkNewVendor(acme, have, "count", "0").kind, "new");
    assert.equal(checkNewVendor({ ...acme, vendor: "" }, have, "receive", "2").kind, "invalid");
    assert.equal(checkNewVendor({ ...acme, partNumber: "NGC-S-00002" }, have, "receive", "2").kind, "invalid");
    assert.equal(checkNewVendor(acme, have, "receive", "0").kind, "invalid");
    assert.equal(checkNewVendor(acme, have, "count", "").kind, "invalid");
    assert.deepEqual(checkNewVendor({ vendor: "SAMPLE ELECTRIC", partNumber: "smp-fuse-10", note: "" }, have, "receive", "2"), { kind: "existing", line: have[0] });
    assert.equal(findSameLine(lines(sampleStockDocument(1), TOWELS), "", ""), undefined);
  });

  it("adds a waiting count for a new vendor to the total", () => {
    const save = (path: string, body: object) => ({ id: path, url: `/api/stock/items/${FUSE}/${path}`, body: { ...body, newVendor: acme } });
    const project = (waiting: ReturnType<typeof save>[]) => projectOnHand({ itemId: FUSE, qty: 4, revision: 1, appliedKeys: [], sent: [], waiting, lines: lines(sampleStockDocument(1)) }).qty;
    assert.equal(project([save("count", { counted: "3" })]), 7);
    assert.equal(project([save("receive", { qty: "3" })]), 7);
  });
});

describe("new vendor over the API", () => {
  let fake: FakeSupabase;
  let store: SupabaseStore;
  let restore = () => {};
  const req = (body?: unknown, key = Math.random().toString(36)) =>
    new Request("http://localhost/x", {
      method: body ? "POST" : "GET",
      headers: { cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession("marlon-gray"))}`, "idempotency-key": key },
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

  it("saves the line and the receive in a single write, once", async () => {
    const writes = fake.writes().length;
    for (let i = 0; i < 2; i += 1) {
      const response = await receiveApi.POST(req({ qty: "6", newVendor: acme }, "same"), ctx);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).item.qtyOnHand, 10);
    }
    assert.equal(fake.writes().length, writes + 1);
    assert.deepEqual(lines(await stored()).map((line) => line.qty), [3, 1, 6]);
    assert.ok((await (await itemApi.GET(req(), ctx)).json()).vendors.includes("Acme Supply"));
  });

  it("counts onto a new line and writes nothing when the count is bad", async () => {
    assert.equal((await shelfCountApi.POST(req({ counted: "-1", newVendor: acme }), ctx)).status, 400);
    assert.equal((await receiveApi.POST(req({ qty: 1, newVendor: { vendor: "" } }), ctx)).status, 400);
    assert.equal(lines(await stored()).length, 2);
    assert.equal((await shelfCountApi.POST(req({ counted: "2", newVendor: acme }), ctx)).status, 200);
    assert.deepEqual(lines(await stored()).map((line) => line.qty), [3, 1, 2]);
  });

  it("does not add the same vendor twice when two people race", async () => {
    const rival = ok(receive(sampleStockDocument(1), acme, 1)).doc;
    raceOnce(fake, () => rival);
    const quiet = console.error;
    console.error = () => undefined;
    try {
      assert.equal((await receiveApi.POST(req({ qty: 2, newVendor: acme }), ctx)).status, 200);
    } finally {
      console.error = quiet;
    }
    assert.deepEqual(lines(await stored()).map((line) => line.qty), [3, 1, 3]);
  });
});
