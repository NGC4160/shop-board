"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell, stockStatus } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Item = {
  id: string;
  name: string;
  qtyOnHand: number;
  lowStock: boolean;
  location: string;
};

export function StockHome() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [suggestions, setSuggestions] = useState<Item[]>([]);
  const [lowCount, setLowCount] = useState<number | null>(null);
  const [countLabel, setCountLabel] = useState("Checking…");
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [listRes, lowRes, countRes] = await Promise.all([
        fetch(`/api/stock?kind=all&q=${encodeURIComponent(q)}`, { cache: "no-store" }),
        fetch("/api/stock/low?kind=all", { cache: "no-store" }),
        fetch("/api/stock/count", { cache: "no-store" }),
      ]);
      const list = await listRes.json();
      const low = await lowRes.json();
      const count = await countRes.json();
      if (!listRes.ok) {
        setError(list.error || "Could not load stock. Check your signal and try again.");
        return;
      }
      setError("");
      setItems((list.items ?? []).slice(0, 8));
      setSuggestions(list.suggestions ?? []);
      setRevision(list.revision ?? null);
      setLowCount(Array.isArray(low.rows) ? low.rows.length : 0);
      if (count.session) {
        const progress = count.session.progress;
        setCountLabel(`${progress.counted} of ${progress.total} counted`);
      } else {
        setCountLabel("Start or resume this month");
      }
    } catch {
      setError("Could not load stock. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useStockPoll(load, revision);

  return (
    <StockShell title="Shop stock">
      <p className="stock-intro text-base text-[#24366e]">Scan a part, or tap Receive, Use, or Count. Receive and Use start at 1. Count starts at the number on the shelf.</p>
      <div className="stock-home-actions grid grid-cols-2 gap-3">
        <Link href="/stock/scan" className="stock-action stock-action-scan col-span-2 md:col-span-1">
          <strong>Scan</strong>
          <span>Find a part with the phone camera</span>
        </Link>
        <Link href="/stock/receive" className="stock-action">
          <strong>Receive</strong>
          <span>Stock just came in</span>
        </Link>
        <Link href="/stock/use" className="stock-action">
          <strong>Use</strong>
          <span>Pulled for a job</span>
        </Link>
        <Link href="/stock/shelf-count" className="stock-action">
          <strong>Count</strong>
          <span>Count one item</span>
        </Link>
        <Link href="/stock/count" className="stock-action">
          <strong>Monthly count</strong>
          <span>{countLabel}</span>
        </Link>
        <Link href="/stock/low" className="stock-action col-span-2 md:col-span-1">
          <strong>Low stock</strong>
          <span>{lowCount == null ? "Checking…" : lowCount === 0 ? "Nothing to order" : `${lowCount} to reorder`}</span>
        </Link>
      </div>
      <label className="stock-search text-sm">
        Find by name or part number
        <input
          value={q}
          onChange={(event) => setQ(event.target.value)}
          className="mt-1 h-12 w-full rounded-md px-3"
          placeholder="Fuse, cable, José…"
        />
      </label>
      {error ? <p className="rounded-md bg-[#fee2e2] p-3 text-sm text-[#9b1c1c]">{error}</p> : null}
      {loading ? <p className="text-sm text-[#31427a]">Loading the list…</p> : null}
      {!loading && !error && items.length === 0 ? (
        <p className="text-base text-[#24366e]">No parts match. Try Scan, or add the item if you are an admin.</p>
      ) : null}
      {suggestions.length > 0 ? (
        <div className="rounded-xl border-2 border-[#14245c] bg-white p-3">
          <p className="font-semibold">Did you mean…?</p>
          {suggestions.map((item) => (
            <Link key={item.id} href={`/stock/items/${item.id}`} className="stock-link block">
              {item.name}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="grid gap-2">
        {items.map((item) => {
          const status = stockStatus(item.qtyOnHand, item.lowStock);
          return (
            <Link key={item.id} href={`/stock/items/${item.id}`} className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{item.name}</p>
                  <p className="text-sm text-[#31427a]">{item.location || "No shelf listed"}</p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-semibold leading-none">{item.qtyOnHand}</p>
                  <span className={`stock-chip mt-1 ${status.className}`}>
                    {status.label}
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </StockShell>
  );
}
