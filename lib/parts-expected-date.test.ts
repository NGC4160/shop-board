import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  expectedDateUrgency,
  formatExpectedDate,
  normalizeExpectedDate,
} from "./parts-expected-date.ts";
import { SAMPLE_PART_LINE, mergePartLine, sanitizePartLine, sortParts, upsertPartLine } from "./parts.ts";

describe("normalizeExpectedDate", () => {
  it("keeps a stored YYYY-MM-DD calendar day and does not shift it through UTC", () => {
    assert.equal(normalizeExpectedDate("2026-12-30"), "2026-12-30");
    assert.equal(normalizeExpectedDate(" 2026-12-30 "), "2026-12-30");
    assert.equal(normalizeExpectedDate(""), "");
    assert.equal(normalizeExpectedDate("   "), "");
  });

  it("accepts US slash dates and ISO timestamps from the Parts bot", () => {
    assert.equal(normalizeExpectedDate("12/28/2026"), "2026-12-28");
    assert.equal(normalizeExpectedDate("1/5/2027"), "2027-01-05");
    assert.equal(normalizeExpectedDate("2026-12-28T06:00:00.000Z"), "2026-12-28");
    // 11:30 PM Chicago on Dec 30 is already Dec 31 in UTC.
    assert.equal(normalizeExpectedDate("2026-12-31T05:30:00.000Z"), "2026-12-30");
    assert.equal(normalizeExpectedDate("2026-12-28T00:00:00"), "2026-12-28");
  });

  it("drops junk without throwing", () => {
    for (const junk of ["this week", "999", "2026-02-31", "13/40/2026", "not a date", null, undefined, {}, []]) {
      assert.equal(normalizeExpectedDate(junk), "");
    }
  });
});

describe("formatExpectedDate", () => {
  it("shows the stored calendar day with the full year in America/Chicago", () => {
    assert.equal(formatExpectedDate("2026-12-30"), "Wed, Dec 30, 2026");
    assert.equal(formatExpectedDate("2027-01-04"), "Mon, Jan 4, 2027");
    assert.equal(formatExpectedDate("12/28/2026"), "Mon, Dec 28, 2026");
    assert.equal(formatExpectedDate(""), "");
    assert.equal(formatExpectedDate("nope"), "");
  });

  it("does not use UTC midnight, which would show the previous Chicago day", () => {
    const utcMidnight = new Date("2026-12-30").toLocaleDateString("en-US", {
      timeZone: "America/Chicago",
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    assert.equal(utcMidnight, "Tue, Dec 29, 2026");
    assert.equal(formatExpectedDate("2026-12-30"), "Wed, Dec 30, 2026");
  });
});

describe("expectedDateUrgency", () => {
  // 11:30 PM Chicago on Dec 30, 2026.
  const lateChicago = Date.parse("2026-12-31T05:30:00.000Z");

  it("uses the America/Chicago calendar day for due today and overdue", () => {
    assert.equal(
      expectedDateUrgency({ status: "Shipped", expectedDate: "2026-12-30" }, lateChicago),
      "due-today",
    );
    assert.equal(
      expectedDateUrgency({ status: "Shipped", expectedDate: "2026-12-29" }, lateChicago),
      "overdue",
    );
    assert.equal(
      expectedDateUrgency({ status: "Ordered", expectedDate: "2026-12-31" }, lateChicago),
      "upcoming",
    );
    assert.equal(expectedDateUrgency({ status: "Shipped", expectedDate: "" }, lateChicago), "none");
  });

  it("does not flag Delivered, Received, or Checked in lines as overdue", () => {
    for (const status of ["Delivered", "Received", "Checked in"] as const) {
      assert.equal(
        expectedDateUrgency({ status, expectedDate: "2026-12-19" }, lateChicago),
        "none",
      );
    }
  });
});

describe("parts expectedDate round trip", () => {
  it("stores bot slash dates and ISO timestamps as YYYY-MM-DD", () => {
    const slash = sanitizePartLine({
      id: "line-slash",
      customerName: "SAMPLE Customer",
      partDescription: "Example cable",
      expectedDate: "12/28/2026",
    });
    assert.ok(slash);
    assert.equal(slash.expectedDate, "2026-12-28");

    const iso = upsertPartLine([], {
      id: "line-iso",
      customerName: "SAMPLE Customer",
      partDescription: "Example charger",
      expectedDate: "2026-12-31T05:30:00.000Z",
    });
    assert.equal(iso.ok, true);
    if (!iso.ok) return;
    assert.equal(iso.line.expectedDate, "2026-12-30");
  });

  it("clears a date and keeps an invalid value from wiping the rest of the line", () => {
    const created = upsertPartLine([], {
      id: "line-clear",
      customerName: "SAMPLE Customer",
      partDescription: "Example solenoid",
      expectedDate: "2026-12-30",
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const cleared = mergePartLine(created.line, { expectedDate: "" });
    assert.equal(cleared.expectedDate, "");
    assert.equal(cleared.partDescription, "Example solenoid");

    const junk = sanitizePartLine({
      id: "line-junk",
      customerName: "SAMPLE Customer",
      partDescription: "Example bushing",
      expectedDate: "soon",
      note: "Keep this note",
    });
    assert.ok(junk);
    assert.equal(junk.expectedDate, "");
    assert.equal(junk.note, "Keep this note");
    assert.equal(junk.partDescription, "Example bushing");
  });

  it("sorts slash dates with ISO dates instead of pushing them last", () => {
    const sorted = sortParts([
      { ...SAMPLE_PART_LINE, id: "later", status: "Shipped", expectedDate: "2026-12-31" },
      { ...SAMPLE_PART_LINE, id: "slash", status: "Shipped", expectedDate: "12/28/2026" },
    ]);
    assert.deepEqual(
      sorted.map((row) => row.id),
      ["slash", "later"],
    );
  });
});
