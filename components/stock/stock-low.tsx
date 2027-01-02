"use client";

import { CheckCircle2 } from "lucide-react";
import { Empty, ErrorNotice, ItemRow, Loading, StatusChip } from "@/components/stock/stock-ui";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Row = {
  suggestedOrderQty: number;
  item: { id: string; name: string; partNumber: string; qtyOnHand: number; location: string; lowStock: boolean; kind: string };
};

export function StockLow() {
  const [rows, setRows] = useState<Row[]>([]);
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
      <p className="stock-intro">These are at or below the shelf minimum. The order number is the suggested buy.</p>
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {loading ? <Loading label="Checking the shelves…" /> : null}
      {!loading && !error && rows.length === 0 ? (
        <Empty title="Nothing is low right now." icon={CheckCircle2}>
          Nice work.
        </Empty>
      ) : null}
      {rows.length > 0 ? (
        <div className="stock-rows stock-rows-2">
          {rows.map((row) => (
            <ItemRow
              key={row.item.id}
              href={`/stock/items/${row.item.id}`}
              name={row.item.name}
              partNumber={row.item.partNumber}
              detail={`${row.item.kind === "supply" ? "Shop supply" : "Part"} · ${row.item.location || "No shelf listed"}`}
              qty={row.item.qtyOnHand}
              qtyLabel="on hand"
            >
              <StatusChip qty={row.item.qtyOnHand} low={row.item.lowStock} />
              <span className="stock-strong stock-num">Order {row.suggestedOrderQty}</span>
            </ItemRow>
          ))}
        </div>
      ) : null}
    </StockShell>
  );
}
