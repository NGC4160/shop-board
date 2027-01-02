"use client";

import { Plus, Search, SearchX } from "lucide-react";
import { Code, Empty, ErrorNotice, ItemRow, Loading, NgcNumber, StatusChip } from "@/components/stock/stock-ui";
import { rowVendorNumber, type NumberedItem } from "@/lib/stock/numbers";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Item = NumberedItem & {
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
  const filtered = Boolean(q || location || category);
  const noun = kind === "supply" ? "supply" : "part";

  return (
    <StockShell title={title}>
      <div className="stock-filters">
        <label className="stock-field stock-filter-search">
          <span className="stock-label">Search name, NGC or vendor number</span>
          <span className="stock-search">
            <Search className="stock-search-icon" size={20} aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              className="stock-input"
              placeholder={kind === "supply" ? "Towels, degreaser…" : "Fuse, OB-48, José…"}
            />
          </span>
        </label>
        <label className="stock-field">
          <span className="stock-label">Location</span>
          <select value={location} onChange={(event) => setLocation(event.target.value)} className="stock-input">
            <option value="">All locations</option>
            {locations.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="stock-field">
          <span className="stock-label">Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="stock-input">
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
        <div className="stock-list-actions">
          <Link href={`/stock/new?kind=${kind}`} className="stock-btn stock-btn-primary stock-btn-add">
            <Plus size={20} aria-hidden />
            Add {noun}
          </Link>
          <Link href={`/stock/categories?kind=${kind}`} className="stock-link">
            Manage categories
          </Link>
        </div>
      ) : null}
      {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
      {loading ? <Loading label="Loading the list…" /> : null}
      {empty && filtered ? (
        <Empty
          title="Nothing matches."
          icon={SearchX}
          action={
            <button
              type="button"
              className="stock-btn stock-btn-secondary stock-btn-fit"
              onClick={() => {
                setQ("");
                setLocation("");
                setCategory("");
              }}
            >
              Clear search
            </button>
          }
        >
          Clear the search, or scan a barcode. Shop supplies stay on the Supplies tab.
        </Empty>
      ) : null}
      {empty && !filtered ? (
        <Empty title={kind === "supply" ? "No shop supplies yet." : "No parts yet."}>
          {canEdit ? `Tap Add ${noun}, or import a starting list.` : "An admin can add them or import a starting list."}
        </Empty>
      ) : null}
      {items.length > 0 ? (
        <>
          <div className="stock-table-wrap">
            <table className="stock-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">NGC #</th>
                  <th scope="col">Vendor #</th>
                  <th scope="col">Location</th>
                  <th scope="col" className="num">
                    On hand
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">
                    Cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const vendor = rowVendorNumber(item, q);
                  return (
                    <tr key={item.id}>
                      <td>
                        <Link href={`/stock/items/${item.id}`} className="stock-link">
                          {item.name}
                        </Link>
                      </td>
                      <td>
                        <NgcNumber value={item.ngcNumber} />
                      </td>
                      <td>
                        {vendor.partNumber ? <Code>{vendor.partNumber}</Code> : "—"}
                        {vendor.more > 0 ? <span className="stock-muted">+{vendor.more} more</span> : null}
                      </td>
                      <td>{item.location || "—"}</td>
                      <td className="num stock-strong">{item.qtyOnHand}</td>
                      <td>
                        <StatusChip qty={item.qtyOnHand} low={item.lowStock} />
                      </td>
                      <td className="num">{item.unitCostLabel || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="stock-rows stock-rows-phone">
            {items.map((item) => (
              <ItemRow key={item.id} href={`/stock/items/${item.id}`} name={item.name} numbers={item} query={q} detail={item.location || "No shelf listed"} qty={item.qtyOnHand}>
                <StatusChip qty={item.qtyOnHand} low={item.lowStock} extra={item.lowStock ? `order ${item.suggestedOrderQty}` : undefined} />
              </ItemRow>
            ))}
          </div>
        </>
      ) : null}
    </StockShell>
  );
}
