import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import StockError from "../../app/stock/error";
import StockOfflinePage from "../../app/stock/offline/page";
import { CountReview } from "../../components/stock/count-review";
import { MonthlyCountHome } from "../../components/stock/monthly-count";
import { MonthlyCountSession } from "../../components/stock/monthly-session";
import { MonthlySummary } from "../../components/stock/monthly-summary";
import { PickItem } from "../../components/stock/pick-item";
import { QtyPad } from "../../components/stock/qty-pad";
import { StockHistory } from "../../components/stock/stock-history";
import { StockHome } from "../../components/stock/stock-home";
import { StockImport } from "../../components/stock/stock-import";
import { StockItemPage } from "../../components/stock/stock-item";
import { StockList } from "../../components/stock/stock-list";
import { StockLow } from "../../components/stock/stock-low";
import { StockNew } from "../../components/stock/stock-new";
import { StockScan } from "../../components/stock/stock-scan";
import { Difference, Empty, ErrorNotice, Figures, ItemRow, Notice, Progress, Reason, StatusChip } from "../../components/stock/stock-ui";
import { importStatus, movementLabel, progressPercent, reasonParts, signedQty, stockStatus } from "./display.ts";
import { formatCents } from "./money.ts";
import { MOVEMENT_TYPES } from "./schema.ts";

const noop = () => undefined;
const SNAPSHOTS = path.join(process.cwd(), "lib/stock/snapshots");

function render(element: ReactElement, pathname = "/stock"): string {
  const router = { push: noop, replace: noop, refresh: noop, prefetch: noop, back: noop, forward: noop };
  return renderToStaticMarkup(
    h(
      AppRouterContext.Provider,
      { value: router as never },
      h(PathnameContext.Provider, { value: pathname }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, element)),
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
  ["new", h(StockNew), /New items start at 0/],
  ["import", h(StockImport), /Nothing to review yet/],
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

describe("stock building blocks", () => {
  const line = { itemId: "a", name: "Fuse", currentQty: 9, countedQty: 7, adjustedQty: 9, difference: 0, stockChanged: true, changeNote: "Stock changed during count (+2 received at 2:14 PM by Ryan White)" };
  const review = (differences: (typeof line)[]) =>
    render(h(CountReview, { differences, partNumbers: { a: "SMP-FUSE-10" }, busy: false, onRecount: noop, onApply: noop, onBack: noop }));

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
        h(ItemRow, { href: "/stock/items/a", name: "Fuse", partNumber: "SMP-FUSE-10", detail: "Aisle 1", qty: 4 }, h(StatusChip, { qty: 4, low: true })),
        h(ItemRow, { href: "/stock/items/b", name: "Towels", partNumber: "", detail: "Closet", qty: 0, qtyLabel: "on hand" }),
        h(ErrorNotice, { onRetry: noop, children: "Could not load stock." }),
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
