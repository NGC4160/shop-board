"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { Difference, Empty, ErrorNotice, Figures, Loading, Notice, PartNumber } from "@/components/stock/stock-ui";

type Snap = {
  title: string;
  takenAtLabel: string;
  takenByName: string;
  inventoryAssetCompareLabel: string;
  inventoryAssetCompareCents: number;
  suppliesValueLabel: string;
  suppliesValueCents: number;
  totalValueLabel: string;
  lines: {
    itemId: string;
    name: string;
    partNumber?: string;
    expectedQty: number;
    countedQty: number;
    difference: number;
    kind: string;
    finalQty?: number;
    netAfterCount?: number;
    changeNote?: string | null;
  }[];
};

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
          {snap.inventoryAssetCompareLabel ? (
            <div className="stock-card stock-kpi stock-kpi-green">
              <p className="stock-kpi-label">Parts value for the books</p>
              <div>
                <p className="stock-money">{snap.inventoryAssetCompareLabel}</p>
                <p className="stock-muted stock-num">{snap.inventoryAssetCompareCents.toLocaleString("en-US")} cents</p>
              </div>
              <p className="stock-muted">Phase 2 will compare this total to the QuickBooks Inventory Asset account. Nothing is posted from here.</p>
              {snap.suppliesValueLabel ? (
                <Figures
                  rows={[
                    { label: `Shop supplies · ${snap.suppliesValueCents.toLocaleString("en-US")} cents`, value: snap.suppliesValueLabel, strong: true },
                  ]}
                />
              ) : null}
            </div>
          ) : null}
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
                          {line.partNumber ? (
                            <p className="stock-muted">
                              <PartNumber value={line.partNumber} />
                            </p>
                          ) : null}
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
