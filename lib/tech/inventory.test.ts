import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { searchStock, stockFromInventoryCsv } from "./inventory.ts";

const CSV = `Location,Item Description,Original Qty,New Count,Part Number,Vendor,Unit Landed Cost,Extended Value
Aisle 1,18x8.50-8,2,,TR0802,Steeleng,$44.07,$88.14
Aisle 2,Brake cable,4,3,CBL-092,Amazon,$28.00,$84.00`;

describe("tech inventory", () => {
  it("reads name, location, and qty and drops cost columns", () => {
    const items = stockFromInventoryCsv(CSV);
    assert.equal(items.length, 2);
    assert.equal(items[0]?.name, "18x8.50-8");
    assert.equal(items[0]?.qtyOnHand, 2);
    assert.equal(items[1]?.qtyOnHand, 3);
    assert.equal(JSON.stringify(items).includes("44.07"), false);
    assert.equal(JSON.stringify(items).includes("Steeleng"), false);
  });

  it("searches by part name", () => {
    const items = stockFromInventoryCsv(CSV);
    assert.equal(searchStock(items, "brake")[0]?.partNumber, "CBL-092");
  });
});
