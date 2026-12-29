import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PART_STATUS_CHIP,
  PART_STATUSES,
  SAMPLE_PART_LINE,
  filterParts,
  inferCarrier,
  isArrivedPartStatus,
  isPartStatus,
  isShopReceivedPartStatus,
  mergePartLine,
  partIdError,
  parsePartIdInput,
  removePartLine,
  sanitizeLoadedParts,
  sanitizePartLine,
  sortParts,
  summarizeParts,
  trackingUrl,
  upsertPartLine,
} from "./parts.ts";

describe("sanitize and upsert", () => {
  it("requires a stable id and ignores a jobs field on a line", () => {
    assert.equal(sanitizePartLine({ customerName: "Nope" }), null);
    assert.equal(partIdError(""), "Part id is required");
    const line = sanitizePartLine({
      id: "po-1",
      customerName: "SAMPLE Customer",
      jobNumber: "SAMPLE",
      partDescription: "Example cable",
      status: "Shipped",
      jobs: [{ id: "should-not-become-a-job" }],
    });
    assert.ok(line);
    assert.equal(line.id, "po-1");
    assert.equal(line.status, "Shipped");
    assert.equal("jobs" in line, false);
  });

  it("upserts by id without inventing a second row", () => {
    const first = upsertPartLine([], {
      id: "line-1",
      customerName: "SAMPLE Customer",
      partDescription: "Example solenoid",
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const second = upsertPartLine(first.parts, {
      id: "line-1",
      status: "Shipped",
      carrier: "ups",
      trackingNumber: "1Z999AA10123456784",
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.equal(second.parts.length, 1);
    assert.equal(second.line.customerName, "SAMPLE Customer");
    assert.equal(second.line.status, "Shipped");
    assert.equal(second.line.carrier, "UPS");
    assert.equal(second.line.trackingNumber, "1Z999AA10123456784");
  });

  it("removes one line by id and leaves the rest", () => {
    const first = upsertPartLine([], {
      id: "line-keep",
      customerName: "SAMPLE Keep",
      partDescription: "Example solenoid",
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const second = upsertPartLine(first.parts, {
      id: "line-drop",
      customerName: "SAMPLE Drop",
      partDescription: "Example charger",
      status: "Received",
    });
    assert.equal(second.ok, true);
    if (!second.ok) return;
    const removed = removePartLine(second.parts, { id: "line-drop" });
    assert.equal(removed.ok, true);
    if (!removed.ok) return;
    assert.equal(removed.removed.id, "line-drop");
    assert.equal(removed.parts.length, 1);
    assert.equal(removed.parts[0]?.id, "line-keep");
    assert.equal(removed.parts[0]?.customerName, "SAMPLE Keep");
    assert.equal(removePartLine(removed.parts, "line-drop").ok, false);
    assert.equal(parsePartIdInput("").ok, false);
    assert.equal(parsePartIdInput({ id: "has space" }).ok, false);
    assert.equal(parsePartIdInput({ id: "line-keep" }).ok, true);
  });

  it("accepts Checked in after Received and does not drop the line", () => {
    assert.deepEqual([...PART_STATUSES], [
      "Requested",
      "Pulled from stock - deduct",
      "Ordered",
      "Shipped",
      "Out for delivery",
      "Delivered",
      "Received",
      "Checked in",
      "Problem",
    ]);
    assert.equal(isPartStatus("Requested"), true);
    assert.equal(isPartStatus("Pulled from stock - deduct"), true);
    assert.equal(isPartStatus("Checked in"), true);
    assert.equal(isPartStatus("Received"), true);
    assert.equal(isPartStatus("Overnighted"), false);
    assert.equal(PART_STATUS_CHIP["Checked in"], "bg-chip-check text-chip-check-fg");
    assert.notEqual(PART_STATUS_CHIP["Checked in"], PART_STATUS_CHIP.Received);

    const created = upsertPartLine([], {
      id: "line-check",
      customerName: "SAMPLE Customer",
      partDescription: "Example solenoid",
      status: "Received",
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const checked = upsertPartLine(created.parts, {
      id: "line-check",
      status: "Checked in",
    });
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    assert.equal(checked.parts.length, 1);
    assert.equal(checked.line.status, "Checked in");
    assert.equal(checked.line.customerName, "SAMPLE Customer");
    assert.equal(checked.line.partDescription, "Example solenoid");

    const loaded = sanitizePartLine({
      id: "line-check",
      customerName: "SAMPLE Customer",
      partDescription: "Example solenoid",
      status: "Checked in",
    });
    assert.ok(loaded);
    assert.equal(loaded.status, "Checked in");
  });

  it("stores Delivered as sent and does not alias it to Received", () => {
    const deliveredIndex = PART_STATUSES.indexOf("Delivered");
    assert.equal(PART_STATUSES[deliveredIndex - 1], "Out for delivery");
    assert.equal(PART_STATUSES[deliveredIndex + 1], "Received");
    assert.equal(isPartStatus("Delivered"), true);
    assert.equal(isArrivedPartStatus("Delivered"), true);
    assert.equal(isShopReceivedPartStatus("Delivered"), false);
    assert.equal(isArrivedPartStatus("Received"), true);
    assert.equal(isShopReceivedPartStatus("Received"), true);
    assert.equal(isShopReceivedPartStatus("Checked in"), true);
    assert.equal(isArrivedPartStatus("Out for delivery"), false);
    assert.equal(PART_STATUS_CHIP.Delivered, "bg-chip-delivered text-chip-delivered-fg");
    assert.notEqual(PART_STATUS_CHIP.Delivered, PART_STATUS_CHIP["Out for delivery"]);
    assert.notEqual(PART_STATUS_CHIP.Delivered, PART_STATUS_CHIP.Received);
    assert.notEqual(PART_STATUS_CHIP.Delivered, PART_STATUS_CHIP.Shipped);

    const created = upsertPartLine([], {
      id: "line-delivered",
      customerName: "SAMPLE Customer",
      partDescription: "Example charger",
      status: "  Delivered  ",
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.line.status, "Delivered");
    assert.notEqual(created.line.status, "Received");
    assert.notEqual(created.line.status, "Ordered");

    const loaded = sanitizeLoadedParts(created.parts);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0]?.status, "Delivered");

    const fromReceived = upsertPartLine(created.parts, {
      id: "line-delivered",
      status: "Received",
    });
    assert.equal(fromReceived.ok, true);
    if (!fromReceived.ok) return;
    assert.equal(fromReceived.line.status, "Received");

    const back = upsertPartLine(fromReceived.parts, {
      id: "line-delivered",
      status: "Delivered",
    });
    assert.equal(back.ok, true);
    if (!back.ok) return;
    assert.equal(back.line.status, "Delivered");
    assert.equal(back.line.customerName, "SAMPLE Customer");
    assert.equal(back.line.partDescription, "Example charger");

    for (const status of ["Ordered", "Shipped", "Out for delivery", "Checked in", "Problem"] as const) {
      const kept = upsertPartLine(back.parts, { id: "line-delivered", status });
      assert.equal(kept.ok, true);
      if (!kept.ok) return;
      assert.equal(kept.line.status, status);
    }
  });

  it("counts Delivered as arrived and not yet received by the shop", () => {
    const summary = summarizeParts([
      { status: "Ordered" },
      { status: "Shipped" },
      { status: "Out for delivery" },
      { status: "Delivered" },
      { status: "Delivered" },
      { status: "Received" },
      { status: "Checked in" },
      { status: "Problem" },
    ]);
    assert.deepEqual(summary, { total: 8, arrived: 4, shopReceived: 2, delivered: 2 });
  });

  it("drops unknown statuses and leftover expected-date phrases", () => {
    const line = mergePartLine(SAMPLE_PART_LINE, {
      status: "Overnighted" as never,
      expectedDate: "this week",
      note: "  short note  ",
    });
    assert.equal(line.status, "Ordered");
    assert.equal(line.expectedDate, "");
    assert.equal(line.note, "short note");
  });

  it("keeps only the first copy of a duplicate id", () => {
    const parts = sanitizeLoadedParts([
      { ...SAMPLE_PART_LINE, id: "dup" },
      { ...SAMPLE_PART_LINE, id: "dup", customerName: "Other" },
      { customerName: "Missing id" },
    ]);
    assert.equal(parts.length, 1);
    assert.equal(parts[0]?.customerName, "SAMPLE Customer");
  });
});

describe("tracking links", () => {
  it("links USPS, UPS, and FedEx when a number is present", () => {
    assert.equal(
      trackingUrl("USPS", "9400111899223456789012"),
      "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223456789012",
    );
    assert.equal(
      trackingUrl("UPS", "1Z999AA10123456784"),
      "https://www.ups.com/track?tracknum=1Z999AA10123456784",
    );
    assert.equal(
      trackingUrl("FedEx", "123456789012"),
      "https://www.fedex.com/fedextrack/?trknbr=123456789012",
    );
    assert.equal(trackingUrl("UPS", ""), null);
    assert.equal(inferCarrier("1Z999AA10123456784"), "UPS");
    assert.equal(inferCarrier("9400111899223456789012"), "USPS");
    assert.equal(inferCarrier("123456789012"), "FedEx");
    assert.equal(trackingUrl("", "1Z999AA10123456784")?.includes("ups.com"), true);
  });
});

describe("filter, search, and sort", () => {
  const rows = [
    { ...SAMPLE_PART_LINE, id: "a", customerName: "SAMPLE Alpha", jobNumber: "S-1", status: "Received" as const, expectedDate: "2026-10-01" },
    { ...SAMPLE_PART_LINE, id: "b", customerName: "SAMPLE Beta", jobNumber: "S-2", status: "Shipped" as const, expectedDate: "2026-10-08" },
    { ...SAMPLE_PART_LINE, id: "c", customerName: "SAMPLE Gamma", jobNumber: "S-9", status: "Problem" as const, expectedDate: "" },
    { ...SAMPLE_PART_LINE, id: "d", customerName: "SAMPLE Delta", jobNumber: "S-4", status: "Checked in" as const, expectedDate: "2026-09-20" },
    { ...SAMPLE_PART_LINE, id: "e", customerName: "SAMPLE Echo", jobNumber: "S-3", status: "Delivered" as const, expectedDate: "2026-10-02" },
    { ...SAMPLE_PART_LINE, id: "f", customerName: "SAMPLE Foxtrot", jobNumber: "S-5", status: "Out for delivery" as const, expectedDate: "2026-10-03" },
  ];

  it("filters by status and searches customer or job", () => {
    assert.equal(filterParts(rows, { status: "Shipped", search: "" }).length, 1);
    assert.equal(filterParts(rows, { status: "Delivered", search: "" })[0]?.id, "e");
    assert.equal(filterParts(rows, { status: "Checked in", search: "" })[0]?.id, "d");
    assert.equal(filterParts(rows, { status: "all", search: "beta" })[0]?.id, "b");
    assert.equal(filterParts(rows, { status: "", search: "s-9" })[0]?.id, "c");
    assert.equal(filterParts(rows, { status: "Ordered", search: "beta" }).length, 0);
  });

  it("sorts incoming work before delivered, then received, then checked in last", () => {
    const sorted = sortParts(rows);
    assert.deepEqual(sorted.map((row) => row.id), ["f", "b", "c", "e", "a", "d"]);
  });
});
