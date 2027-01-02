"use client";

import { ClipboardCheck, Hash, PackageMinus, PackagePlus, ScanBarcode, Search, SearchX, TriangleAlert } from "lucide-react";
import { Empty, ErrorNotice, ItemRow, Loading, StatusChip } from "@/components/stock/stock-ui";
import type { NumberedItem } from "@/lib/stock/numbers";
import { lowStockHint, STOCK_APP_NAME } from "@/lib/stock/display";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Item = NumberedItem & {
  id: string;
  name: string;
  partNumber: string;
  qtyOnHand: number;
  lowStock: boolean;
  location: string;
};

export function StockHome() {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [suggestions, setSuggestions] = useState<Item[]>([]);
  const [lowHint, setLowHint] = useState(lowStockHint(null));
  const [countLabel, setCountLabel] = useState("Checking…");
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const listRes = await fetch(`/api/stock?kind=all&summary=1&q=${encodeURIComponent(q)}`, { cache: "no-store" });
      const list = await listRes.json();
      if (!listRes.ok) {
        setError(list.error || "Could not load inventory. Check your signal and try again.");
        return;
      }
      setError("");
      setItems((list.items ?? []).slice(0, 8));
      setSuggestions(list.suggestions ?? []);
      setRevision(list.revision ?? null);
      const { lowCount = 0, lowParts, lowSupplies } = list.summary ?? {};
      setLowHint(lowStockHint(lowCount, typeof lowParts === "number" ? { parts: lowParts, supplies: lowSupplies ?? 0 } : null));
      const progress = list.summary?.countProgress;
      if (progress) {
        setCountLabel(`${progress.counted} of ${progress.total} counted`);
      } else {
        setCountLabel("Start or resume this month");
      }
    } catch {
      setError("Could not load inventory. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useStockPoll(load, revision);

  const actions = [
    { href: "/stock/receive", title: "Receive", hint: "Stock just came in", icon: PackagePlus },
    { href: "/stock/use", title: "Use", hint: "Pulled for a job", icon: PackageMinus },
    { href: "/stock/shelf-count", title: "Count", hint: "Count one item", icon: Hash },
    { href: "/stock/count", title: "Monthly count", hint: countLabel, icon: ClipboardCheck },
    { href: "/stock/low", title: "Low stock", hint: lowHint, icon: TriangleAlert },
  ];

  return (
    <StockShell title={STOCK_APP_NAME}>
      <p className="stock-intro">Scan a part, or tap Receive, Use, or Count. Receive and Use start at 1. Count starts at the number on the shelf.</p>
      <div className="stock-actions">
        <Link href="/stock/scan" className="stock-action stock-action-scan">
          <ScanBarcode className="stock-action-icon" size={28} aria-hidden />
          <span className="stock-action-text">
            <strong>Scan</strong>
            <span>Find a part with the phone camera</span>
          </span>
        </Link>
        {actions.map(({ href, title, hint, icon: Icon }) => (
          <Link key={href} href={href} className="stock-action">
            <Icon className="stock-action-icon" size={22} aria-hidden />
            <span className="stock-action-text">
              <strong>{title}</strong>
              <span>{hint}</span>
            </span>
          </Link>
        ))}
      </div>
      <label className="stock-field">
        <span className="stock-label">Find by name, NGC or vendor number</span>
        <span className="stock-search">
          <Search className="stock-search-icon" size={20} aria-hidden />
          <input type="search" value={q} onChange={(event) => setQ(event.target.value)} className="stock-input" placeholder="Fuse, NGC-P-00001…" />
        </span>
      </label>
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {loading ? <Loading label="Loading the list…" /> : null}
      {!loading && !error && items.length === 0 ? (
        q ? (
          <Empty title="No parts match." icon={SearchX}>
            Try Scan, or add the item if you are an admin.
          </Empty>
        ) : (
          <Empty title="No parts yet.">An admin can add parts or import a starting list.</Empty>
        )
      ) : null}
      {suggestions.length > 0 ? (
        <div className="stock-card">
          <p className="stock-strong">Did you mean…?</p>
          {suggestions.map((item) => (
            <Link key={item.id} href={`/stock/items/${item.id}`} className="stock-link">
              {item.name}
            </Link>
          ))}
        </div>
      ) : null}
      {items.length > 0 ? (
        <div className="stock-rows stock-rows-2">
          {items.map((item) => (
            <ItemRow key={item.id} href={`/stock/items/${item.id}`} name={item.name} numbers={item} query={q} detail={item.location || "No shelf listed"} qty={item.qtyOnHand}>
              <StatusChip qty={item.qtyOnHand} low={item.lowStock} />
            </ItemRow>
          ))}
        </div>
      ) : null}
    </StockShell>
  );
}
