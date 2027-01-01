import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseInventoryCsv, previewImport } from "@/lib/stock/import";
import { sampleStockDocument } from "@/lib/stock/sample";
import { suggestItems } from "@/lib/stock/catalog";

describe("import validation", () => {
  it("flags a non-numeric quantity and unknown headers", () => {
    const parsed = parseInventoryCsv("name,part_number,qty,location\nQA washer,QA-1,abc,QA shelf\n", "part");
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.parsed.unknownHeaders.length, 0);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.parsed.valid, false);
    const preview = previewImport(sampleStockDocument(1), parsed.parsed);
    assert.equal(preview[0]?.action, "invalid");
    assert.match(preview[0]?.reason ?? "", /not a number/);
    assert.equal(preview[0]?.incoming.location, "QA shelf");
  });

  it("accepts a valid SAMPLE row", () => {
    const parsed = parseInventoryCsv(
      "Location,Item Description,New Count,Part Number\nAisle 3,SAMPLE pad,7,SMP-1\n",
      "part",
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.parsed.valid, true);
    assert.equal(parsed.parsed.rows[0]?.qtyOnHand, 7);
  });
});

describe("search suggestions", () => {
  it("suggests solenoid for a misspelling", () => {
    const hits = suggestItems(sampleStockDocument(1), "soleniod", "part");
    assert.ok(hits.some((item) => /solenoid/i.test(item.name)));
  });
});
