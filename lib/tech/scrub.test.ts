import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { scrubGateCodes, scrubOfficeBleed } from "./scrub.ts";

describe("gate code scrub", () => {
  it("hides gate codes and Money Hill access notes", () => {
    const text = scrubGateCodes("Complaint: no start. Gate code 4455. Call on arrival.");
    assert.equal(text.includes("4455"), false);
    assert.match(text, /hidden/i);
    const hill = scrubGateCodes("Money Hill gate 9988 then left at the oak.");
    assert.equal(hill.toLowerCase().includes("9988"), false);
    assert.equal(hill.toLowerCase().includes("money hill"), false);
  });

  it("drops price and pay lines from tech-facing notes", () => {
    const text = scrubOfficeBleed("Fred: check pack voltage.\nQuote $1,200 lithium.\nPay rate stays in HR.");
    assert.match(text, /pack voltage/);
    assert.equal(text.includes("$1,200"), false);
    assert.equal(/pay rate/i.test(text), false);
  });
});
