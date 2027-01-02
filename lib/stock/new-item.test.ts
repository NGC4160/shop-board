import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import * as stockApi from "../../app/api/stock/route.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { useEnv } from "../testing/fakes.ts";
import { createItemWithCount, itemHistory } from "./catalog.ts";
import { parseWholeQty } from "./new-item.ts";
import { emptyStockDocument } from "./schema.ts";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const create = (draft: Record<string, unknown>) => createItemWithCount(emptyStockDocument(1), { name: "Rags", kind: "supply", ...draft }, ryan, "k", 50);

describe("starting count", () => {
  it("accepts whole numbers and blanks only", () => {
    for (const blank of ["", "  ", null, undefined]) assert.deepEqual(parseWholeQty(blank, "X"), { ok: true, value: null });
    assert.deepEqual(parseWholeQty(" 12 ", "X"), { ok: true, value: 12 });
    assert.deepEqual(parseWholeQty(0, "X"), { ok: true, value: 0 });
    for (const bad of ["-1", -1, "1.5", 1.5, "abc", "1e3", "0x10", true, [], {}, 2_000_000, Infinity]) assert.equal(parseWholeQty(bad, "X").ok, false, String(bad));
  });

  it("records one starting-count movement in the same write", () => {
    const result = create({ startingCount: "8", reorderAt: "3" });
    assert.ok(result.ok);
    assert.equal(result.doc.revision, 1);
    assert.deepEqual([result.value.qtyOnHand, result.value.minOnHand, result.value.ngcNumber], [8, 3, "NGC-S-00001"]);
    const history = itemHistory(result.doc, result.value.id);
    assert.deepEqual(history.map((m) => [m.reason, m.qtyBefore, m.qtyAfter, m.actorName]), [["Starting count", 0, 8, "Ryan White"], ["Created item", 0, 0, "Ryan White"]]);
  });

  it("starts at 0 with no extra movement when blank", () => {
    const result = create({ startingCount: "", reorderAt: null });
    assert.ok(result.ok);
    assert.deepEqual([result.value.qtyOnHand, result.value.minOnHand], [0, null]);
    assert.deepEqual(result.doc.movements.map((m) => m.reason), ["Created item"]);
  });

  it("rejects bad numbers", () => {
    assert.deepEqual(create({ startingCount: "2.5" }), { ok: false, error: "Starting count must be a whole number, 0 or more", status: 400 });
    assert.deepEqual(create({ reorderAt: -2 }), { ok: false, error: "Reorder at must be a whole number, 0 or more", status: 400 });
  });
});

describe("add item API", () => {
  let dir = "";
  let restore = () => {};
  before(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "ngc-new-"));
    restore = useEnv({ STOCK_DATA_DIR: dir, STOCK_SEED_SAMPLE: "1", TECH_APP_SESSION_SECRET: "s" });
  });
  after(async () => {
    restore();
    await rm(dir, { recursive: true, force: true });
  });
  const headers = (key = "k") => ({ cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession("christine-white"))}`, "idempotency-key": key });
  const next = async () => (await (await stockApi.GET(new Request("http://localhost/api/stock?next=1", { headers: headers() }))).json()).nextNgcNumbers;
  const post = (body: unknown, key: string) => stockApi.POST(new Request("http://localhost/api/stock", { method: "POST", headers: headers(key), body: JSON.stringify(body) }));

  it("validates, saves once, and assigns the previewed number", async () => {
    assert.deepEqual(await next(), { part: "NGC-P-00005", supply: "NGC-S-00003" });
    assert.equal((await post({ name: "Rags", kind: "supply", startingCount: "many" }, "a")).status, 400);
    const body = { name: "Rags", kind: "supply", startingCount: 6, reorderAt: 2 };
    const saved = await (await post(body, "b")).json();
    assert.deepEqual([saved.item.ngcNumber, saved.item.qtyOnHand, saved.item.minOnHand], ["NGC-S-00003", 6, 2]);
    assert.equal((await (await post(body, "b")).json()).item.id, saved.item.id);
    assert.equal((await next()).supply, "NGC-S-00004");
  });
});
