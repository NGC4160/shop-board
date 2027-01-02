import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as countsApi from "../../app/api/stock/count/route.ts";
import * as snapshotApi from "../../app/api/stock/snapshots/[id]/route.ts";
import { DOC_KEYS, openTarget } from "../supabase/cli.ts";
import { setSupabaseFetchForTests } from "../supabase/client.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { fakeSupabase, liveEnv } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { createItem } from "./catalog.ts";
import { formatCents, inventoryValue } from "./money.ts";
import { finishMonthlyCount, recordMonthlyCount, startMonthlyCount } from "./monthly.ts";
import { emptyStockDocument, type StockDocument } from "./schema.ts";
import { resetStockStoreForTests } from "./store.ts";

const actor = { id: "ryan-white", name: "Ryan White", role: "admin" };

function finished(rows: [kind: "part" | "supply", qty: number, cents: number | null][], includeSupplies = true) {
  let doc: StockDocument = emptyStockDocument(1);
  rows.forEach(([kind, qtyOnHand, unitCostCents], i) => {
    const made = createItem(doc, { kind, name: `Item ${i}`, qtyOnHand, unitCostCents }, actor, `c${i}`, 2);
    if (!made.ok) throw new Error(made.error);
    doc = made.doc;
  });
  const started = startMonthlyCount(doc, actor, { monthKey: "2027-01", includeSupplies }, 10);
  if (!started.ok) throw new Error(started.error);
  doc = started.doc;
  for (const line of started.value.lines) {
    const saved = recordMonthlyCount(doc, started.value.id, line.itemId, line.expectedQty, actor, 20, false, line.lineId);
    if (!saved.ok) throw new Error(saved.error);
    doc = saved.doc;
  }
  const done = finishMonthlyCount(doc, started.value.id, actor, "f", 30);
  if (!done.ok) throw new Error(done.error);
  return { doc: done.doc, snapshot: done.value.snapshot };
}

const ROWS: Parameters<typeof finished>[0] = [["part", 10, 26000], ["part", 1, 5730], ["supply", 2, 13843], ["supply", 5, null]];

describe("month-end inventory value", () => {
  it("adds parts and shop supplies into the total", () => {
    const { snapshot } = finished(ROWS);
    assert.equal(snapshot.partsValueCents, 265730);
    assert.equal(snapshot.suppliesValueCents, 27686);
    assert.equal(snapshot.totalValueCents, 293416);
    assert.equal(formatCents(snapshot.totalValueCents), "$2,934.16");
    assert.equal(snapshot.totalValueCents, snapshot.lines.reduce((sum, line) => sum + line.valueCents, 0));
  });

  it("stays exact with fractional quantities and without supplies", () => {
    const { snapshot } = finished([["part", 0.5, 333], ["supply", 1.5, 999], ["supply", 0.25, 101]]);
    assert.equal(snapshot.totalValueCents, snapshot.partsValueCents + snapshot.suppliesValueCents);
    assert.equal(snapshot.suppliesValueCents, 1499 + 25);
    const partsOnly = finished(ROWS, false).snapshot;
    assert.deepEqual([partsOnly.suppliesValueCents, partsOnly.totalValueCents], [0, 265730]);
    assert.deepEqual(inventoryValue(undefined, 5), { partsCents: 0, suppliesCents: 5, totalCents: 5 });
  });

  it("serves dollar labels to admins and hides values from techs", async () => {
    const fake = await fakeSupabase();
    setSupabaseFetchForTests(fake.fetcher);
    const restore = useEnv({ ...liveEnv, TECH_APP_SESSION_SECRET: "s" });
    resetStockStoreForTests();
    try {
      const { doc, snapshot } = finished(ROWS);
      await (await openTarget("live", liveEnv)).write(DOC_KEYS.stock, doc, null);
      const req = (who: string) => new Request("http://localhost/x", { headers: { cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(who))}` } });
      const read = async (who: string, id = snapshot.id) => (await snapshotApi.GET(req(who), { params: Promise.resolve({ id }) })).json();
      const admin = (await read("ryan-white")).snapshot;
      assert.deepEqual([admin.partsValueLabel, admin.suppliesValueLabel, admin.totalValueLabel], ["$2,657.30", "$276.86", "$2,934.16"]);
      const tech = (await read("marlon-gray")).snapshot;
      assert.deepEqual([tech.totalValueLabel, tech.partsValueCents, tech.suppliesValueCents, tech.totalValueCents, tech.inventoryAssetCompareCents], ["", 0, 0, 0, 0]);
      assert.equal((await (await countsApi.GET(req("marlon-gray"))).json()).snapshots[0].totalValueCents, 0);
      assert.equal((await read("ryan-white", "nope")).error, "That month-end summary was not found");
    } finally {
      restore();
      setSupabaseFetchForTests(null);
      resetStockStoreForTests();
      await fake.close();
    }
  });
});
