"use client";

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
      <p className="text-base text-[#24366e]">Every change, newest first. Open an item to undo a recent receive, use, or count.</p>
      {error ? <p className="stock-error rounded-md p-3">{error}</p> : null}
      {loading ? <p>Loading history…</p> : null}
      {!loading && rows.length === 0 ? <p>No changes yet. Receive, use, or count a part to start the history.</p> : null}
      <div className="stock-card-grid grid gap-3">
        {rows.map((row) => (
          <Link key={row.id} href={`/stock/items/${row.itemId}`} className="rounded-lg border-2 border-[#9aabc8] bg-white p-3">
            <p className="font-semibold">
              {row.itemName} · {row.actorName} · {row.type}
            </p>
            <p>
              {row.qtyBefore} → {row.qtyAfter} · {row.reason.replace(/^Undid (\w+)(?:\s+\S+)?$/, "Undid $1")}
            </p>
            <p className="text-[#24366e]">{row.createdAtLabel}</p>
          </Link>
        ))}
      </div>
    </StockShell>
  );
}
