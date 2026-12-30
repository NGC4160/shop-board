import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  estimateIdsFromJob,
  optionsIncludeApproval,
  pipelineMeansApproved,
} from "./approved-work.ts";
import { formatPullNote, matchStock, pullBoardNote } from "./parts-actions.ts";

describe("tech parts actions", () => {
  it("shows pull only from on-hand stock and treats zero or unknown parts as not pullable", () => {
    const items = [
      { name: "Club Car Precedent brake cable, 39in", location: "A", qtyOnHand: 4, partNumber: "CBL-092" },
      { name: "SAMPLE 10A fuse", location: "B", qtyOnHand: 0, partNumber: "FUSE-10" },
    ];
    assert.equal(matchStock(items, "Club Car Precedent brake cable, 39in").qtyOnHand, 4);
    assert.equal(matchStock(items, "CBL-092").qtyOnHand, 4);
    assert.equal(matchStock(items, "SAMPLE 10A fuse").qtyOnHand, 0);
    assert.equal(matchStock(items, "SAMPLE 10A fuse").stocked, true);
    assert.equal(matchStock(items, "unknown widget").stocked, false);
    assert.equal(matchStock(items, "brake cable").name, "Club Car Precedent brake cable, 39in");
    assert.equal(matchStock(items, "brake cable").ambiguous, false);
  });

  it("writes a price-free pull note with part, qty, tech, and time", () => {
    const note = formatPullNote({
      part: "48V solenoid 400A",
      quantity: 1,
      techName: "Marlon Gray",
      jobNumber: "173901",
      at: Date.parse("2026-12-29T15:10:00.000Z"),
    });
    assert.match(note, /Part: 48V solenoid 400A/);
    assert.match(note, /Qty: 1/);
    assert.match(note, /Tech: Marlon Gray/);
    assert.match(note, /Time: 2026-12-29 09:10 CT/);
    assert.equal(/\$|price|cost/i.test(note), false);
    assert.match(pullBoardNote({ quantity: 1, techName: "Marlon Gray", at: Date.parse("2026-12-29T15:10:00.000Z") }), /Deduct from inventory sheet/);
  });

  it("allows pull from stock only when the part is on hand and the job has approved work", () => {
    const onHand = { stocked: true, ambiguous: false, qtyOnHand: 4 };
    const pullAllowed = (part: typeof onHand, approved: boolean) =>
      part.stocked && !part.ambiguous && part.qtyOnHand > 0 && approved;
    assert.equal(pullAllowed(onHand, true), true);
    assert.equal(pullAllowed(onHand, false), false);
    assert.equal(pullAllowed({ stocked: true, ambiguous: false, qtyOnHand: 0 }, true), false);
  });

  it("treats approved estimate options as approved work and ignores job work status", () => {
    assert.deepEqual(
      estimateIdsFromJob({ original_estimate_id: "est_1", original_estimate_uuids: ["est_1", "est_2"] }),
      ["est_1", "est_2"],
    );
    assert.equal(optionsIncludeApproval({ options: [{ approval_status: "approved", total_amount: 12000 }] }), true);
    assert.equal(optionsIncludeApproval({ options: [{ approval_status: "pro approved" }] }), true);
    assert.equal(optionsIncludeApproval({ options: [{ approval_status: "awaiting response" }] }), false);
    assert.equal(pipelineMeansApproved("Need to Order Materials"), true);
    assert.equal(pipelineMeansApproved("Awaiting Approval"), false);
    assert.equal(pipelineMeansApproved("In Progress"), true);
  });
});
