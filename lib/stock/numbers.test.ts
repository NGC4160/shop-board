import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as crossRefApi from "../../app/api/stock/items/[id]/cross-refs/route.ts";
import * as itemApi from "../../app/api/stock/items/[id]/route.ts";
import * as stockApi from "../../app/api/stock/route.ts";
import * as scanApi from "../../app/api/stock/scan/route.ts";
import { buildExport, runRestore } from "../supabase/backup.ts";
import { setSupabaseFetchForTests } from "../supabase/client.ts";
import { DOC_KEYS, openTarget, storedDoc } from "../supabase/cli.ts";
import { testStockDocument } from "../supabase/seed.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { fakeSupabase, liveEnv, raceOnce, type FakeSupabase } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { addCrossRef, createItem, editCrossRef, editItem, findByBarcode, listItems, removeCrossRef, softDeleteItem } from "./catalog.ts";
import { commitImport, parseInventoryCsv, previewImport } from "./import.ts";
import { migrateStockDocument, rollbackStockDocument } from "./migrations.ts";
import { startMonthlyCount } from "./monthly.ts";
import { activeCrossRefs, formatNgcNumber, parseNgcNumber, rowVendorNumber } from "./numbers.ts";
import { presentItem } from "./present.ts";
import { sampleStockDocument } from "./sample.ts";
import { emptyStockDocument, type StockDocument, type StockKind } from "./schema.ts";
import { resetStockStoreForTests } from "./store.ts";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const tech = { id: "marlon-gray", name: "Marlon Gray", role: "tech" };

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
const make = (doc: StockDocument, name: string, kind: StockKind = "part", extra = {}) => ok(createItem(doc, { name, kind, ...extra }, ryan, name, 5));

/** The sample catalog as version 2 stored it. */
function legacyDoc() {
  const started = ok(startMonthlyCount(sampleStockDocument(1), ryan, {}, 2));
  const { ngcCounters: _c, ...rest } = started.doc;
  void _c;
  return {
    ...rest,
    version: 2,
    items: rest.items.map(({ ngcNumber: _n, crossRefs: _r, ...item }, index) => {
      void _n;
      void _r;
      return { ...item, createdAt: index === 1 ? 0 : 1, deletedAt: index === 3 ? 9 : null };
    }),
    countSessions: rest.countSessions.map((s) => ({ ...s, lines: s.lines.map(({ ngcNumber: _n, ...line }) => (void _n, line)) })),
  };
}

describe("NGC numbers", () => {
  it("formats and reads numbers", () => {
    assert.equal(formatNgcNumber("part", 1), "NGC-P-00001");
    assert.equal(formatNgcNumber("supply", 123456), "NGC-S-123456");
    assert.equal(parseNgcNumber(" ngcp00042 ")?.number, "NGC-P-00042");
    assert.equal(parseNgcNumber("NGC-S-00007")?.kind, "supply");
    assert.equal(parseNgcNumber("SMP-FUSE-10"), null);
  });

  it("counts parts and supplies separately", () => {
    const a = make(emptyStockDocument(1), "a");
    const b = make(a.doc, "b", "supply");
    const c = make(b.doc, "c");
    assert.deepEqual([a, b, c].map((r) => r.value.ngcNumber), ["NGC-P-00001", "NGC-S-00001", "NGC-P-00002"]);
    assert.deepEqual(c.doc.ngcCounters, { part: 2, supply: 1 });
  });

  it("never reuses or changes a number", () => {
    const a = make(emptyStockDocument(1), "a");
    const gone = ok(softDeleteItem(a.doc, a.value.id, ryan, "d", 6)).doc;
    assert.equal(make(gone, "b").value.ngcNumber, "NGC-P-00002");
    assert.equal(make({ ...gone, items: [] }, "b").value.ngcNumber, "NGC-P-00002");
    assert.equal(make({ ...gone, ngcCounters: { part: 0, supply: 0 } }, "b").value.ngcNumber, "NGC-P-00002");
    assert.equal(createItem(a.doc, { name: "x", ngcNumber: "NGC-P-00009" }, ryan, "k").ok, false);
    assert.equal(editItem(a.doc, a.value.id, { ngcNumber: "NGC-P-00009" }, ryan, "k").ok, false);
    assert.equal(ok(editItem(a.doc, a.value.id, { ngcNumber: "NGC-P-00001", kind: "supply", name: "z" }, ryan, "k")).value.ngcNumber, "NGC-P-00001");
  });

  it("numbers the sample and TEST items", () => {
    assert.deepEqual(sampleStockDocument(1).items.map((i) => i.ngcNumber), ["NGC-P-00001", "NGC-P-00002", "NGC-P-00003", "NGC-P-00004", "NGC-S-00001", "NGC-S-00002"]);
    const seeded = testStockDocument(1);
    assert.deepEqual(seeded.ngcCounters, { part: 10, supply: 5 });
    assert.equal(new Set(seeded.items.map((i) => i.ngcNumber)).size, 15);
    assert.equal(seeded.items[0].crossRefs.length, 2);
  });
});

describe("migration to NGC numbers", () => {
  it("assigns numbers oldest first and keeps every part number", () => {
    const old = legacyDoc();
    const { doc, applied } = ok(migrateStockDocument(old));
    assert.deepEqual(applied, ["ngc-numbers-and-cross-refs", "per-vendor-counts"]);
    assert.equal(doc.items[1].ngcNumber, "NGC-P-00001");
    assert.equal(doc.items[0].ngcNumber, "NGC-P-00002");
    assert.equal(doc.items[3].ngcNumber, "NGC-P-00004");
    doc.items.forEach((item, i) => {
      const was = old.items[i].partNumber;
      assert.equal(item.partNumber, was);
      assert.deepEqual(activeCrossRefs(item).map((r) => [r.vendor, r.partNumber]), was ? [["", was]] : []);
    });
    assert.ok(doc.countSessions[0].lines.every((line) => line.ngcNumber));
    assert.deepEqual(ok(migrateStockDocument(old)).doc, doc);
  });

  it("survives a rollback and a second upgrade", () => {
    const doc = ok(addCrossRef(sampleStockDocument(1), "sample-shop-towels", { vendor: "V", partNumber: "T-1" }, tech, "k", 3)).doc;
    const down = ok(rollbackStockDocument(doc, 2)).doc;
    assert.equal(down.version, 2);
    assert.equal(down.items[4].partNumber, "T-1");
    const again = ok(migrateStockDocument(down)).doc;
    const shape = (d: StockDocument) => d.items.map((i) => [i.ngcNumber, i.qtyOnHand, activeCrossRefs(i)]);
    assert.deepEqual(shape(again), shape(doc));
  });
});

describe("vendor cross-references", () => {
  it("adds, edits, and soft-deletes with history", () => {
    const id = "sample-shop-towels";
    const added = ok(addCrossRef(sampleStockDocument(1), id, { vendor: "Acme", partNumber: "AC-1", note: "OEM" }, tech, "1", 10));
    assert.equal(added.value.item.partNumber, "AC-1");
    assert.equal(addCrossRef(added.doc, id, { vendor: "acme", partNumber: "ac-1" }, tech, "x").ok, false);
    assert.equal(addCrossRef(added.doc, id, { vendor: "Acme" }, tech, "x").ok, false);
    assert.equal(addCrossRef(added.doc, id, { partNumber: "NGC-P-00001" }, tech, "x").ok, false);
    const second = ok(addCrossRef(added.doc, id, { partNumber: "ZZ-9" }, tech, "2", 11));
    const refId = added.value.crossRef.id;
    const edited = ok(editCrossRef(second.doc, id, refId, { partNumber: "AC-2" }, tech, "3", 12));
    const removed = ok(removeCrossRef(edited.doc, id, refId, tech, "4", 13));
    const kept = removed.value.item.crossRefs.filter((r) => !r.isDefault);
    assert.equal(kept.length, 2);
    assert.equal(kept[0].deletedAt, 13);
    assert.equal(removed.value.item.partNumber, "ZZ-9");
    assert.equal(presentItem(removed.value.item, "tech").crossRefs.length, 1);
    assert.equal(removeCrossRef(removed.doc, id, refId, tech, "5").ok, false);
    assert.deepEqual(removed.doc.movements.map((m) => m.reason), [
      "Added vendor number AC-1 (Acme, OEM). Moved 2 on hand to it",
      "Added vendor number ZZ-9 (Unknown vendor)",
      "Changed vendor number AC-1 (Acme, OEM) to AC-2 (Acme, OEM)",
      "Removed vendor number AC-2 (Acme, OEM). Moved 2 on hand to Unknown vendor · ZZ-9",
    ]);
    assert.ok(removed.doc.movements.every((m) => m.type === "crossref" && m.actorName === "Marlon Gray" && m.qtyDelta === 0));
    assert.equal(findByBarcode(removed.doc, "AC-2").length, 0);
    assert.equal(listItems(removed.doc, { q: "AC-2" }).length, 0);
  });

  it("treats the legacy partNumber field as an addition", () => {
    const made = make(emptyStockDocument(1), "a", "part", { partNumber: "P1", vendor: "V1" });
    assert.deepEqual(made.value.crossRefs.map((r) => [r.vendor, r.partNumber]), [["V1", "P1"]]);
    const edited = ok(editItem(made.doc, made.value.id, { partNumber: "P2" }, ryan, "k"));
    assert.deepEqual(edited.value.crossRefs.map((r) => r.partNumber), ["P1", "P2"]);
    assert.equal(ok(editItem(edited.doc, made.value.id, { partNumber: "" }, ryan, "k")).value.crossRefs.length, 2);
  });

  it("finds items by NGC number or any vendor number", () => {
    const doc = sampleStockDocument(1);
    for (const q of ["NGC-P-00001", "ngcp00001", "p-00001", "ex-4410", "SMP-FUSE-10", "Example Parts"]) {
      assert.deepEqual(listItems(doc, { q, kind: "all" }).map((i) => i.id), ["sample-fuse-10a"], q);
    }
    for (const code of ["NGC-P-00001", "ngc-p-00001", "EX-4410", "012345678905"]) assert.equal(findByBarcode(doc, code)[0]?.id, "sample-fuse-10a", code);
    const shared = ok(addCrossRef(doc, "sample-jose-filter", { partNumber: "EX-4410" }, tech, "k")).doc;
    assert.equal(findByBarcode(shared, "EX-4410").length, 2);
    assert.deepEqual(rowVendorNumber(doc.items[0], "4410"), { partNumber: "EX-4410", more: 1 });
    assert.deepEqual(rowVendorNumber(doc.items[0]), { partNumber: "SMP-FUSE-10", more: 1 });
  });
});

describe("import with NGC numbers", () => {
  const parse = (csv: string, kind: StockKind = "part") => ok(parseInventoryCsv(csv, kind)).parsed;

  it("previews the numbers that commit assigns", () => {
    const doc = sampleStockDocument(1);
    const parsed = parse("Location,Item Description,New Count,Vendor Part Number,Vendor\nA,One,3,V-1,Acme\nB,Two,0,,\n");
    const preview = previewImport(doc, parsed);
    assert.deepEqual(preview.map((r) => r.ngcNumber), ["NGC-P-00005", "NGC-P-00006"]);
    assert.deepEqual(preview[0].crossRef, { vendor: "Acme", partNumber: "V-1", isNew: true });
    assert.equal(preview[1].crossRef, null);
    const done = ok(commitImport(doc, parsed.rows, ryan, "i", 9)).doc;
    assert.deepEqual(done.items.slice(-2).map((i) => i.ngcNumber), ["NGC-P-00005", "NGC-P-00006"]);
    assert.equal(done.items.at(-2)!.crossRefs[0].vendor, "Acme");
    assert.equal(ok(commitImport(done, parsed.rows, ryan, "j", 10)).unchanged, 2);
  });

  it("matches any vendor number or an NGC number and only adds references", () => {
    const doc = sampleStockDocument(1);
    const parsed = parse("NGC Number,Location,Item Description,New Count,Part Number\n,A,Renamed,4,EX-4410\nNGC-P-00003,B,Other,8,NEW-1\n");
    const preview = previewImport(doc, parsed);
    assert.deepEqual(preview.map((r) => r.existingId), ["sample-fuse-10a", "sample-jose-filter"]);
    assert.ok(preview[1].changes.includes("new vendor number"));
    const done = ok(commitImport(doc, parsed.rows, ryan, "i", 9)).doc;
    assert.deepEqual(done.items[0].crossRefs.map((r) => r.partNumber), ["SMP-FUSE-10", "EX-4410"]);
    assert.deepEqual(done.items[2].crossRefs.map((r) => r.partNumber), ["JS-AIR-1", "NEW-1"]);
  });

  it("rejects unknown NGC numbers", () => {
    const parsed = parse("Location,Item Description,Part Number\nA,One,NGC-P-09999\n");
    assert.equal(previewImport(sampleStockDocument(1), parsed)[0].action, "invalid");
    assert.equal(commitImport(sampleStockDocument(1), parsed.rows, ryan, "i").ok, false);
  });
});

describe("NGC numbers over the API", () => {
  let fake: FakeSupabase;
  let restore = () => {};
  const req = (url: string, body?: unknown, person = "ryan-white", key = Math.random().toString(36)) =>
    new Request(`http://localhost${url}`, {
      method: body ? "POST" : "GET",
      headers: { ...(person ? { cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(person))}` } : {}), "content-type": "application/json", "idempotency-key": key },
      body: body ? JSON.stringify(body) : undefined,
    });
  const ctx = { params: Promise.resolve({ id: "sample-fuse-10a" }) };

  before(async () => {
    fake = await fakeSupabase();
    setSupabaseFetchForTests(fake.fetcher);
    restore = useEnv({ ...liveEnv, TECH_APP_SESSION_SECRET: "s" });
    resetStockStoreForTests();
  });
  after(async () => {
    restore();
    setSupabaseFetchForTests(null);
    await fake.close();
  });

  it("gives racing creates different numbers", async () => {
    const store = await openTarget("live", liveEnv);
    const base = sampleStockDocument(1);
    await store.write(DOC_KEYS.stock, base, null);
    const rival = make(base, "rival").doc;
    raceOnce(fake, () => rival);
    const quiet = console.error;
    console.error = () => undefined;
    try {
      const [one, two] = await Promise.all(["one", "two"].map(async (name) => (await stockApi.POST(req("/api/stock", { name }))).json()));
      assert.deepEqual([one.item.ngcNumber, two.item.ngcNumber].sort(), ["NGC-P-00006", "NGC-P-00007"]);
    } finally {
      console.error = quiet;
    }
  });

  it("lets any signed-in person manage vendor numbers", async () => {
    const url = "/api/stock/items/sample-fuse-10a/cross-refs";
    assert.equal((await crossRefApi.POST(req(url, { action: "add", partNumber: "Q-1" }, ""), ctx)).status, 401);
    const added = await crossRefApi.POST(req(url, { action: "add", vendor: "Q", partNumber: "Q-1" }, "marlon-gray"), ctx);
    assert.equal(added.status, 200);
    const { crossRef, item } = await added.json();
    assert.equal(item.unitCostCents, null);
    assert.equal((await (await scanApi.GET(req("/api/stock/scan?code=q-1"))).json()).items[0].id, "sample-fuse-10a");
    assert.equal((await (await stockApi.GET(req("/api/stock?q=NGC-P-00001"))).json()).items[0].id, "sample-fuse-10a");
    assert.equal((await crossRefApi.POST(req(url, { action: "edit", refId: crossRef.id, note: "OEM" }, "marlon-gray"), ctx)).status, 200);
    assert.equal((await crossRefApi.POST(req(url, { action: "remove", refId: crossRef.id }, "marlon-gray"), ctx)).status, 200);
    assert.equal((await crossRefApi.POST(req(url, { action: "nope" }), ctx)).status, 400);
    const { history } = await (await itemApi.GET(req("/api/stock/items/sample-fuse-10a"), ctx)).json();
    assert.equal(history.filter((row: { type: string }) => row.type === "crossref").length, 3);
  });

  it("does not hand out numbers again after restoring an older catalog", async () => {
    const store = await openTarget("live", liveEnv);
    const backup = buildExport(await store.snapshot(), store.ref);
    await runRestore(store, backup, { key: DOC_KEYS.stock, revision: 1, overwrite: true });
    const restored = storedDoc(await store.read(DOC_KEYS.stock)) as unknown as StockDocument;
    assert.equal(make(restored, "later").value.ngcNumber, "NGC-P-00008");
  });
});
