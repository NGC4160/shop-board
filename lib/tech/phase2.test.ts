import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  boardFeedFromRecords,
  cartScopeUrl,
  curtisPickupBlock,
  emptyJobRecord,
  formatFindingsNote,
  formatLaborClock,
  laborMinutes,
  looksLikeOemLithium,
} from "./phase2.ts";

describe("phase 2 tech rules", () => {
  it("requires Curtis scans only when the cart is Curtis-equipped", () => {
    const record = emptyJobRecord("173901");
    assert.match(curtisPickupBlock(record) ?? "", /Curtis controller/);
    record.curtisEquipped = false;
    assert.equal(curtisPickupBlock(record), null);
    record.curtisEquipped = true;
    assert.match(curtisPickupBlock(record) ?? "", /before scan/);
    record.photos = [
      { id: "a", kind: "curtis-before", itemId: "", contentType: "image/jpeg", createdAt: 1, personName: "Marlon Gray" },
      { id: "b", kind: "curtis-after", itemId: "", contentType: "image/jpeg", createdAt: 2, personName: "Marlon Gray" },
    ];
    assert.equal(curtisPickupBlock(record), null);
  });

  it("builds a CartScope link and a price-free Front Desk note", () => {
    assert.equal(
      cartScopeUrl("SAMPLE Rivera", "173901"),
      "https://cart-scope.vercel.app/?lastName=Rivera&job=173901",
    );
    const record = emptyJobRecord("173901");
    record.inspection[1] = { id: "steering", result: "fail", note: "Pulls left", photoIds: ["p1"] };
    const note = formatFindingsNote({
      jobNumber: "173901",
      customerName: "SAMPLE Rivera",
      techName: "Marlon Gray",
      record,
    });
    assert.match(note, /FRONT DESK/);
    assert.match(note, /Is the steering straight\?: FAIL/);
    assert.equal(note.includes("$"), false);
    assert.equal(looksLikeOemLithium("Club Car Tempo OEM lithium"), true);
  });

  it("totals labor minutes and board feed rows without photos", () => {
    const record = emptyJobRecord("173901");
    record.clock = [{ personId: "marlon-gray", personName: "Marlon Gray", startedAt: 0, endedAt: 90 * 60000 }];
    assert.equal(laborMinutes(record.clock), 90);
    const feed = boardFeedFromRecords([record], 90 * 60000);
    assert.deepEqual(feed, [
      { jobNumber: "173901", status: "In Progress", laborMinutes: 90, clockedOn: false },
    ]);
    assert.equal(JSON.stringify(feed).includes("photo"), false);
    const short = emptyJobRecord("173901");
    short.clock = [{ personId: "marlon-gray", personName: "Marlon Gray", startedAt: 0, endedAt: 20_000 }];
    assert.equal(laborMinutes(short.clock), 1);
    short.clock = [{ personId: "marlon-gray", personName: "Marlon Gray", startedAt: 0, endedAt: null }];
    assert.equal(formatLaborClock(short.clock, 65_000), "0h 01m 05s");
  });
});
