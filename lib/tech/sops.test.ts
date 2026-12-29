import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isBlockedSopName,
  matchApprovedSop,
  MOCK_SOPS,
  searchSops,
  sopForChecklistKey,
  sopIdForChecklistItem,
} from "./sops.ts";

describe("tech SOP library", () => {
  it("keeps approved tech docs and blocks archive, hiring, markup, and lead-only files", () => {
    assert.equal(matchApprovedSop("NGC Technician Battery Diagnostic Handout")?.id, "battery-handout");
    assert.equal(matchApprovedSop("ARCHIVED 2026-12-21 Technician SOP"), null);
    assert.equal(isBlockedSopName("NGC Hiring SOP R4"), true);
    assert.equal(isBlockedSopName("NGC-Material-Markup-Chart.pdf"), true);
    assert.equal(isBlockedSopName("AP-20 answer key"), true);
    assert.equal(matchApprovedSop("SP-13 lead sheet"), null);
  });

  it("searches mock SOPs and links checklist keys", () => {
    assert.equal(searchSops(MOCK_SOPS, "steering")[0]?.id, "seven-point");
    assert.equal(sopForChecklistKey(MOCK_SOPS, "tag")?.id, "qc");
    assert.equal(sopIdForChecklistItem("inspection", "steering"), "seven-point");
    assert.equal(sopIdForChecklistItem("qc", "tag"), "qc");
    assert.equal(sopIdForChecklistItem("battery", "ir"), "battery-handout");
    assert.equal(matchApprovedSop("shop wash supplies"), null);
    assert.equal(JSON.stringify(MOCK_SOPS).includes("$"), false);
  });
});
