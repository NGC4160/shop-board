import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  claimLocation,
  finishMonthlyCount,
  recordMonthlyCount,
  sessionProgress,
  startMonthlyCount,
} from "@/lib/stock/monthly";
import { sampleStockDocument } from "@/lib/stock/sample";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const marlon = { id: "marlon-gray", name: "Marlon Gray", role: "tech" };

describe("monthly count", () => {
  it("starts a blind count, splits by location, and does not double-count", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: true }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    assert.equal(started.value.blindCount, true);
    const sessionId = started.value.id;
    const claimed = claimLocation(doc, sessionId, "Aisle 1 / Bay A / Level 2", ryan, 11);
    assert.equal(claimed.ok, true);
    if (!claimed.ok) return;
    doc = claimed.doc;
    const blocked = claimLocation(doc, sessionId, "Aisle 1 / Bay A / Level 2", marlon, 12);
    assert.equal(blocked.ok, false);
    const counted = recordMonthlyCount(doc, sessionId, "sample-fuse-10a", 4, ryan, 13);
    assert.equal(counted.ok, true);
    if (!counted.ok) return;
    doc = counted.doc;
    const again = recordMonthlyCount(doc, sessionId, "sample-fuse-10a", 3, marlon, 14);
    assert.equal(again.ok, false);
    if (again.ok) return;
    assert.match(again.error, /Already counted by Ryan White: 4/);
    const kept = recordMonthlyCount(doc, sessionId, "sample-fuse-10a", 3, marlon, 15, true);
    assert.equal(kept.ok, true);
  });

  it("walks parts in shelf order", () => {
    const started = startMonthlyCount(sampleStockDocument(1), ryan, { includeSupplies: true }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const shelves = started.value.lines.filter((line) => line.kind === "part").map((line) => line.location);
    const sorted = [...shelves].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }));
    assert.deepEqual(shelves, sorted);
  });

  it("does not flag a 1-unit difference", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const zero = started.value.lines.find((line) => line.expectedQty === 0);
    const line = zero ?? started.value.lines[0]!;
    const counted = recordMonthlyCount(doc, started.value.id, line.itemId, line.expectedQty + 1, ryan, 11);
    assert.equal(counted.ok, true);
    if (!counted.ok) return;
    assert.equal(counted.value.line.recountNeeded, false);
  });

  it("flags a big difference, then finishes into a QBO-shaped snapshot", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const sessionId = started.value.id;
    for (const line of started.value.lines.filter((row) => row.kind === "part")) {
      const qty = line.itemId === "sample-fuse-10a" ? 20 : line.expectedQty;
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, qty, ryan, 20);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      doc = recorded.doc;
    }
    const session = doc.countSessions[0]!;
    assert.ok(sessionProgress(session).recounts >= 1);
    const blocked = finishMonthlyCount(doc, sessionId, ryan, "fin1", 30);
    assert.equal(blocked.ok, false);
    const recounted = recordMonthlyCount(doc, sessionId, "sample-fuse-10a", 20, ryan, 31);
    assert.equal(recounted.ok, true);
    if (!recounted.ok) return;
    doc = recounted.doc;
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin2", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    assert.equal(finished.value.snapshot.qbo.accountName, "Inventory Asset");
    assert.equal(finished.value.snapshot.inventoryAssetCompareCents, finished.value.snapshot.partsValueCents);
    assert.ok(finished.value.snapshot.partsValueCents > 0);
    const fuse = finished.doc.items.find((item) => item.id === "sample-fuse-10a");
    assert.equal(fuse?.qtyOnHand, 20);
  });
});
