"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell, stockStatus } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Row = {
  suggestedOrderQty: number;
  item: { id: string; name: string; qtyOnHand: number; location: string; lowStock: boolean; kind: string };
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
      <p className="text-sm text-[#31427a]">These are at or below the shelf minimum. The order number is the suggested buy.</p>
      {error ? <p className="text-sm text-[#9b1c1c]">{error}</p> : null}
      {loading ? <p className="text-sm text-[#31427a]">Checking the shelves…</p> : null}
      {!loading && rows.length === 0 ? <p className="text-sm text-[#31427a]">Nothing is low right now. Nice work.</p> : null}
      <div className="grid gap-2">
        {rows.map((row) => {
          const status = stockStatus(row.item.qtyOnHand, row.item.lowStock);
          return (
            <Link key={row.item.id} href={`/stock/items/${row.item.id}`} className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4">
              <div className="flex justify-between gap-2">
                <p className="font-semibold">{row.item.name}</p>
                <span className="text-xl font-semibold">{row.item.qtyOnHand}</span>
              </div>
              <p className="text-sm text-[#31427a]">
                {row.item.kind === "supply" ? "Shop supply" : "Part"} · {row.item.location || "No shelf listed"}
              </p>
              <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}>{status.label}</span>
              <p className="mt-2 text-sm font-semibold">Order {row.suggestedOrderQty}</p>
            </Link>
          );
        })}
      </div>
    </StockShell>
  );
}
