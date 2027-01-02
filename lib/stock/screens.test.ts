import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import TechLoginPage from "../../app/tech/login/page";
import StockError from "../../app/stock/error";
import StockOfflinePage from "../../app/stock/offline/page";
import TechInvitePage from "../../app/tech/invite/page";
import { CountCard, CountList, CountProgress, countStatus, type CountRow } from "../../components/stock/count-card";
import { CrossRefList, CrossRefs } from "../../components/stock/cross-refs";
import { TechFrame } from "../../components/tech/tech-frame";
import { CountReview } from "../../components/stock/count-review";
import { MonthlyCountHome } from "../../components/stock/monthly-count";
import { MonthlyCountSession } from "../../components/stock/monthly-session";
import { InventoryValueCard, MonthlySummary, VendorLineSummary } from "../../components/stock/monthly-summary";
import { PickItem } from "../../components/stock/pick-item";
import { QtyPad } from "../../components/stock/qty-pad";
import { StockHistory } from "../../components/stock/stock-history";
import { StockHome } from "../../components/stock/stock-home";
import { PermissionsTable, PersonCard, PersonForm, StockPeople } from "../../components/stock/stock-people";
import { resolveTable } from "../people/permissions.ts";
import { ReorderHint } from "../../components/stock/reorder-hint";
import { SettingsForm, StockSettings } from "../../components/stock/stock-settings";
import { CategoryPicker } from "../../components/stock/category-picker";
import { EditItemForm } from "../../components/stock/edit-item";
import { CategoryList, StockCategories } from "../../components/stock/stock-categories";
import { FixBanner, ImportCard, ImportPreview, NewCategories } from "../../components/stock/import-preview";
import { ImportDone, StockImport } from "../../components/stock/stock-import";
import { StockItemPage } from "../../components/stock/stock-item";
import { StockList } from "../../components/stock/stock-list";
import { LowStockSections, StockLow, type LowRow } from "../../components/stock/stock-low";
import { NextNgcNumber, StockNew } from "../../components/stock/stock-new";
import { StockScan } from "../../components/stock/stock-scan";
import { Difference, Empty, ErrorNotice, Figures, ItemRow, Notice, Progress, Reason, ReasonChips, StatusChip } from "../../components/stock/stock-ui";
import { MovementLines, VendorBreakdown, VendorPicker } from "../../components/stock/vendor-lines";
import { lowStockRows } from "./catalog.ts";
import { importStatus, isStockPath, lowStockHint, movementLabel, plainReason, progressPercent, reasonParts, signedQty, stockStatus } from "./display.ts";
import { readDraftRows } from "./import-commit.ts";
import { checkDraft, knownCatalog } from "./import-draft.ts";
import { finishMonthlyCount, presentSession, recordMonthlyCount, startMonthlyCount } from "./monthly.ts";
import { formatCents } from "./money.ts";
import { EMPTY_NEW_VENDOR } from "./new-vendor.ts";
import { presentItem } from "./present.ts";
import { SAMPLE_IMPORT_CSV, sampleStockDocument } from "./sample.ts";
import { MOVEMENT_TYPES } from "./schema.ts";

const noop = () => undefined;
const SNAPSHOTS = path.join(process.cwd(), "lib/stock/snapshots");

function render(element: ReactElement, pathname = "/stock", search = ""): string {
  const router = { push: noop, replace: noop, refresh: noop, prefetch: noop, back: noop, forward: noop };
  return renderToStaticMarkup(
    h(
      AppRouterContext.Provider,
      { value: router as never },
      h(PathnameContext.Provider, { value: pathname }, h(SearchParamsContext.Provider, { value: new URLSearchParams(search) as never }, element)),
    ),
  );
}

/** One tag per line, without framework noise, so a diff is readable. */
function tidy(html: string): string {
  return html
    .replace(/<link[^>]*>/g, "")
    .replace(/<script>[\s\S]*?<\/script>/g, "<script/>")
    .replace(/<img [^>]*alt="([^"]*)"[^>]*>/g, '<img alt="$1"/>')
    .replace(/<svg [^>]*class="([^"]*)"[^>]*>[\s\S]*?<\/svg>/g, '<svg class="$1"/>')
    .replace(/></g, ">\n<")
    .concat("\n");
}

/** Run with UPDATE_SNAPSHOTS=1 to accept a change. */
function matchesSnapshot(name: string, html: string) {
  const file = path.join(SNAPSHOTS, `${name}.html`);
  const actual = tidy(html);
  if (process.env.UPDATE_SNAPSHOTS === "1") {
    mkdirSync(SNAPSHOTS, { recursive: true });
    writeFileSync(file, actual);
  }
  assert.ok(existsSync(file), `Missing snapshot ${name}. Run UPDATE_SNAPSHOTS=1 npm test`);
  assert.equal(actual, readFileSync(file, "utf8"), `${name} changed. If intended, run UPDATE_SNAPSHOTS=1 npm test`);
}

const main = (html: string) => /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? html;

const SCREENS: [string, ReactElement, RegExp][] = [
  ["home", h(StockHome), /Loading the list/],
  ["parts", h(StockList, { kind: "part", title: "Parts" }), /Loading the list/],
  ["supplies", h(StockList, { kind: "supply", title: "Shop supplies" }), /Loading the list/],
  ["low", h(StockLow), /Checking the shelves/],
  ["history", h(StockHistory), /Loading history/],
  ["pick", h(PickItem, { title: "Receive", action: "receive", hint: "Pick the part." }), /Loading parts/],
  ["item", h(StockItemPage, { id: "sample-fuse-10a" }), /Loading this item/],
  ["count", h(MonthlyCountHome), /Loading the monthly count/],
  ["session", h(MonthlyCountSession, { id: "c1" }), /Loading this count/],
  ["summary", h(MonthlySummary, { id: "s1" }), /Loading the summary/],
  ["scan", h(StockScan), /Type the barcode/],
  ["new", h(StockNew), /Leave Starting count blank to start at 0\./],
  ["import", h(StockImport), /Nothing to review yet/],
  ["categories", h(StockCategories), /Loading categories/],
  ["people", h(StockPeople), /Loading people/],
  ["settings", h(StockSettings), /Loading settings/],
];

describe("stock screens", () => {
  for (const [name, element, firstState] of SCREENS) {
    it(`${name} opens with a clear state and the footer`, () => {
      const html = render(element);
      assert.match(html, firstState);
      assert.match(html, /<footer class="stock-footer">Neighborhood Golf Carts · Internal<\/footer>/);
      assert.equal(html.match(/<h1/g)?.length, 1);
      matchesSnapshot(name, main(html));
    });
  }

  it("shell marks the current tab", () => {
    const html = render(h(StockLow), "/stock/low");
    assert.match(html, /aria-current="page"[^>]*href="\/stock\/low"/);
    matchesSnapshot("shell", html.replace(main(html), "<main/>"));
  });

  it("shows the NGC Inventory name", () => {
    const home = render(h(StockHome));
    assert.match(home, /<h1 class="stock-title">NGC Inventory<\/h1>/);
    assert.doesNotMatch(home, /stock-eyebrow/);
    for (const element of [h(StockLow), h(StockOfflinePage), h(StockError, { error: new Error("x"), retry: noop })]) {
      assert.match(render(element), /<p class="stock-eyebrow">NGC Inventory<\/p>/);
    }
    assert.match(home, /aria-label="NGC Inventory"/);
  });

  it("names NGC Inventory on sign-in only when headed there", () => {
    assert.match(render(h(TechLoginPage), "/tech/login", "next=%2Fstock%2Flow"), />NGC Inventory sign-in</);
    assert.match(render(h(TechLoginPage), "/tech/login"), />Tech sign-in</);
    assert.ok(isStockPath("/stock") && isStockPath("/stock?x=1"));
    assert.ok(!isStockPath("/stockroom") && !isStockPath("/tech") && !isStockPath(null));
  });

  it("does not claim no count is open while loading", () => {
    assert.doesNotMatch(render(h(MonthlyCountHome)), /No count is open/);
  });

  it("offline and error pages offer a way back", () => {
    const offline = render(h(StockOfflinePage));
    assert.match(offline, /Try again/);
    assert.match(offline, /Neighborhood Golf Carts · Internal/);
    matchesSnapshot("offline", offline);
    assert.match(render(h(StockError, { error: new Error("x"), retry: noop })), /Try again/);
  });
});

describe("monthly count card", () => {
  const actor = { id: "ryan-white", name: "Ryan White", role: "admin" };
  const sample = sampleStockDocument(0);
  const started = startMonthlyCount({ ...sample, settings: { ...sample.settings, perVendorCounts: false } }, actor, { monthKey: "2027-01" }, 10);
  if (!started.ok) throw new Error(started.error);
  const saved = recordMonthlyCount(started.doc, started.value.id, "sample-fuse-10a", 4, actor, 11);
  if (!saved.ok) throw new Error(saved.error);
  const before = presentSession(started.value, "admin", false);
  const after = presentSession(saved.value.session, "admin", false);
  const order = (html: string) => [...html.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]);
  const card = (line: CountRow, extra = {}) =>
    render(h(CountCard, { line, qty: "3", busy: false, status: countStatus(line, "", ""), conflict: null, focusKey: "k", onChange: noop, onSave: noop, onUseTheirs: noop, ...extra }));

  it("keeps what is left in order and folds counted items below", () => {
    const first = render(h(CountList, { lines: before.lines, activeId: "sample-fuse-10a", onPick: noop }));
    const second = render(h(CountList, { lines: after.lines, activeId: "sample-obrien-cable", onPick: noop }));
    assert.equal(order(first).length, 6);
    assert.doesNotMatch(first, /<details/);
    const [open, done] = second.split("<details");
    assert.deepEqual(order(open), order(first).slice(1));
    assert.deepEqual(order(done), ["sample-fuse-10a"]);
    assert.match(done, /Counted \(1\)[\s\S]*Counted 4/);
    assert.doesNotMatch(second, /<details[^>]*open/);
  });

  it("offers Change on the confirmation line", () => {
    const line = after.lines[1];
    const change = { name: "SAMPLE 10A fuse", onChange: noop };
    const html = card(line, { status: countStatus(line, "", "Saved 4 for SAMPLE 10A fuse."), change });
    assert.match(html, /aria-label="Change SAMPLE 10A fuse"[^>]*>Change</);
    assert.ok(html.indexOf("stock-count-change") > html.indexOf("Save and next"));
    assert.doesNotMatch(card(line, { status: countStatus(line, "Nope", ""), change }), /stock-count-change/);
    assert.doesNotMatch(card(line), /stock-count-change/);
  });

  it("keeps one status line below the controls in every state", () => {
    const line = after.lines[1];
    const states = [
      card(line),
      card(line, { status: countStatus(line, "", "Saved 4 for SAMPLE 10A fuse."), change: { name: "SAMPLE 10A fuse", onChange: noop } }),
      card(line, { status: countStatus(line, "Enter the number you counted", "") }),
      card({ ...line, recountNeeded: true }, { status: countStatus({ ...line, recountNeeded: true }, "", "") }),
      card(line, { conflict: { key: line.itemId, name: "Marlon", qty: 2, mine: "3" } }),
    ];
    for (const html of states) {
      assert.equal(html.match(/stock-count-status /g)?.length, 1);
      assert.ok(html.indexOf("stock-count-status") > html.indexOf("monthly-qty"));
      assert.doesNotMatch(html, /stock-notice/);
    }
    assert.match(states[4], /Keep mine/);
    matchesSnapshot(
      "count-card",
      render(h(CountProgress, { progress: after.progress, blind: true })) + states[1] + render(h(CountList, { lines: after.lines.slice(0, 2), activeId: line.itemId, onPick: noop })),
    );
  });
});

describe("NGC and vendor numbers on screen", () => {
  const fuse = presentItem(sampleStockDocument(0).items[0], "tech");

  it("lists vendor numbers with edit and remove", () => {
    const html = render(h(CrossRefs, { itemId: fuse.id, refs: fuse.crossRefs, onSaved: async () => undefined }));
    assert.match(html, /aria-label="Edit EX-4410"/);
    assert.match(html, /aria-label="Remove EX-4410"/);
    assert.match(html, /Add vendor number/);
    matchesSnapshot("cross-refs", html);
    const list = (refs: typeof fuse.crossRefs) => render(h(CrossRefList, { refs, confirming: refs[0]?.id, onEdit: noop, onAskRemove: noop, onRemove: noop }));
    assert.match(list([{ ...fuse.crossRefs[0], vendor: "" }]), /Unknown vendor[\s\S]*Yes, remove/);
    assert.match(list([]), /No vendor numbers yet/);
  });

  it("shows the vendor number a search matched", () => {
    const html = render(h(ItemRow, { href: "/x", name: fuse.name, numbers: fuse, query: "4410", detail: "A", qty: 4 }));
    assert.match(html, /<span class="stock-ngc">NGC-P-00001<\/span>/);
    assert.match(html, /EX-4410<\/span> \+1 more/);
  });

  it("offers a starting count and reorder point on both add forms", () => {
    for (const [kind, title, prefix] of [["part", "Add part", "NGC-P-"], ["supply", "Add supply", "NGC-S-"]] as const) {
      const html = render(h(StockNew), "/stock/new", `kind=${kind}`);
      assert.match(html, new RegExp(`<h1[^>]*>${title}</h1>`));
      assert.match(html, /Vendor part number \(optional\)/);
      assert.match(html, /Starting count \(optional\)/);
      assert.match(html, /aria-label="Increase quantity"/);
      assert.match(html, /<input id="new-count" inputMode="numeric"[^>]*value=""/);
      assert.match(html, /Reorder at \(optional\)/);
      assert.match(html, /<input id="new-reorder"[^>]*inputMode="numeric"/);
      assert.ok(html.includes(prefix));
      assert.doesNotMatch(html, /New items start at 0/);
      assert.match(render(h(NextNgcNumber, { kind, value: `${prefix}00006` })), new RegExp(`${prefix}00006</span><span[^>]*>Assigned when you save`));
    }
  });

  it("previews assigned numbers on import", () => {
    const catalog = knownCatalog(sampleStockDocument(0));
    const read = readDraftRows(SAMPLE_IMPORT_CSV, "part", catalog);
    if (!read.ok) throw new Error(read.error);
    const { rows, totals } = checkDraft(read.rows, catalog);
    const html = render(h(ImportPreview, { rows: read.rows, checked: rows, totals, busy: false, blocked: false, error: "", removed: "", onUndoRemove: noop, onImport: noop, onChange: noop, onSkip: noop, onRemove: noop }));
    assert.match(html, /NGC-P-00005/);
    assert.match(html, /<span class="stock-code">SMP-BRK-1<\/span> · Sample Brakes/);
    assert.match(html, />Import 2 rows</);
    assert.match(html, /<dt>Total value<\/dt><dd>\$50\.30<\/dd>/);
    matchesSnapshot("import-preview", html);
  });
});

describe("editable import preview", () => {
  const catalog = knownCatalog(sampleStockDocument(0));
  const csv = "Location,Item Description,New Count,Part Number,Vendor,Cost\nA,Pad,abc,P-1,Acme,2\nAisle 1 / Bay A / Level 2,SAMPLE 10A fuse,9,SMP-FUSE-10,Sample Electric,1.00\nB,Clip,3,C-1,Acme,\n";
  const read = readDraftRows(csv, "part", catalog);
  if (!read.ok) throw new Error(read.error);
  const handlers = { onEdit: noop, onChange: noop, onSkip: noop, onRemove: noop };
  const view = (rows = read.rows) => {
    const checked = checkDraft(rows, catalog);
    return { checked, html: render(h(ImportPreview, { rows, checked: checked.rows, totals: checked.totals, busy: false, blocked: false, error: "", removed: "", onUndoRemove: noop, onImport: noop, ...handlers })) };
  };

  it("puts rows with problems first and holds the import", () => {
    const { html } = view([read.rows[2], read.rows[1], read.rows[0]]);
    assert.match(html, /1 row needs a fix/);
    assert.ok(html.indexOf('data-row="r1"') < html.indexOf('data-row="r3"'));
    assert.match(html, /<button type="button" disabled=""[^>]*>1 row needs a fix</);
    assert.match(render(h(FixBanner, { count: 3 })), /3 rows need a fix/);
    assert.equal(render(h(FixBanner, { count: 0 })), "");
  });

  it("highlights changes and offers edit, skip, and remove", () => {
    const { html } = view();
    assert.match(html, /stock-figure-changed"><dt>Quantity<\/dt><dd>9<\/dd><dd class="stock-mark-was">was 4</);
    assert.match(html, /<dd>\$1\.00<\/dd><dd class="stock-mark-was">was \$0\.85</);
    for (const label of ["Edit Pad", "Skip Pad", "Remove Pad"]) assert.ok(html.includes(`aria-label="${label}"`));
    const skipped = view([{ ...read.rows[0], skip: true }, read.rows[1]]).html;
    assert.match(skipped, /aria-label="Include Pad"/);
    assert.match(skipped, />Import 1 row</);
  });

  it("edits every field in place", () => {
    const { checked } = view();
    const bad = render(h(ImportCard, { row: read.rows[0], checked: checked.rows[0], editing: true, handlers }));
    for (const label of ["Name", "Shelf", "Quantity", "Unit cost", "Reorder at", "Min order", "Vendor", "Vendor part number", "Notes"]) assert.ok(bad.includes(`>${label}</label>`), label);
    assert.match(bad, /aria-invalid="true"[^>]*value="abc"/);
    assert.match(bad, /Quantity must be a number/);
    assert.match(bad, />Shop supply<\/button>/);
    assert.match(bad, /Remove row/);
    assert.doesNotMatch(bad, /Update it/);
    const row = { ...read.rows[1], fields: { ...read.rows[1].fields, note: "Checked" } };
    const matched = render(h(ImportCard, { row, checked: checkDraft([row], catalog).rows[0], editing: true, handlers }));
    assert.match(matched, /aria-pressed="true"[^>]*>Update it<\/button><button[^>]*>Skip it</);
    assert.match(matched, /On file: 4/);
    assert.match(matched, /Undo edits/);
    matchesSnapshot("import-edit", matched);
  });

  it("shows 30 rows at a time", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ ...read.rows[2], id: `m${i}`, row: i + 1, fields: { ...read.rows[2].fields, name: `N${i}`, partNumber: `M-${i}` } }));
    const { html } = view(many);
    assert.equal(html.match(/<article/g)?.length, 30);
    assert.match(html, /Show 30 more \(170 left\)/);
  });

  it("summarizes a finished import in dollars", () => {
    const html = render(h(ImportDone, { summary: { added: 5, updated: 2, unchanged: 0, skipped: 1, partsCents: 123456, suppliesCents: 500, totalCents: 123956, noCost: 1 }, onAgain: noop }));
    assert.match(html, /<dt>Added<\/dt><dd>5<\/dd>[\s\S]*<dt>Updated<\/dt><dd>2<\/dd>[\s\S]*<dt>Skipped<\/dt><dd>1<\/dd>[\s\S]*\$1,239\.56/);
    assert.match(html, /1 row has no unit cost/);
  });
});

describe("vendor lines on screen", () => {
  const actor = { id: "a", name: "Tester", role: "admin" };
  const fuse = presentItem(sampleStockDocument(0).items[0], "tech");

  it("offers a picker only when there is a choice", () => {
    const html = render(h(VendorPicker, { lines: fuse.lines, value: fuse.lines[1].id, onPick: noop }));
    assert.match(html, /Which vendor\?/);
    assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
    matchesSnapshot("vendor-picker", html);
    const one = render(h(VendorPicker, { lines: fuse.lines.slice(0, 1), value: fuse.lines[0].id, onPick: noop }));
    assert.doesNotMatch(one, /<button/);
    assert.match(one, /Sample Electric/);
    assert.equal(render(h(VendorPicker, { lines: [], value: null, onPick: noop })), "");
  });

  it("offers New vendor last and expands its fields in place", () => {
    const addNew = { open: false, draft: EMPTY_NEW_VENDOR, known: ["Sample Motors", "Sample Warehouse"], nextId: "q", onOpen: noop, onChange: noop, onUseExisting: noop };
    const closed = render(h(VendorPicker, { lines: fuse.lines, value: null, onPick: noop, addNew }));
    assert.match(closed, /EX-4410[\s\S]*aria-expanded="false"[\s\S]*New vendor<\/span><\/span><\/button><\/div>$/);
    assert.doesNotMatch(closed, /<input/);
    const one = render(h(VendorPicker, { lines: fuse.lines.slice(0, 1), value: fuse.lines[0].id, onPick: noop, addNew }));
    assert.match(one, /aria-pressed="true"[\s\S]*New vendor/);
    const open = (draft: object) => render(h(VendorPicker, { lines: fuse.lines, value: null, onPick: noop, addNew: { ...addNew, open: true, draft: { ...EMPTY_NEW_VENDOR, ...draft } } }));
    const html = open({ vendor: "Sample", partNumber: "SM-12", note: "OEM" });
    assert.match(html, /Vendor name<\/label>[\s\S]*>Sample Motors<\/button>[\s\S]*Vendor part number \(optional\)[\s\S]*Vendor note \(optional\)/);
    assert.match(html, /aria-pressed="true"><svg[\s\S]*?OEM<\/button>/);
    assert.match(html, />Aftermarket<\/button><button[^>]*>Other<\/button>/);
    assert.doesNotMatch(html, /Other note|already on this item/);
    matchesSnapshot("new-vendor", html);
    assert.match(open({ otherNote: true }), /aria-label="Other note"/);
    assert.match(open({ vendor: "sample electric", partNumber: "SMP-FUSE-10" }), /already on this item[\s\S]*Use that line/);
    const bare = render(h(CrossRefList, { refs: [{ id: "n", vendor: "Acme", partNumber: "", note: "OEM", qty: 2 }], onEdit: noop, onAskRemove: noop, onRemove: noop }));
    assert.match(bare, /<p class="stock-strong">Acme<\/p>[\s\S]*aria-label="Edit Acme"/);
  });

  it("shows line quantities, breakdowns, and history", () => {
    assert.match(render(h(CrossRefs, { itemId: fuse.id, refs: fuse.lines, perVendor: true, onSaved: async () => undefined })), /Vendor lines[\s\S]*stock-qty-figure">3</);
    const confirm = render(h(CrossRefList, { refs: fuse.lines, confirming: fuse.lines[0].id, onEdit: noop, onAskRemove: noop, onRemove: noop }));
    assert.match(confirm, /Its 3 on hand will move to Example Parts Co/);
    const towels = presentItem(sampleStockDocument(0).items[4], "tech");
    const plain = render(h(CrossRefList, { refs: towels.lines, onEdit: noop, onAskRemove: noop, onRemove: noop }));
    assert.match(plain, /No vendor listed/);
    assert.doesNotMatch(plain, /<button/);
    assert.match(render(h(VendorBreakdown, { lines: fuse.lines })), /Example Parts Co<\/span><span class="stock-num">1</);
    assert.match(render(h(MovementLines, { type: "receive", changes: [{ lineId: "x", label: "Acme", before: 1, after: 3 }] })), /Acme: 1 → 3/);
    const low = render(h(LowStockSections, { rows: [{ item: fuse, suggestedOrderQty: 10, orderFrom: "Acme" }] }));
    assert.match(low, /Order 10 from Acme/);
  });

  it("groups vendor lines in a count and shows the total after", () => {
    const started = startMonthlyCount(sampleStockDocument(0), actor, { monthKey: "2027-01" }, 10);
    if (!started.ok) throw new Error(started.error);
    let doc = started.doc;
    const view = () => presentSession(doc.countSessions[0], "admin", false).lines;
    const [first, second] = view();
    const card = render(h(CountCard, { line: second, group: { count: 2, index: 1 }, qty: "", busy: false, status: countStatus(second, "", ""), conflict: null, focusKey: "k", onChange: noop, onSave: noop, onUseTheirs: noop }));
    assert.match(card, /Number for vendor 2 of 2/);
    assert.match(card, /Example Parts Co · EX-4410/);
    assert.match(render(h(CountList, { lines: view(), activeId: null })), /0 of 2 vendors/);
    for (const line of started.value.lines) {
      const saved = recordMonthlyCount(doc, started.value.id, line.itemId, line.expectedQty, actor, 20, false, line.lineId);
      if (!saved.ok) throw new Error(saved.error);
      doc = saved.doc;
    }
    const list = render(h(CountList, { lines: view().slice(0, 2), activeId: `${first.itemId}~${first.lineId}`, onPick: noop }));
    assert.match(list, /Total 4/);
    matchesSnapshot("count-vendors", card + list);
    const done = finishMonthlyCount(doc, started.value.id, actor, "f", 30);
    if (!done.ok) throw new Error(done.error);
    assert.match(render(h(VendorLineSummary, { lines: done.value.snapshot.lines[0].vendorLines! })), /3 counted/);
  });
});

describe("smart ordering on screen", () => {
  const fuse = presentItem(sampleStockDocument(0).items[0], "tech");
  const hint = (canApply: boolean, current: number | null = 4, suggested: number | null = 6) => render(h(ReorderHint, { itemId: "i", suggested, current, canApply, onApplied: async () => undefined }));

  it("explains each suggested order", () => {
    const why = "Uses about 3 a week. Lead time 7 days. Order 10 to cover 3 weeks.";
    const html = render(h(LowStockSections, { rows: [{ item: fuse, suggestedOrderQty: 10, orderFrom: "Acme", why }] }));
    assert.match(html, /Order 10 from Acme/);
    assert.ok(html.includes(why));
    assert.match(render(h(LowStockSections, { rows: [{ item: fuse, suggestedOrderQty: 0, orderFrom: "Acme", why: "Enough." }] })), /No order suggested[\s\S]*Last received from Acme/);
  });

  it("offers Apply only to people who can edit", () => {
    assert.match(hint(true), /Suggested reorder point: 6[\s\S]*Now 4\.[\s\S]*>Apply</);
    assert.doesNotMatch(hint(false), /Apply/);
    assert.equal(hint(true, 6), "");
    assert.equal(hint(true, 4, null), "");
    matchesSnapshot("reorder-hint", hint(true));
  });

  it("has shop ordering settings", () => {
    const html = render(h(SettingsForm, { start: { leadTimeDays: 7, coverDays: 14, blindCount: true, perVendorCounts: true }, onSave: async () => "" }));
    assert.match(html, /Default lead time \(days\)[\s\S]*value="7"[\s\S]*Days of cover[\s\S]*value="14"/);
  });
});

describe("people on screen", () => {
  const person = { id: "p1", name: "Pat Example", email: "pat@example.test", role: "tech" as const, hcpName: "", active: true, lastSignIn: "", inviteUntil: "" };
  const card = (extra = {}) => render(h(PersonCard, { person, isMe: false, busy: false, confirming: false, invite: null, error: "", onEdit: noop, onInvite: noop, onAsk: noop, onAccess: noop, ...extra }));

  it("offers invites, editing, and access changes", () => {
    assert.match(card(), />Invite<[\s\S]*Edit[\s\S]*Turn off/);
    assert.doesNotMatch(card({ isMe: true }), /Turn off/);
    assert.match(card({ person: { ...person, lastSignIn: "1/2/2027" } }), /Last signed in 1\/2\/2027[\s\S]*>Re-invite</);
    assert.match(card({ confirming: true }), /signed out right away[\s\S]*Yes, turn off/);
    assert.match(card({ person: { ...person, active: false } }), /Access off[\s\S]*Turn access back on/);
    assert.match(card({ invite: { id: "p1", link: "https://x.test/i", until: "soon" } }), /works once[\s\S]*Copy link/);
    matchesSnapshot("person-card", card());
  });

  it("asks for the details of a new person", () => {
    const html = render(h(PersonForm, { start: { name: "", email: "", role: "tech", hcpName: "" }, isNew: true, busy: false, error: "", onSave: noop, onCancel: noop }));
    assert.match(html, /Name[\s\S]*Work email[\s\S]*Service manager[\s\S]*Housecall Pro name \(optional\)/);
    matchesSnapshot("person-form", html);
  });

  it("shows a switch per role and locks managing people", () => {
    const html = render(h(PermissionsTable, { table: resolveTable(), onFlip: noop }));
    assert.match(html, /<input type="checkbox"[^>]*disabled=""[^>]*aria-label="Manage people for Admin" checked=""/);
    assert.match(html, /aria-label="See costs and inventory value for Office" checked=""/);
    assert.equal(html.match(/<table[\s\S]*/)![0].match(/role="switch"/g)?.length, 32);
  });
});

describe("categories on screen", () => {
  const options = ["Brakes", "Electrical"];
  const rows = [{ name: "Brakes", count: 0 }, { name: "Electrical", count: 2 }];
  const list = (open: { name: string; mode: "rename" | "remove"; to: string } | null) => render(h(CategoryList, { rows, open, busy: false, error: "", onOpen: noop, onRename: noop, onRemove: noop }));

  it("offers the list and a new category", () => {
    const closed = render(h(CategoryPicker, { id: "c", options, value: "brakes", onChange: noop }));
    assert.match(closed, /aria-expanded="false"[\s\S]*>Brakes</);
    assert.doesNotMatch(closed, /New category/);
    const html = render(h(CategoryPicker, { id: "c", options, value: "brakes", onChange: noop, startOpen: true }));
    assert.match(html, />No category<[\s\S]*aria-pressed="true"><span>Brakes<[\s\S]*Electrical[\s\S]*New category<\/button>/);
    matchesSnapshot("category-picker", html);
    assert.match(render(h(CategoryPicker, { id: "c", options, value: "Winches", onChange: noop })), /Winches \(new\)/);
    assert.match(render(h(StockNew), "/stock/new"), /Category \(optional\)/);
  });

  it("edits an item's details", () => {
    const item = presentItem(sampleStockDocument(0).items[0], "admin");
    const form = (showCost: boolean) => render(h(EditItemForm, { item, categories: options, showCost, onSaved: async () => undefined, onCancel: noop }));
    assert.match(form(true), /Edit details[\s\S]*edit-category[\s\S]*Unit cost[\s\S]*value="0.85"/);
    assert.doesNotMatch(form(false), /Unit cost/);
  });

  it("lists, renames, and confirms removal", () => {
    assert.match(list(null), /Brakes<\/p><span[^>]*>0 items[\s\S]*aria-label="Rename Brakes"[\s\S]*2 items/);
    assert.match(list({ name: "Electrical", mode: "rename", to: "Wiring" }), /This renames it on 2 items/);
    const confirm = list({ name: "Electrical", mode: "remove", to: "" });
    assert.match(confirm, /Remove Electrical\? 2 items will move to No category\./);
    matchesSnapshot("category-list", confirm);
    assert.match(render(h(CategoryList, { rows: [], open: null, busy: false, error: "", onOpen: noop, onRename: noop, onRemove: noop })), /No categories yet/);
  });

  it("offers new categories found on import", () => {
    assert.match(render(h(NewCategories, { found: [{ kind: "part", name: "Winches", rows: 3 }], onDrop: noop })), /1 new category[\s\S]*Winches[\s\S]*Parts · 3 rows[\s\S]*Leave out/);
  });
});

describe("inventory value card", () => {
  it("shows parts, shop supplies, and their total in dollars", () => {
    const html = render(h(InventoryValueCard, { partsCents: 265730, suppliesCents: 27686 }));
    assert.match(html, /<h2[^>]*>Inventory value<\/h2>/);
    assert.match(html, /<dt>Parts<\/dt><dd>\$2,657\.30<\/dd>[\s\S]*<dt>Shop supplies<\/dt><dd>\$276\.86<\/dd>[\s\S]*<dt>Total<\/dt><dd>\$2,934\.16<\/dd>/);
    assert.match(html, /Shop supplies are tracked separately from parts\./);
    assert.match(html, /This does not change QuickBooks\./);
    assert.doesNotMatch(html, /cents|Phase/i);
    assert.match(readFileSync("app/stock/stock.css", "utf8"), /\.stock-value-rows dd \{[^}]*text-align: right;/);
    matchesSnapshot("inventory-value", html);
    assert.match(render(h(InventoryValueCard, { partsCents: 500, suppliesCents: 0 })), /<dd>\$0\.00<\/dd>[\s\S]*<dt>Total<\/dt><dd>\$5\.00/);
  });
});

describe("sign-in pages", () => {
  it("use the house style", () => {
    const frame = (path: string) => render(h(TechFrame, { techClass: "tech-app", houseClass: "ngc-theme stock-app", children: "x" }), path);
    assert.match(frame("/tech/login"), /ngc-theme stock-app/);
    assert.match(frame("/tech/invite"), /ngc-theme stock-app/);
    assert.match(frame("/tech/parts"), /tech-app/);
    const html = render(h(TechLoginPage), "/tech/login", "next=%2Fstock");
    assert.match(html, /Private app\. Each person signs in with their own invite from management\. No shared passwords\./);
    assert.match(html, /stock-btn-primary[^>]*>Continue</);
    matchesSnapshot("sign-in", html);
    assert.match(render(h(TechInvitePage), "/tech/invite"), /This invite link is incomplete\./);
  });
});

describe("low stock sections", () => {
  const sample: LowRow[] = lowStockRows(sampleStockDocument(0), "all").map((row) => ({ ...row, item: presentItem(row.item, "admin") }));
  const sections = (rows: LowRow[]) => render(h(LowStockSections, { rows })).split("<section").slice(1);

  it("lists parts first, then shop supplies, each with a count", () => {
    const [parts, supplies, ...rest] = sections([...sample].reverse());
    assert.equal(rest.length, 0);
    assert.match(parts, /<h2[^>]*>Parts <span[^>]*>2 low<\/span><\/h2>/);
    assert.match(parts, /SAMPLE 10A fuse/);
    assert.match(parts, /SAMPLE solenoid/);
    assert.doesNotMatch(parts, /shop towels/);
    assert.match(supplies, /<h2[^>]*>Shop supplies <span[^>]*>1 low<\/span><\/h2>/);
    assert.match(supplies, /SAMPLE shop towels/);
    assert.doesNotMatch(supplies, /SAMPLE solenoid/);
    matchesSnapshot("low-sections", render(h(LowStockSections, { rows: sample })));
  });

  it("gives each section its own empty message", () => {
    const [parts, supplies] = sections(sample.filter((row) => row.item.kind === "supply"));
    assert.match(parts, /0 low/);
    assert.match(parts, /No parts are low\./);
    assert.doesNotMatch(supplies, /are low\./);
    const [parts2, supplies2] = sections(sample.filter((row) => row.item.kind === "part"));
    assert.doesNotMatch(parts2, /are low\./);
    assert.match(supplies2, /0 low/);
    assert.match(supplies2, /No shop supplies are low\./);
    matchesSnapshot("low-empty", render(h(LowStockSections, { rows: [] })));
  });

  it("claims nothing while loading", () => {
    assert.doesNotMatch(render(h(StockLow)), /are low\./);
  });

  it("splits the count on the Home tile", () => {
    assert.equal(lowStockHint(null), "Checking…");
    assert.equal(lowStockHint(0, { parts: 0, supplies: 0 }), "Nothing to order");
    assert.equal(lowStockHint(3, { parts: 2, supplies: 1 }), "3 to reorder: 2 parts, 1 supply");
    assert.equal(lowStockHint(1, { parts: 1, supplies: 0 }), "1 to reorder: 1 part, 0 supplies");
    assert.equal(lowStockHint(3), "3 to reorder");
  });
});

describe("count reasons", () => {
  it("offers Count correction and shows it for older Shelf fix saves", () => {
    const html = render(
      h("div", null, h(ReasonChips, { action: "count", value: "Count correction", onPick: noop }), h(Reason, { reason: "Shelf fix" })),
    );
    assert.match(html, /aria-pressed="true"[\s\S]*Count correction<\/button>/);
    assert.match(html, /<span class="stock-text">Count correction<\/span>/);
    assert.doesNotMatch(html, /Shelf fix/);
    matchesSnapshot("count-reasons", html);
  });

  it("leaves other reasons alone", () => {
    assert.equal(plainReason("shelf fix"), "Count correction");
    assert.equal(plainReason("Shelf fix, two missing"), "Count correction, two missing");
    for (const reason of ["Count correction", "Damaged", "Shelf count", "Shelf fixture", ""]) assert.equal(plainReason(reason), reason);
  });
});

describe("stock building blocks", () => {
  const line = { itemId: "a", name: "Fuse", currentQty: 9, countedQty: 7, adjustedQty: 9, difference: 0, stockChanged: true, changeNote: "Stock changed during count (+2 received at 2:14 PM by Ryan White)" };
  const review = (differences: (typeof line)[]) =>
    render(h(CountReview, { differences, partNumbers: { a: { ngcNumber: "NGC-P-00001", partNumber: "SMP-FUSE-10" } }, busy: false, onRecount: noop, onApply: noop, onBack: noop }));

  it("review shows movements and a green apply button", () => {
    const html = review([line, { ...line, itemId: "b", name: "Cable", currentQty: 3, countedQty: 2, adjustedQty: 2, difference: -1, stockChanged: false, changeNote: null as never }]);
    assert.match(html, /Stock changed during count/);
    assert.match(html, /On hand after finish/);
    assert.match(html, /Difference -1/);
    assert.match(html, /stock-btn-apply[^>]*>Confirm and apply/);
    matchesSnapshot("review", html);
  });

  it("review has an empty state", () => {
    assert.match(review([]), /No differences\./);
  });

  it("rows, states, and controls", () => {
    const html = render(
      h(
        "div",
        null,
        h(ItemRow, { href: "/stock/items/a", name: "Fuse", numbers: { ngcNumber: "NGC-P-00001", partNumber: "SMP-FUSE-10" }, detail: "Aisle 1", qty: 4 }, h(StatusChip, { qty: 4, low: true })),
        h(ItemRow, { href: "/stock/items/b", name: "Towels", numbers: { ngcNumber: "NGC-S-00001", partNumber: "" }, detail: "Closet", qty: 0, qtyLabel: "on hand" }),
        h(ErrorNotice, { onRetry: noop, children: "Could not load inventory." }),
        h(Notice, { tone: "ok", children: "Sent 2 changes" }),
        h(Empty, { title: "No parts match.", children: "Try Scan." }),
        h(Progress, { counted: 1, total: 4 }),
        h(Figures, { rows: [{ label: "Cost", value: formatCents(1200) }] }),
        h(Difference, { value: 2 }),
        h(Reason, { reason: "Used on job 173128", jobNumber: "173128" }),
        h(QtyPad, { value: "3", onChange: noop, label: "Quantity", inputId: "q" }),
      ),
    );
    assert.match(html, /<span class="stock-code">SMP-FUSE-10<\/span>/);
    assert.match(html, /<span class="stock-code">173128<\/span>/);
    assert.match(html, /role="alert"/);
    assert.match(html, /\$12\.00/);
    matchesSnapshot("blocks", html);
  });
});

describe("display helpers", () => {
  it("names each stock status", () => {
    assert.deepEqual(stockStatus(0, true), { label: "Out of stock", tone: "err" });
    assert.deepEqual(stockStatus(2, true), { label: "Low stock", tone: "warn" });
    assert.deepEqual(stockStatus(9, false), { label: "On the shelf", tone: "ok" });
  });

  it("formats money with two decimals and signs differences", () => {
    assert.equal(formatCents(11900), "$119.00");
    assert.equal(formatCents(2), "$0.02");
    assert.equal(formatCents(123450), "$1,234.50");
    assert.equal(signedQty(3), "+3");
    assert.equal(signedQty(-3), "-3");
    assert.equal(signedQty(0), "0");
  });

  it("handles progress with nothing to count", () => {
    assert.equal(progressPercent(0, 0), 0);
    assert.equal(progressPercent(1, 3), 33);
  });

  it("has a label for every movement and import action", () => {
    for (const type of MOVEMENT_TYPES) assert.match(movementLabel(type), /^[A-Z]/);
    assert.equal(importStatus("invalid").tone, "err");
    assert.equal(importStatus("add").label, "Add");
  });

  it("pulls the job number out of a reason", () => {
    assert.deepEqual(reasonParts("Used on job 173128", "173128"), { before: "Used on job ", job: "173128", after: "" });
    assert.deepEqual(reasonParts("Customer job", "173128"), { before: "Customer job · Job ", job: "173128", after: "" });
    assert.deepEqual(reasonParts("Undid receive abc123", null), { before: "Undid receive", job: "", after: "" });
  });
});
