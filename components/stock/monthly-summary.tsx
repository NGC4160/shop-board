"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { SnapshotVendorLine } from "@/lib/stock/schema";
import { signedQty } from "@/lib/stock/display";
import { formatCents, inventoryValue } from "@/lib/stock/money";
import { StockShell } from "@/components/stock/stock-shell";
import { Difference, Empty, ErrorNotice, Figures, ItemNumbers, Loading, Notice } from "@/components/stock/stock-ui";

type Snap = {
  title: string;
  takenAtLabel: string;
  takenByName: string;
  partsValueCents: number;
  suppliesValueCents: number;
  totalValueLabel: string;
  lines: {
    itemId: string;
    name: string;
    ngcNumber?: string;
    partNumber?: string;
    expectedQty: number;
    countedQty: number;
    difference: number;
    kind: string;
    finalQty?: number;
    netAfterCount?: number;
    changeNote?: string | null;
    vendorLines?: SnapshotVendorLine[];
  }[];
};

export function VendorLineSummary({ lines }: { lines: SnapshotVendorLine[] }) {
  return (
    <ul className="stock-breakdown">
      {lines.map((line) => (
        <li key={line.lineId}>
          <span>{line.label}</span>
          <span className="stock-num">
            {line.countedQty} counted{line.difference !== 0 ? ` (${signedQty(line.difference)})` : ""}
            {line.finalQty !== line.countedQty ? `, ${line.finalQty} on hand` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function InventoryValueCard({ partsCents, suppliesCents }: { partsCents: number; suppliesCents: number }) {
  const value = inventoryValue(partsCents, suppliesCents);
  return (
    <section className="stock-card stock-kpi stock-kpi-green stock-value" aria-labelledby="inventory-value-title">
      <h2 id="inventory-value-title" className="stock-h2">
        Inventory value
      </h2>
      <dl className="stock-value-rows">
        <div>
          <dt>Parts</dt>
          <dd>{formatCents(value.partsCents)}</dd>
        </div>
        <div>
          <dt>Shop supplies</dt>
          <dd>{formatCents(value.suppliesCents)}</dd>
        </div>
        <div className="stock-value-total">
          <dt>Total</dt>
          <dd>{formatCents(value.totalCents)}</dd>
        </div>
      </dl>
      <div className="stock-stack-tight">
        <p className="stock-muted">Shop supplies are tracked separately from parts.</p>
        <p className="stock-muted">This does not change QuickBooks.</p>
      </div>
    </section>
  );
}

export function MonthlySummary({ id }: { id: string }) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch(`/api/stock/snapshots/${id}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not open that summary");
        return;
      }
      setSnap(body.snapshot);
    } catch {
      setError("Could not open that summary");
    }
  }, [id]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  return (
    <StockShell title="Month-end summary">
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {snap ? (
        <>
          <div className="stock-stack-tight">
            <h2 className="stock-h2">{snap.title}</h2>
            <p className="stock-meta">
              Finished by {snap.takenByName} · {snap.takenAtLabel}
            </p>
          </div>
          {snap.totalValueLabel ? <InventoryValueCard partsCents={snap.partsValueCents} suppliesCents={snap.suppliesValueCents} /> : null}
          {snap.lines.length === 0 ? <Empty title="No items in this count." /> : null}
          {(["part", "supply"] as const).map((kind) => {
            const rows = snap.lines.filter((line) => line.kind === kind);
            if (rows.length === 0) return null;
            return (
              <section key={kind} className="stock-section">
                <h2 className="stock-h2 stock-h2-rule">{kind === "supply" ? "Shop supplies" : "Parts"}</h2>
                <div className="stock-rows stock-rows-2">
                  {rows.map((line) => (
                    <div key={line.itemId} className="stock-card stock-stack-tight">
                      <div className="stock-entry-head">
                        <div className="stock-row-main">
                          <p className="stock-strong">{line.name}</p>
                          <ItemNumbers item={line} />
                        </div>
                        <Difference value={line.difference} />
                      </div>
                      <Figures
                        across
                        rows={[
                          { label: "At start", value: line.expectedQty },
                          { label: "Counted", value: line.countedQty },
                          ...(line.finalQty != null && line.finalQty !== line.countedQty
                            ? [{ label: "On hand", value: line.finalQty, strong: true }]
                            : []),
                        ]}
                      />
                      {line.vendorLines && line.vendorLines.length > 1 ? <VendorLineSummary lines={line.vendorLines} /> : null}
                      {line.changeNote ? (
                        <Notice tone="warn" role="note" className="stock-notice-quiet">
                          <p>{line.changeNote}</p>
                        </Notice>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      ) : !error ? (
        <Loading label="Loading the summary…" />
      ) : null}
      <Link href="/stock" className="stock-link">
        Back to home
      </Link>
    </StockShell>
  );
}
