"use client";

import { History } from "lucide-react";
import { Empty, ErrorNotice, Loading, Reason } from "@/components/stock/stock-ui";
import { MovementLines } from "@/components/stock/vendor-lines";
import type { LineChange } from "@/lib/stock/schema";
import { keepsQty, movementLabel } from "@/lib/stock/display";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Row = {
  id: string;
  itemId: string;
  itemName: string;
  type: string;
  qtyBefore: number;
  qtyAfter: number;
  actorName: string;
  reason: string;
  lineChanges?: LineChange[];
  jobNumber?: string | null;
  createdAtLabel: string;
};

export function StockHistory() {
  const [rows, setRows] = useState<Row[]>([]);
  const [revision, setRevision] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/stock/history", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not load history. Check your signal and try again.");
        return;
      }
      setError("");
      setRows(body.history ?? []);
      setRevision(body.revision ?? null);
    } catch {
      setError("Could not load history. Check your signal and try again.");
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
    <StockShell title="History">
      <p className="stock-intro">Every change, newest first. Open an item to undo a recent receive, use, or count.</p>
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {loading ? <Loading label="Loading history…" /> : null}
      {!loading && !error && rows.length === 0 ? (
        <Empty title="No changes yet." icon={History}>
          Receive, use, or count a part to start the history.
        </Empty>
      ) : null}
      {rows.length > 0 ? (
        <div className="stock-rows stock-rows-2">
          {rows.map((row) => (
            <Link key={row.id} href={row.itemId ? `/stock/items/${row.itemId}` : "/stock/categories"} className="stock-card stock-card-link stock-entry">
              <span className="stock-entry-head">
                <span className="stock-strong">{row.itemName}</span>
                {keepsQty(row.type) ? null : (
                  <span className="stock-change">
                    {row.qtyBefore} → {row.qtyAfter}
                  </span>
                )}
              </span>
              <span className="stock-text">
                {movementLabel(row.type)} · {row.actorName}
              </span>
              <Reason reason={row.reason} jobNumber={row.jobNumber} />
              <MovementLines changes={row.lineChanges} type={row.type} />
              <span className="stock-muted">{row.createdAtLabel}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </StockShell>
  );
}
