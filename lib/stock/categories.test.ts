import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as categoriesApi from "../../app/api/stock/categories/route.ts";
import * as historyApi from "../../app/api/stock/history/route.ts";
import * as itemApi from "../../app/api/stock/items/[id]/route.ts";
import * as stockApi from "../../app/api/stock/route.ts";
import { itemForm, itemPatch } from "../../components/stock/edit-item";
import { DOC_KEYS, openTarget } from "../supabase/cli.ts";
import { setSupabaseFetchForTests } from "../supabase/client.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { fakeSupabase, liveEnv } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { createItemWithCount, editItem, itemHistory, listItems } from "./catalog.ts";
import { addCategory, keepSuggestedCategories, removeCategory, renameCategory } from "./categories.ts";
import { categoryLists, categoryRows, STARTER_CATEGORIES } from "./category-list.ts";
import { commitDraft, readDraftRows } from "./import-commit.ts";
import { checkDraft, knownCatalog, newCategories, rowsToSend, withoutCategory } from "./import-draft.ts";
import { migrateStockDocument } from "./migrations.ts";
import { sampleStockDocument } from "./sample.ts";
import { emptyStockDocument, type StockDocument } from "./schema.ts";
import { resetStockStoreForTests } from "./store.ts";

const actor = { id: "ryan-white", name: "Ryan White", role: "admin" };
const FUSE = "sample-fuse-10a";
function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
const cat = (doc: StockDocument, id = FUSE) => doc.items.find((row) => row.id === id)!.category;
const reasons = (doc: StockDocument) => doc.movements.filter((row) => row.type === "category" && !row.grouped).map((row) => row.reason);

describe("category lists", () => {
  it("suggest starting parts categories only when there are none", () => {
    const empty = emptyStockDocument(1);
    const parts = categoryRows(empty, "part");
    assert.ok(parts.suggested);
    assert.equal(parts.rows.length, 10);
    assert.equal(parts.rows.at(-1)!.name, "Other");
    assert.deepEqual(categoryRows(empty, "supply"), { rows: [], suggested: false });
    assert.deepEqual(categoryRows(sampleStockDocument(1), "part"), { rows: [{ name: "Charging", count: 1 }, { name: "Electrical", count: 2 }, { name: "Engine", count: 1 }], suggested: false });
    assert.deepEqual(categoryLists(sampleStockDocument(1)).supply, ["Cleaning"]);
  });

  it("keep the suggestions once used, and never bring back removed ones", () => {
    let doc = ok(createItemWithCount(emptyStockDocument(1), { name: "Pad", category: "brakes" }, actor, "a", 5)).doc;
    assert.equal(doc.items[0].category, "Brakes");
    assert.equal(categoryLists(doc).part.length, STARTER_CATEGORIES.length);
    for (const name of categoryLists(doc).part) doc = ok(removeCategory(doc, "part", name, actor, "r", 6)).doc;
    assert.deepEqual(categoryRows(doc, "part"), { rows: [], suggested: false });
    const kept = ok(keepSuggestedCategories(emptyStockDocument(1), "part", actor, "k", 5)).doc;
    assert.equal(categoryRows(kept, "part").suggested, false);
    assert.equal(keepSuggestedCategories(kept, "part", actor, "k").ok, false);
  });

  it("add without duplicates, separately per kind", () => {
    const base = sampleStockDocument(1);
    const doc = ok(addCategory(base, "part", "  Body   panels ", actor, "a", 5)).doc;
    assert.equal(doc.revision, base.revision + 1);
    assert.ok(categoryLists(doc).part.includes("Body panels"));
    assert.ok(!categoryLists(doc).supply.includes("Body panels"));
    assert.deepEqual(reasons(doc), ["Added parts category Body panels"]);
    assert.ok(addCategory(doc, "supply", "Body panels", actor, "b").ok);
    for (const [kind, name] of [["part", "body panels"], ["part", " "], ["part", "x".repeat(81)], ["part", "no category"], ["car", "A"]]) assert.equal(addCategory(doc, kind, name, actor, "c").ok, false);
    assert.deepEqual(ok(migrateStockDocument(JSON.parse(JSON.stringify(doc)))).doc.categories, doc.categories);
  });

  it("rename on every item", () => {
    const { doc, value } = ok(renameCategory(sampleStockDocument(1), "part", "electrical", "Wiring", actor, "a", 5));
    assert.equal(value.moved, 2);
    assert.equal(listItems(doc, { category: "Wiring" }).length, 2);
    assert.ok(!categoryLists(doc).part.includes("Electrical"));
    assert.deepEqual(reasons(doc), ["Renamed parts category Electrical to Wiring (2 items)"]);
    assert.equal(itemHistory(doc, FUSE)[0].reason, "Category renamed from Electrical to Wiring");
    assert.equal(cat(ok(renameCategory(doc, "part", "Wiring", "WIRING", actor, "b")).doc), "WIRING");
    assert.equal(renameCategory(doc, "part", "Wiring", "engine", actor, "b").ok, false);
    assert.equal(renameCategory(doc, "part", "Wiring", "Wiring", actor, "b").ok, false);
    assert.equal(renameCategory(doc, "part", "Nope", "X", actor, "b").ok, false);
  });

  it("soft-remove and move items to no category", () => {
    const { doc, value } = ok(removeCategory(sampleStockDocument(1), "supply", "Cleaning", actor, "a", 5));
    assert.equal(value.moved, 2);
    assert.equal(cat(doc, "sample-shop-towels"), "");
    assert.equal(doc.categories!.find((row) => row.name === "Cleaning")!.deletedAt, 5);
    assert.deepEqual(categoryLists(doc).supply, []);
    assert.equal(removeCategory(doc, "supply", "Cleaning", actor, "b").ok, false);
  });
});

describe("an item's category", () => {
  it("changes with its own history entry", () => {
    const doc = ok(editItem(sampleStockDocument(1), "sample-jose-filter", { category: "Filters" }, actor, "a", 5)).doc;
    assert.deepEqual(doc.movements.map((row) => [row.type, row.reason]), [["category", "Added parts category Filters"], ["category", "Category changed from Engine to Filters"]]);
    assert.ok(categoryLists(doc).part.includes("Engine"));
    const cleared = ok(editItem(doc, FUSE, { category: "", name: "Fuse" }, actor, "b", 6)).doc;
    assert.deepEqual(itemHistory(cleared, FUSE).map((row) => row.reason), ["Edited item details", "Category changed from Electrical to No category"]);
  });

  it("sends only edited fields", () => {
    const before = itemForm(sampleStockDocument(1).items[0]);
    assert.deepEqual(itemPatch(before, before), { ok: true, patch: {} });
    assert.deepEqual(itemPatch(before, { ...before, category: "Engine", cost: "12", reorderAt: "" }), { ok: true, patch: { category: "Engine", unitCostCents: 1200, minOnHand: null } });
    assert.equal(itemPatch(before, { ...before, name: "" }).ok, false);
    assert.equal(itemPatch(before, { ...before, minOrder: "x" }).ok, false);
  });
});

describe("categories on import", () => {
  const csv = "Name,Location,Qty,Category,Part Number\nA,S,1,lighting,\nB,S,1,Lighting,\nC,S,1,engine,\nSAMPLE 10A fuse,S,4,,SMP-FUSE-10";
  it("offers new names and saves them", () => {
    const base = sampleStockDocument(1);
    const catalog = knownCatalog(base);
    const { rows } = ok(readDraftRows(csv, "part", catalog));
    const checked = checkDraft(rows, catalog).rows;
    assert.deepEqual(newCategories(checked, catalog), [{ kind: "part", name: "lighting", rows: 2 }]);
    assert.equal(checked[2].values!.category, "Engine");
    assert.deepEqual(newCategories(checkDraft(withoutCategory(rows, "part", "LIGHTING"), catalog).rows, catalog), []);
    const { doc } = ok(commitDraft(base, rowsToSend(rows, checked), actor, "i", 9));
    assert.deepEqual(categoryRows(doc, "part").rows.find((row) => row.name === "lighting"), { name: "lighting", count: 2 });
    assert.deepEqual(reasons(doc), ["Added parts category lighting"]);
  });

  it("keeps suggested categories beside imported ones", () => {
    const base = emptyStockDocument(1);
    const catalog = knownCatalog(base);
    const { rows } = ok(readDraftRows("Name,Location,Qty,Category\nA,S,1,Winches\nB,S,1,brakes", "part", catalog));
    const checked = checkDraft(rows, catalog).rows;
    const { doc } = ok(commitDraft(base, rowsToSend(rows, checked), actor, "i", 9));
    assert.equal(categoryLists(doc).part.length, 11);
    assert.deepEqual(doc.items.map((row) => row.category), ["Winches", "Brakes"]);
  });
});

describe("categories over the API", () => {
  it("is for admins and shows in history", async () => {
    const fake = await fakeSupabase();
    setSupabaseFetchForTests(fake.fetcher);
    const restore = useEnv({ ...liveEnv, TECH_APP_SESSION_SECRET: "s" });
    resetStockStoreForTests();
    try {
      await (await openTarget("live", liveEnv)).write(DOC_KEYS.stock, sampleStockDocument(1), null);
      const req = (body?: unknown, who = "ryan-white", url = "/x", method = body ? "POST" : "GET") =>
        new Request(`http://localhost${url}`, { method, headers: { cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(who))}`, "idempotency-key": Math.random().toString(36) }, body: body ? JSON.stringify(body) : undefined });
      const ctx = { params: Promise.resolve({ id: FUSE }) };
      assert.equal((await categoriesApi.GET(req(undefined, "marlon-gray"))).status, 403);
      assert.equal((await categoriesApi.POST(req({ action: "add", kind: "part", name: "X" }, "marlon-gray"))).status, 403);
      assert.equal((await (await categoriesApi.GET(req())).json()).lists.part.rows.length, 3);
      assert.equal((await categoriesApi.POST(req({ action: "add", kind: "part", name: "Brakes" }))).status, 200);
      assert.equal((await categoriesApi.POST(req({ action: "nope" }))).status, 400);
      const renamed = await (await categoriesApi.POST(req({ action: "rename", kind: "part", name: "Electrical", to: "Wiring" }))).json();
      assert.equal(renamed.moved, 2);
      assert.ok((await (await stockApi.GET(req(undefined, "ryan-white", "/api/stock?next=1"))).json()).categories.part.includes("Brakes"));
      assert.equal((await itemApi.PATCH(req({ category: "Brakes" }, "ryan-white", "/x", "PATCH"), ctx)).status, 200);
      const seen = await (await itemApi.GET(req(), ctx)).json();
      assert.equal(seen.item.category, "Brakes");
      assert.ok(seen.categories.includes("Wiring"));
      assert.equal(seen.history.length, 2);
      const { history } = await (await historyApi.GET(req())).json();
      assert.deepEqual(history.map((row: { itemName: string }) => row.itemName), ["SAMPLE 10A fuse", "Categories", "Categories"]);
      assert.equal((await categoriesApi.POST(req({ action: "remove", kind: "part", name: "Brakes" }))).status, 200);
    } finally {
      restore();
      setSupabaseFetchForTests(null);
      resetStockStoreForTests();
      await fake.close();
    }
  });
});
