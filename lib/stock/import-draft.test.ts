import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import * as commitApi from "../../app/api/stock/import/commit/route.ts";
import * as previewApi from "../../app/api/stock/import/preview/route.ts";
import { DOC_KEYS, openTarget, storedDoc } from "../supabase/cli.ts";
import { setSupabaseFetchForTests, type SupabaseStore } from "../supabase/client.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { fakeSupabase, liveEnv, type FakeSupabase } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { receiveStock } from "./catalog.ts";
import { commitDraft, readDraftRows, splitTable } from "./import-commit.ts";
import {
  checkDraft, clearDraft, draftHasEdits, draftOrder, editedFields, isUncounted, knownCatalog, loadDraft, readSentRows, rowsToSend, saveDraft,
  type DraftFields, type EditRow, type ImportDraft,
} from "./import-draft.ts";
import { vendorLines } from "./numbers.ts";
import { SAMPLE_IMPORT_CSV, SAMPLE_SUPPLY_CSV, sampleStockDocument } from "./sample.ts";
import type { StockDocument, StockKind } from "./schema.ts";
import { resetStockStoreForTests } from "./store.ts";

const actor = { id: "ryan-white", name: "Ryan White", role: "admin" };
const HEAD = "NGC Number,Location,Item Description,Original Qty,New Count,Min Order,Min On-hand,Part Number,Vendor,Unit Landed Cost,Notes";
const base = sampleStockDocument(1);
const catalog = knownCatalog(base);

function read(lines: string[], kind: StockKind = "part", from = catalog) {
  const result = readDraftRows([HEAD, ...lines].join("\n"), kind, from);
  if (!result.ok) throw new Error(result.error);
  return result.rows;
}
const edit = (row: EditRow, patch: Partial<DraftFields>): EditRow => ({ ...row, fields: { ...row.fields, ...patch } });
const one = (row: EditRow) => checkDraft([row], catalog).rows[0];
const problems = (row: EditRow) => one(row).problems.map((p) => p.field);
const send = (rows: EditRow[], from = catalog) => rowsToSend(rows, checkDraft(rows, from).rows);
function save(rows: EditRow[], doc = base) {
  const result = commitDraft(doc, send(rows, knownCatalog(doc)), actor, "imp", 50);
  if (!result.ok) throw new Error(result.error);
  return result;
}
const item = (doc: StockDocument, id = "sample-fuse-10a") => doc.items.find((row) => row.id === id)!;

describe("reading a list for editing", () => {
  it("keeps bad values as typed so they can be fixed", () => {
    const [row] = read([",A,Pad,,abc,x,,P-1,Acme,cheap,"]);
    assert.deepEqual([row.fields.qty, row.fields.cost], ["abc", "cheap"]);
    assert.deepEqual(problems(row), ["qty", "cost", "minOrder"]);
  });

  it("reads cells copied from a spreadsheet, quoted breaks, and the shop's computed column", () => {
    const tsv = 'Year end count\nLocation\tItem Description\tOriginal Qty\tNew Count\tPart Number\tVendor\tUnit Landed Cost\tExtended Value\nAisle 1\t18x8.50-8 tire, 4 ply\t2\t\tTR0802\tAcme\t$1,044.07\t$88.14\n\t\t\t\t\t\t\t$88.14';
    const result = readDraftRows(tsv, "part", catalog);
    assert.ok(result.ok);
    assert.deepEqual(result.unknownHeaders, []);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].fields.name, "18x8.50-8 tire, 4 ply");
    assert.ok(isUncounted(result.rows[0]));
    assert.ok(!isUncounted(edit(result.rows[0], { qty: "3" })));
    assert.equal(one(result.rows[0]).valueCents, 208814);
    assert.deepEqual(splitTable('a,"b\n""c""",5" bolt\r\n\r\nd,e,f', ","), [["a", 'b\n"c"', '5" bolt'], ["d", "e", "f"]]);
  });

  it("reports unknown columns, missing headers, and oversized lists", () => {
    const result = readDraftRows("Name,Location,Qty,Color\nA,B,1,red", "part", catalog);
    assert.ok(result.ok);
    assert.deepEqual(result.unknownHeaders, ["Color"]);
    assert.equal(readDraftRows("foo,bar\n1,2", "part", catalog).ok, false);
    assert.equal(readDraftRows(`Name,Location\n${"a,b\n".repeat(2001)}`, "part", catalog).ok, false);
  });

  it("keeps nameless rows that look like items", () => {
    const rows = read([",A,,,4,,,,,,",",,,9,,,,,,,",",,,,,,,P-9,,,"]);
    assert.equal(rows.length, 2);
    assert.ok(problems(rows[0]).includes("name"));
  });
});

describe("checking edited rows", () => {
  const [pad] = read([",A,Pad,,4,2,1,P-1,Acme,2.50,note"]);

  it("explains each problem in plain words", () => {
    assert.equal(one(pad).action, "add");
    assert.equal(one(edit(pad, { name: " " })).problems[0].message, "Enter a name.");
    assert.equal(one(edit(pad, { location: "" })).problems[0].message, "Enter a shelf.");
    assert.equal(one(edit(pad, { qty: "" })).problems[0].message, "Enter a quantity. Use 0 if there are none.");
    for (const qty of ["-1", "1e3", "0x10", "ten", "2000000"]) assert.deepEqual(problems(edit(pad, { qty })), ["qty"], qty);
    for (const cost of ["-1", "1.2.3", "Infinity", "5000000"]) assert.deepEqual(problems(edit(pad, { cost })), ["cost"], cost);
    assert.deepEqual(problems(edit(pad, { reorderAt: "?" })), ["reorderAt"]);
    assert.deepEqual(problems(edit(pad, { name: "x".repeat(201) })), ["name"]);
    assert.deepEqual(problems(edit(pad, { partNumber: "NGC-P-00001" })), ["partNumber"]);
    assert.deepEqual(problems(edit(pad, { ngcNumber: "NGC-P-09999" })), ["ngcNumber"]);
    assert.deepEqual(problems(edit(pad, { ngcNumber: "zzz" })), ["ngcNumber"]);
    assert.match(one(edit(pad, { ngcNumber: "NGC-P-00001", kind: "supply" })).problems[0].message, /is a part\. Switch the type back/);
    assert.equal(one(edit(pad, { qty: ".5", cost: "$3" })).valueCents, 150);
  });

  it("flags duplicates until one is fixed or skipped", () => {
    const twin = { ...edit(pad, { name: "Other", vendor: "ACME", partNumber: "p-1" }), id: "r2", row: 2 };
    const both = checkDraft([pad, twin], catalog);
    assert.equal(both.totals.invalid, 2);
    assert.equal(both.rows[0].problems[0].message, "Row 2 has the same vendor and part number. Fix or skip one of them.");
    assert.equal(checkDraft([pad, { ...twin, skip: true }], catalog).totals.invalid, 0);
    assert.equal(checkDraft([pad, edit(twin, { kind: "supply" })], catalog).totals.invalid, 0);
    assert.match(checkDraft([pad, edit(twin, { name: "pad", partNumber: "" })], catalog).rows[1].problems[0].message, /same name and shelf/);
    const pair = read([",A,Fuse,,1,,,SMP-FUSE-10,,,", ",A,Fuse,,1,,,EX-4410,,,"]);
    assert.match(checkDraft(pair, catalog).rows[0].problems[0].message, /also updates SAMPLE 10A fuse/);
    assert.match(one(edit(pad, { ngcNumber: "NGC-P-00003", partNumber: "EX-4410" })).problems[0].message, /already has vendor part number/);
  });

  it("assigns numbers in order, skipping skipped rows", () => {
    const rows = read([",A,One,,1,,,,,,", ",A,Two,,1,,,,,,", ",A,Three,,1,,,,,1,"]);
    const { rows: checked, totals } = checkDraft([{ ...rows[0], skip: true }, rows[1], edit(rows[2], { kind: "supply" })], catalog);
    assert.deepEqual(checked.map((row) => row.ngcNumber), ["", "NGC-P-00005", "NGC-S-00003"]);
    assert.deepEqual(totals, { add: 2, update: 0, unchanged: 0, skip: 1, invalid: 0, partsCents: 0, suppliesCents: 100, totalCents: 100, noCost: 1 });
  });

  it("keeps what is on file for blank cells of a matched item", () => {
    const [row] = read([",,SAMPLE 10A fuse,,,,,SMP-FUSE-10,,,"]);
    assert.deepEqual([row.fields.qty, row.fields.cost, row.fields.vendor, row.fields.reorderAt], ["4", "0.85", "Sample Electric", "6"]);
    assert.equal(one(row).action, "unchanged");
    assert.equal(one(edit(row, { cost: "", qty: "", note: "", vendor: "" })).action, "unchanged");
    assert.equal(one(read([",,SAMPLE 10A fuse,,,,,EX-4410,,,"])[0]).action, "unchanged");
    assert.deepEqual(one(edit(row, { name: "Fuse", qty: "5" })).changes, [{ field: "name", before: "SAMPLE 10A fuse", after: "Fuse" }, { field: "qty", before: "4", after: "5" }]);
  });

  it("filters, searches, and orders", () => {
    const rows = read([",A,One,,1,,,X-1,,,", ",B,Two,,?,,,,,,", ",,SAMPLE 10A fuse,,7,,,SMP-FUSE-10,,,"]);
    rows[0] = edit(rows[0], { qty: "2" });
    const { rows: checked } = checkDraft(rows, catalog);
    assert.deepEqual(draftOrder(rows, checked, "all", ""), ["r2", "r1", "r3"]);
    assert.deepEqual(draftOrder(rows, checked, "update", ""), ["r3"]);
    assert.deepEqual(draftOrder(rows, checked, "edited", ""), ["r1"]);
    assert.deepEqual(draftOrder(rows, checked, "all", "x-1 one"), ["r1"]);
    assert.deepEqual(draftOrder(rows, checked, "all", "ngc-p-00001"), ["r3"]);
    assert.deepEqual(editedFields(rows[0]), ["qty"]);
    assert.ok(draftHasEdits({ rows, removed: 0 }));
    assert.ok(!draftHasEdits({ rows: rows.slice(1), removed: 0 }));
  });
});

describe("saving edited rows", () => {
  it("saves exactly the edited values", () => {
    const [a, b, c] = read([",A,Pad,,abc,,,P-1,Acme,2,", ",,SAMPLE 10A fuse,,6,,,SMP-FUSE-10,,,", ",C,Gone,,1,,,,,,"]);
    const rows = [edit(a, { name: "Brake pad", kind: "supply", location: "Z", qty: "3", cost: "10.10", reorderAt: "1", minOrder: "2", vendor: "New Co", partNumber: "N-1", note: "hi" }), edit(b, { name: "10A fuse", cost: "1", vendor: "Other Co" }), { ...c, skip: true }];
    const { doc, summary } = save(rows);
    assert.deepEqual(summary, { added: 1, updated: 1, unchanged: 0, skipped: 1, partsCents: 600, suppliesCents: 3030, totalCents: 3630, noCost: 0 });
    assert.equal(doc.revision, base.revision + 1);
    const made = doc.items.at(-1)!;
    assert.deepEqual([made.ngcNumber, made.name, made.location, made.qtyOnHand, made.unitCostCents, made.minOnHand, made.minOrderQty, made.vendor, made.partNumber, made.note, made.category], ["NGC-S-00003", "Brake pad", "Z", 3, 1010, 1, 2, "New Co", "N-1", "hi", "Shop supplies"]);
    const fuse = item(doc);
    assert.deepEqual([fuse.name, fuse.qtyOnHand, fuse.unitCostCents, fuse.vendor, fuse.crossRefs[0].vendor, fuse.barcode], ["10A fuse", 6, 100, "Other Co", "Other Co", "012345678905"]);
    assert.equal(vendorLines(fuse).reduce((n, line) => n + line.qty, 0), 6);
    // Importing the same rows again changes nothing.
    assert.equal(checkDraft(rows, knownCatalog(doc)).totals.unchanged, 2);
  });

  it("adds a new vendor number to a matched item", () => {
    const { doc } = save(read(["NGC-P-00003,Work bench,José air filter,,8,,,NEW-1,Acme,,"]));
    assert.deepEqual(item(doc, "sample-jose-filter").crossRefs.map((ref) => [ref.vendor, ref.partNumber]), [["Sample Motors", "JS-AIR-1"], ["Acme", "NEW-1"]]);
  });

  it("imports both sample lists", () => {
    for (const [csv, kind] of [[SAMPLE_IMPORT_CSV, "part"], [SAMPLE_SUPPLY_CSV, "supply"]] as const) {
      const result = readDraftRows(csv, kind, catalog);
      assert.ok(result.ok);
      assert.equal(save(result.rows).summary.added, result.rows.length);
    }
  });

  it("refuses problems, stale previews, and empty imports", () => {
    const rows = read([",,SAMPLE 10A fuse,,6,,,SMP-FUSE-10,,,"]);
    const moved = receiveStock(base, "sample-fuse-10a", 1, "", actor, "r", 9);
    assert.ok(moved.ok);
    const stale = commitDraft(moved.doc, send(rows), actor, "i");
    assert.ok(!stale.ok && stale.status === 409 && stale.catalog);
    const bad = [edit(rows[0], { qty: "x" })];
    const refused = commitDraft(base, send(bad), actor, "i");
    assert.ok(!refused.ok && refused.status === 400 && /^Row 1: Quantity/.test(refused.error));
    assert.equal(commitDraft(base, send([{ ...rows[0], skip: true }]), actor, "i").ok, false);
    assert.equal(readSentRows([]), null);
    assert.equal(readSentRows([{ ...send(rows)[0], fields: { kind: "car" } }]), null);
    assert.equal(readSentRows([...send(rows), ...send(rows)]), null);
  });
});

describe("import draft on the device", () => {
  it("comes back only for its owner", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const draft: ImportDraft = { version: 1, owner: "a", savedAt: 1, kind: "part", csv: "x", source: { kind: "part", csv: "x" }, rows: read([",A,One,,1,,,,,,"]), removed: 0, catalog, unknownHeaders: [], ignoreUnknown: false, attempt: null };
    assert.ok(saveDraft(store, draft));
    assert.deepEqual(loadDraft(store, "a"), draft);
    assert.equal(loadDraft(store, "b"), null);
    clearDraft(store);
    assert.equal(loadDraft(store, "a"), null);
    assert.equal(saveDraft({ ...store, setItem: () => { throw new Error("full"); } }, draft), false);
    assert.equal(loadDraft({ ...store, getItem: () => "{" }, "a"), null);
  });
});

describe("edited import over the API", () => {
  let fake: FakeSupabase;
  let store: SupabaseStore;
  let restore = () => {};
  const req = (body: unknown, who = "ryan-white", key = Math.random().toString(36)) =>
    new Request("http://localhost/x", { method: "POST", headers: { cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(who))}`, "idempotency-key": key }, body: JSON.stringify(body) });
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
    await store.write(DOC_KEYS.stock, base, null);
  });

  it("previews, rechecks, and saves once", async () => {
    const csv = `${HEAD}\n,A,Pad,,abc,,,P-1,Acme,2,\n,,SAMPLE 10A fuse,,6,,,SMP-FUSE-10,,,`;
    assert.equal((await previewApi.POST(req({ csv, editable: true }, "marlon-gray"))).status, 403);
    assert.equal((await previewApi.POST(req({ catalogOnly: true }, "marlon-gray"))).status, 403);
    const preview = await (await previewApi.POST(req({ csv, kind: "part", editable: true }))).json();
    assert.equal(preview.owner, "ryan-white");
    const commit = (rows: unknown, key?: string, who?: string) => commitApi.POST(req({ confirm: true, rows }, who, key));
    assert.equal((await commit(send(preview.rows, preview.catalog), "t", "marlon-gray")).status, 403);
    assert.equal((await commit("nope")).status, 400);
    const refused = await commit(send(preview.rows, preview.catalog));
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /Row 1/);

    const rows = [edit(preview.rows[0], { qty: "5" }), preview.rows[1]];
    const stale = await commit(send(rows, preview.catalog).map((row) => ({ ...row, stamp: "old" })));
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).catalog.items.length, 6);

    const writes = fake.writes().length;
    for (let i = 0; i < 2; i += 1) {
      const done = await (await commit(send(rows, preview.catalog), "once")).json();
      assert.deepEqual([done.summary.added, done.summary.updated, done.summary.totalCents], [1, 1, 1510]);
    }
    assert.equal(fake.writes().length, writes + 1);
    assert.equal((storedDoc(await store.read(DOC_KEYS.stock)) as unknown as StockDocument).items.length, 7);
    assert.equal((await (await previewApi.POST(req({ catalogOnly: true, attempt: "once" }))).json()).summary.added, 1);
  });
});
