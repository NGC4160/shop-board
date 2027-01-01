"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";

type Item = { id: string; name: string; partNumber: string; location: string; qtyOnHand: number };

export function PickItem({
  title,
  action,
  hint,
}: {
  title: string;
  action: "receive" | "use" | "count";
  hint: string;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/stock?kind=all&q=${encodeURIComponent(q)}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not load parts");
        return;
      }
      setError("");
      setItems(body.items ?? []);
    } catch {
      setError("Could not load parts. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  return (
    <StockShell title={title}>
      <p className="text-sm text-[#31427a]">{hint}</p>
      <Link href={`/stock/scan?next=${action}`} className="stock-action stock-action-scan">
        <strong>Scan instead</strong>
        <span>Use the camera if the part has a barcode</span>
      </Link>
      <label htmlFor="pick-search" className="text-base font-semibold">
        Search name or part number
      </label>
      <input id="pick-search" value={q} onChange={(event) => setQ(event.target.value)} className="h-12 w-full rounded-md px-3" placeholder="Name or part number" />
      {error ? <p className="text-sm text-[#9b1c1c]">{error}</p> : null}
      {loading ? <p className="text-sm text-[#31427a]">Loading…</p> : null}
      {!loading && items.length === 0 ? <p className="text-sm text-[#31427a]">No match. Try another name, or scan.</p> : null}
      <div className="grid gap-2">
        {items.map((item) => (
          <Link key={item.id} href={`/stock/items/${item.id}?do=${action}`} className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4">
            <div className="flex justify-between gap-2">
              <p className="font-semibold">{item.name}</p>
              <span className="text-xl font-semibold">{item.qtyOnHand}</span>
            </div>
            <p className="text-sm text-[#31427a]">{item.location || "No shelf listed"}</p>
          </Link>
        ))}
      </div>
    </StockShell>
  );
}
