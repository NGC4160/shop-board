import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBlockedTrainerDoc, MOCK_TRAINING, TRAINER_LESSONS, TRAINER_MODULES } from "./training.ts";

describe("tech training guardrails", () => {
  it("lists SP-00 through SP-12 and blocks lead-only docs and pay text", () => {
    assert.equal(TRAINER_MODULES[0], "SP-00");
    assert.equal(TRAINER_MODULES.at(-1), "SP-12");
    assert.equal(isBlockedTrainerDoc("AP-20"), true);
    assert.equal(isBlockedTrainerDoc("SP-14"), true);
    assert.equal(isBlockedTrainerDoc("answer key"), true);
    assert.equal(isBlockedTrainerDoc("pay band"), true);
    assert.equal(isBlockedTrainerDoc("SP-06"), false);
  });

  it("keeps mock training free of pay amounts", () => {
    assert.equal(JSON.stringify(MOCK_TRAINING).includes("$"), false);
    assert.equal(MOCK_TRAINING["hayden-silva"]?.retakesOwed.includes("SP-02"), true);
    assert.equal(TRAINER_LESSONS.length, TRAINER_MODULES.length);
    assert.equal(JSON.stringify(TRAINER_LESSONS).toLowerCase().includes("answer"), false);
  });
});
