"use client";

import { CheckCircle2 } from "lucide-react";
import { Chip, Empty, ErrorNotice, ItemRow, Loading, StatusChip } from "@/components/stock/stock-ui";
import type { NumberedItem, ShownRef } from "@/lib/stock/numbers";
import { VendorBreakdown } from "@/components/stock/vendor-lines";
import { lowStockGroups } from "@/lib/stock/display";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

export type LowRow = {
  suggestedOrderQty: number;
  orderFrom?: string | null;
  why?: string;
  item: NumberedItem & { lines?: ShownRef[]; id: string; name: string; partNumber: string; qtyOnHand: number; location: string; lowStock: boolean; kind: string };
};

export function LowStockSections({ rows }: { rows: LowRow[] }) {
  return (
    <>
      {lowStockGroups(rows).map((group) => (
        <section key={group.kind} className="stock-section" aria-labelledby={`low-${group.kind}`}>
          <h2 id={`low-${group.kind}`} className="stock-h2 stock-h2-rule stock-h2-count">
            {group.title}{" "}
            <Chip tone={group.rows.length > 0 ? "warn" : "ok"}>{`${group.rows.length} low`}</Chip>
          </h2>
          {group.rows.length === 0 ? (
            <Empty title={group.empty} icon={CheckCircle2} />
          ) : (
            <div className="stock-rows stock-rows-2">
              {group.rows.map((row) => (
                <ItemRow
                  key={row.item.id}
                  href={`/stock/items/${row.item.id}`}
                  name={row.item.name}
                  numbers={row.item}
                  detail={row.item.location || "No shelf listed"}
                  qty={row.item.qtyOnHand}
                  qtyLabel="on hand"
                >
                  <StatusChip qty={row.item.qtyOnHand} low={row.item.lowStock} />
                  <span className="stock-strong stock-num">
                    {row.suggestedOrderQty > 0 || !row.why ? `Order ${row.suggestedOrderQty}` : "No order suggested"}
                    {row.orderFrom && (row.suggestedOrderQty > 0 || !row.why) ? ` from ${row.orderFrom}` : ""}
                  </span>
                  {row.why ? <span className="stock-why">{row.why}</span> : null}
                  {row.why && row.orderFrom && row.suggestedOrderQty <= 0 ? <span className="stock-muted stock-wide">Last received from {row.orderFrom}</span> : null}
                  <VendorBreakdown lines={row.item.lines} />
                </ItemRow>
              ))}
            </div>
          )}
        </section>
      ))}
    </>
  );
}

export function StockLow() {
  // Null until the first answer, so a failed load never reads as "nothing is low".
  const [rows, setRows] = useState<LowRow[] | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/stock/low?kind=all", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not load low stock");
        return;
      }
      setError("");
      setRows(body.rows ?? []);
      setRevision(body.revision ?? null);
    } catch {
      setError("Could not load low stock. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useStockPoll(load, revision);

  return (
    <StockShell title="Low stock">
      <p className="stock-intro">These are at or below their reorder point. Suggested orders are based on how fast each item is used.</p>
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {loading ? <Loading label="Checking the shelves…" /> : null}
      {rows && !(error && rows.length === 0) ? <LowStockSections rows={rows} /> : null}
    </StockShell>
  );
}
