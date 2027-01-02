import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { receiveStock, useStock } from "@/lib/stock/catalog";
import {
  claimLocation,
  finishMonthlyCount,
  recordMonthlyCount,
  reviewCount,
  sessionProgress,
  setSessionStatus,
  snapshotChangeNote,
  startMonthlyCount,
} from "@/lib/stock/monthly";
import { sampleStockDocument as perVendorSample } from "@/lib/stock/sample";
import type { StockDocument } from "@/lib/stock/schema";

const ryan = { id: "ryan-white", name: "Ryan White", role: "admin" };
const marlon = { id: "marlon-gray", name: "Marlon Gray", role: "tech" };

// One combined count per item. Per-vendor counting is covered in vendor-lines.test.ts.
const sampleStockDocument = (now: number): StockDocument => {
  const doc = perVendorSample(now);
  return { ...doc, settings: { ...doc.settings, perVendorCounts: false } };
};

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

  it("keeps a receive recorded after an item is counted", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const sessionId = started.value.id;
    for (const line of started.value.lines) {
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, line.expectedQty, ryan, 20);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      doc = recorded.doc;
    }
    const received = receiveStock(doc, "sample-fuse-10a", 1, "Delivery", ryan, "recv-after", 30);
    assert.equal(received.ok, true);
    if (!received.ok) return;
    doc = received.doc;
    assert.equal(doc.items.find((item) => item.id === "sample-fuse-10a")?.qtyOnHand, 5);
    const review = reviewCount(doc, doc.countSessions[0]!);
    const fuseReview = review.find((row) => row.itemId === "sample-fuse-10a");
    assert.equal(fuseReview?.stockChanged, true);
    assert.match(fuseReview?.changeNote ?? "", /Stock changed during count \(\+1 received at /);
    assert.equal(fuseReview?.adjustedQty, 5);
    assert.equal(fuseReview?.difference, 0);
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin-recv-after", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    assert.equal(finished.doc.items.find((item) => item.id === "sample-fuse-10a")?.qtyOnHand, 5);
    const snap = finished.value.snapshot.lines.find((line) => line.itemId === "sample-fuse-10a");
    assert.equal(snap?.countedQty, 4);
    assert.equal(snap?.finalQty, 5);
    assert.equal(snap?.valueCents, 5 * 85);
    assert.match(snap?.changeNote ?? "", /Stock changed during count \(\+1 received at /);
  });

  it("keeps a use recorded after an item is counted", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const sessionId = started.value.id;
    for (const line of started.value.lines) {
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, line.expectedQty, ryan, 20);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      doc = recorded.doc;
    }
    const used = useStock(doc, "sample-fuse-10a", 1, "173128", "Customer job", marlon, "use-after", 30);
    assert.equal(used.ok, true);
    if (!used.ok) return;
    doc = used.doc;
    const review = reviewCount(doc, doc.countSessions[0]!);
    const fuseReview = review.find((row) => row.itemId === "sample-fuse-10a");
    assert.match(fuseReview?.changeNote ?? "", /-1 used at /);
    assert.equal(fuseReview?.adjustedQty, 3);
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin-use-after", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    assert.equal(finished.doc.items.find((item) => item.id === "sample-fuse-10a")?.qtyOnHand, 3);
    const snap = finished.value.snapshot.lines.find((line) => line.itemId === "sample-fuse-10a");
    assert.equal(snap?.finalQty, 3);
    assert.equal(snap?.valueCents, 3 * 85);
  });

  it("does not add a receive that happened before the item was counted", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const sessionId = started.value.id;
    const received = receiveStock(doc, "sample-fuse-10a", 2, "Delivery", ryan, "recv-before", 15);
    assert.equal(received.ok, true);
    if (!received.ok) return;
    doc = received.doc;
    for (const line of started.value.lines) {
      const qty = line.itemId === "sample-fuse-10a" ? 6 : line.expectedQty;
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, qty, ryan, 20);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      assert.equal(recorded.value.line.recountNeeded, false);
      doc = recorded.doc;
    }
    const review = reviewCount(doc, doc.countSessions[0]!);
    const fuseReview = review.find((row) => row.itemId === "sample-fuse-10a");
    assert.equal(fuseReview?.stockChanged, true);
    assert.equal(fuseReview?.currentQty, 6);
    assert.equal(fuseReview?.countedQty, 6);
    assert.equal(fuseReview?.adjustedQty, 6);
    assert.equal(fuseReview?.difference, 0);
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin-recv-before", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    assert.equal(finished.doc.items.find((item) => item.id === "sample-fuse-10a")?.qtyOnHand, 6);
  });

  it("flags a pause, receive, and later count that no longer matches current stock", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const sessionId = started.value.id;
    const paused = setSessionStatus(doc, sessionId, "paused", 11);
    assert.equal(paused.ok, true);
    if (!paused.ok) return;
    doc = paused.doc;
    const received = receiveStock(doc, "sample-zero-solenoid", 1, "Delivery", ryan, "recv-pause", 12);
    assert.equal(received.ok, true);
    if (!received.ok) return;
    doc = received.doc;
    const resumed = setSessionStatus(doc, sessionId, "open", 13);
    assert.equal(resumed.ok, true);
    if (!resumed.ok) return;
    doc = resumed.doc;
    for (const line of started.value.lines) {
      const qty = line.itemId === "sample-zero-solenoid" ? 0 : line.expectedQty;
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, qty, ryan, 20);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      doc = recorded.doc;
    }
    const review = reviewCount(doc, doc.countSessions[0]!);
    const solenoid = review.find((row) => row.itemId === "sample-zero-solenoid");
    assert.equal(solenoid?.stockChanged, true);
    assert.match(solenoid?.changeNote ?? "", /Stock changed during count \(\+1 received at /);
    assert.match(solenoid?.changeNote ?? "", /by Ryan White\)/);
    assert.equal(solenoid?.currentQty, 1);
    assert.equal(solenoid?.countedQty, 0);
    assert.equal(solenoid?.difference, -1);
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin-pause", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    assert.equal(finished.doc.items.find((item) => item.id === "sample-zero-solenoid")?.qtyOnHand, 0);
  });

  it("keeps a receive made while the count is paused after the item was counted", () => {
    let doc = sampleStockDocument(1);
    const started = startMonthlyCount(doc, ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    doc = started.doc;
    const sessionId = started.value.id;
    const counted = recordMonthlyCount(doc, sessionId, "sample-fuse-10a", 4, ryan, 20);
    assert.equal(counted.ok, true);
    if (!counted.ok) return;
    doc = counted.doc;
    const paused = setSessionStatus(doc, sessionId, "paused", 21);
    assert.equal(paused.ok, true);
    if (!paused.ok) return;
    doc = paused.doc;
    const received = receiveStock(doc, "sample-fuse-10a", 1, "Delivery", ryan, "recv-paused", 22);
    assert.equal(received.ok, true);
    if (!received.ok) return;
    doc = received.doc;
    const resumed = setSessionStatus(doc, sessionId, "open", 23);
    assert.equal(resumed.ok, true);
    if (!resumed.ok) return;
    doc = resumed.doc;
    for (const line of doc.countSessions[0]!.lines) {
      if (line.countedQty != null) continue;
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, line.expectedQty, ryan, 24);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      doc = recorded.doc;
    }
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin-paused-recv", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    assert.equal(finished.doc.items.find((item) => item.id === "sample-fuse-10a")?.qtyOnHand, 5);
  });

  it("saves the same movement list on the summary that Review showed", () => {
    const started = startMonthlyCount(sampleStockDocument(1), ryan, { includeSupplies: false }, 10);
    assert.equal(started.ok, true);
    if (!started.ok) return;
    const sessionId = started.value.id;
    const received = receiveStock(started.doc, "sample-fuse-10a", 3, "Delivery", ryan, "sum-recv", 15);
    assert.equal(received.ok, true);
    if (!received.ok) return;
    let doc: StockDocument = received.doc;
    for (const line of started.value.lines) {
      const qty = line.itemId === "sample-fuse-10a" ? 6 : line.expectedQty;
      const recorded = recordMonthlyCount(doc, sessionId, line.itemId, qty, ryan, 20);
      assert.equal(recorded.ok, true);
      if (!recorded.ok) return;
      doc = recorded.doc;
    }
    const used = useStock(doc, "sample-fuse-10a", 1, "", "", marlon, "sum-use", 30);
    assert.equal(used.ok, true);
    if (!used.ok) return;
    doc = used.doc;
    const review = reviewCount(doc, doc.countSessions[0]!).find((row) => row.itemId === "sample-fuse-10a");
    const finished = finishMonthlyCount(doc, sessionId, ryan, "fin-sum", 40);
    assert.equal(finished.ok, true);
    if (!finished.ok) return;
    const snapshot = finished.value.snapshot;
    const line = snapshot.lines.find((row) => row.itemId === "sample-fuse-10a")!;
    assert.equal(line.expectedQty, 4);
    assert.equal(line.difference, -1);
    assert.match(line.changeNote ?? "", /\+3 received at .* by Ryan White; -1 used at .* by Marlon Gray\)$/);
    assert.equal(line.changeNote, review?.changeNote);
    const untouched = snapshot.lines.find((row) => row.itemId === "sample-jose-filter")!;
    assert.equal(untouched.changeNote, null);

    // Summaries saved before this field existed read the same list from the ledger.
    const later = receiveStock(finished.doc, "sample-fuse-10a", 9, "", ryan, "sum-later", 50);
    assert.equal(later.ok, true);
    if (!later.ok) return;
    const { changeNote, ...legacy } = line;
    assert.equal(snapshotChangeNote(later.doc, snapshot, legacy), changeNote);
    assert.equal(snapshotChangeNote(later.doc, snapshot, line), changeNote);
  });
});
