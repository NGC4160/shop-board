"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell, stockStatus } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Item = {
  id: string;
  name: string;
  partNumber: string;
  location: string;
  category: string;
  qtyOnHand: number;
  lowStock: boolean;
  unitCostLabel: string;
  suggestedOrderQty: number;
};

export function StockList({ kind, title }: { kind: "part" | "supply"; title: string }) {
  const [q, setQ] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [locations, setLocations] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [canEdit, setCanEdit] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ kind, q, location, category });
    try {
      const response = await fetch(`/api/stock?${params}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not load the list. Check your signal and try again.");
        setItems([]);
        return;
      }
      setError("");
      setItems(body.items ?? []);
      setLocations(body.locations ?? []);
      setCategories(body.categories ?? []);
      setRevision(body.revision ?? null);
      setCanEdit(Boolean(body.canEditCatalog));
    } catch {
      setError("Could not load the list. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, [kind, q, location, category]);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  useStockPoll(load, revision);

  const empty = !loading && !error && items.length === 0;

  return (
    <StockShell title={title}>
      <div className="grid gap-3 md:grid-cols-4">
        <label className="text-sm md:col-span-2">
          Search name or part number
          <input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            className="mt-1 h-12 w-full rounded-md px-3"
            placeholder="Fuse, OB-48, José…"
          />
        </label>
        <label className="text-sm">
          Location
          <select value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3">
            <option value="">All locations</option>
            {locations.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Category
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3">
            <option value="">All categories</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>
      {canEdit ? (
        <Link href={`/stock/new?kind=${kind}`} className="stock-tap flex h-12 items-center justify-center rounded-md bg-[#8cf675] text-[#182b6d]">
          Add {kind === "supply" ? "supply" : "part"}
        </Link>
      ) : null}
      {error ? <p className="rounded-md bg-[#fee2e2] p-3 text-sm text-[#9b1c1c]">{error}</p> : null}
      {loading ? <p className="text-sm text-[#31427a]">Loading the list…</p> : null}
      {empty ? (
        <p className="text-sm text-[#31427a]">
          Nothing matches. Clear the search, or scan a barcode. Shop supplies stay on the Supplies tab.
        </p>
      ) : null}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-2 border-[#182b6d]">
              <th className="py-2 pr-3">Name</th>
              <th className="py-2 pr-3">Part #</th>
              <th className="py-2 pr-3">Location</th>
              <th className="py-2 pr-3">On hand</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Cost</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const status = stockStatus(item.qtyOnHand, item.lowStock);
              return (
                <tr key={item.id} className="border-b border-[#c5d0e6]">
                  <td className="py-3 pr-3">
                    <Link href={`/stock/items/${item.id}`} className="font-semibold underline">
                      {item.name}
                    </Link>
                  </td>
                  <td className="py-3 pr-3">{item.partNumber || "—"}</td>
                  <td className="py-3 pr-3">{item.location || "—"}</td>
                  <td className="py-3 pr-3 text-lg font-semibold">{item.qtyOnHand}</td>
                  <td className="py-3 pr-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}>{status.label}</span>
                  </td>
                  <td className="py-3 pr-3">{item.unitCostLabel || "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="grid gap-3 md:hidden">
        {items.map((item) => {
          const status = stockStatus(item.qtyOnHand, item.lowStock);
          return (
            <Link key={item.id} href={`/stock/items/${item.id}`} className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{item.name}</p>
                <span className="text-2xl font-semibold leading-none">{item.qtyOnHand}</span>
              </div>
              <p className="text-sm text-[#31427a]">{item.partNumber || "No part number"}</p>
              <p className="text-sm">{item.location || "No shelf listed"}</p>
              <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}>
                {status.label}
                {item.lowStock ? ` · order ${item.suggestedOrderQty}` : ""}
              </span>
            </Link>
          );
        })}
      </div>
    </StockShell>
  );
}
