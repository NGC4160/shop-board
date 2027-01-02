"use client";

import { ScanBarcode, Search, SearchX } from "lucide-react";
import { Empty, ErrorNotice, ItemRow, Loading } from "@/components/stock/stock-ui";
import type { NumberedItem } from "@/lib/stock/numbers";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";

type Item = NumberedItem & { id: string; name: string; partNumber: string; location: string; qtyOnHand: number };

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
      <p className="stock-intro">{hint}</p>
      <Link href={`/stock/scan?next=${action}`} className="stock-action stock-action-scan">
        <ScanBarcode className="stock-action-icon" size={28} aria-hidden />
        <span className="stock-action-text">
          <strong>Scan instead</strong>
          <span>Use the camera if the part has a barcode</span>
        </span>
      </Link>
      <div className="stock-field">
        <label htmlFor="pick-search" className="stock-label">
          Search name, NGC or vendor number
        </label>
        <span className="stock-search">
          <Search className="stock-search-icon" size={20} aria-hidden />
          <input id="pick-search" type="search" value={q} onChange={(event) => setQ(event.target.value)} className="stock-input" placeholder="Name, NGC or vendor number" />
        </span>
      </div>
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {loading ? <Loading label="Loading parts…" /> : null}
      {!loading && !error && items.length === 0 ? (
        <Empty title={q ? "No match." : "No parts yet."} icon={SearchX}>
          {q ? "Try another name, or scan." : "An admin can add parts or import a starting list."}
        </Empty>
      ) : null}
      {items.length > 0 ? (
        <div className="stock-rows stock-rows-2">
          {items.map((item) => (
            <ItemRow key={item.id} href={`/stock/items/${item.id}?do=${action}`} name={item.name} numbers={item} query={q} detail={item.location || "No shelf listed"} qty={item.qtyOnHand} />
          ))}
        </div>
      ) : null}
    </StockShell>
  );
}
