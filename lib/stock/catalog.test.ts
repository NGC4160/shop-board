import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countStock, createItem, findByBarcode, listItems, receiveStock, undoMovement, useStock } from "@/lib/stock/catalog";
import { dollarsToCents } from "@/lib/stock/money";
import { migrateStockDocument, rollbackStockDocument } from "@/lib/stock/migrations";
import { sampleStockDocument } from "@/lib/stock/sample";
import { emptyStockDocument } from "@/lib/stock/schema";
import { formatChicago } from "@/lib/stock/time";

const actor = { id: "ryan-white", name: "Ryan White", role: "admin" };

describe("stock catalog", () => {
  it("stores cost as integer cents and keeps unicode names", () => {
    assert.equal(dollarsToCents("$12.50"), 1250);
    const doc = sampleStockDocument(1);
    const names = doc.items.map((item) => item.name);
    assert.ok(names.includes("O'Brien 48V charge cable 🔋"));
    assert.ok(names.includes("José air filter"));
    const cable = doc.items.find((item) => item.id === "sample-obrien-cable");
    assert.equal(cable?.unitCostCents, 2499);
  });

  it("receives, uses, counts, and undoes", () => {
    let doc = sampleStockDocument(1);
    const received = receiveStock(doc, "sample-fuse-10a", 2, "Box came in", actor, "k1", 10);
    assert.equal(received.ok, true);
    if (!received.ok) return;
    doc = received.doc;
    assert.equal(received.value.item.qtyOnHand, 6);
    const used = useStock(doc, "sample-fuse-10a", 1, "173128", "", actor, "k2", 11);
    assert.equal(used.ok, true);
    if (!used.ok) return;
    doc = used.doc;
    assert.equal(used.value.item.qtyOnHand, 5);
    const counted = countStock(doc, "sample-fuse-10a", 4, "", actor, "k3", 12);
    assert.equal(counted.ok, true);
    if (!counted.ok) return;
    doc = counted.doc;
    const undone = undoMovement(doc, counted.value.movement.id, actor, "k4", 13);
    assert.equal(undone.ok, true);
    if (!undone.ok) return;
    assert.equal(undone.value.item.qtyOnHand, 5);
  });

  it("finds a barcode and keeps supplies separate", () => {
    const doc = sampleStockDocument(1);
    assert.equal(findByBarcode(doc, "012345678905")[0]?.id, "sample-fuse-10a");
    assert.equal(listItems(doc, { q: "jose" })[0]?.name, "José air filter");
    assert.equal(listItems(doc, { kind: "part" }).every((item) => item.kind === "part"), true);
    assert.equal(listItems(doc, { kind: "supply" }).every((item) => item.kind === "supply"), true);
  });

  it("migrates forward and rolls back", () => {
    const v1 = { ...emptyStockDocument(1), version: 1 };
    const up = migrateStockDocument(v1, 2);
    assert.equal(up.ok, true);
    if (!up.ok) return;
    assert.equal(up.doc.version, 2);
    assert.equal(up.doc.settings.blindCount, true);
    const down = rollbackStockDocument(up.doc, 1);
    assert.equal(down.ok, true);
    if (!down.ok) return;
    assert.equal(down.doc.version, 1);
  });

  it("shows Chicago time", () => {
    const label = formatChicago(Date.UTC(2027, 0, 1, 18, 0));
    assert.match(label, /CT$/);
  });

  it("creates an item with a stable id", () => {
    const created = createItem(emptyStockDocument(1), { name: "O'Brien clip", kind: "part", unitCostCents: 40 }, actor, "c1", 2);
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.value.name, "O'Brien clip");
    assert.equal(created.value.unitCostCents, 40);
    assert.ok(created.value.id);
  });
});
