import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flagBatteryTest, formatBatteryNote, type BatteryTestInput } from "./battery.ts";

const base: BatteryTestInput = {
  jobNumber: "173000",
  customerName: "SAMPLE Customer",
  systemVoltage: 48,
  chemistry: "flooded",
  batteryVolts: 8,
  packVolts: 50.2,
  notes: "",
  readings: [
    { label: "B1", manufacturedOn: "2026-01", restingVolts: 8.3, loadVolts: 7.9, specificGravity: 1.265, irMilliOhm: 3.1 },
    { label: "B2", manufacturedOn: "2026-02", restingVolts: 8.28, loadVolts: 7.88, specificGravity: 1.26, irMilliOhm: 3.2 },
  ],
};

describe("battery flags", () => {
  it("passes a matched pack and flags DOM, IR, and low voltage", () => {
    const ok = flagBatteryTest(base, Date.parse("2026-06-01"));
    assert.equal(ok[0]?.code, "in-spec");

    const bad = flagBatteryTest(
      {
        ...base,
        readings: [
          { ...base.readings[0]!, manufacturedOn: "2024-01", irMilliOhm: 3.0, restingVolts: 6.5 },
          { ...base.readings[1]!, manufacturedOn: "2026-02", irMilliOhm: 3.8, restingVolts: 8.3 },
        ],
      },
      Date.parse("2026-06-01"),
    );
    assert.equal(bad.some((flag) => flag.code === "dom-spread"), true);
    assert.equal(bad.some((flag) => flag.code === "ir-spread"), true);
    assert.equal(bad.some((flag) => flag.code === "la-condemn"), true);
  });

  it("formats a price-free HCP note", () => {
    const flags = flagBatteryTest(base, Date.parse("2026-06-01"));
    const note = formatBatteryNote(base, flags, "Marlon Gray");
    assert.match(note, /NGC Battery Test Summary/);
    assert.match(note, /B1/);
    assert.equal(note.includes("$"), false);
  });
});
