"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { TechShell } from "@/components/tech/tech-shell";

type StockItem = { name: string; location: string; qtyOnHand: number; partNumber: string };

function PartsLookup() {
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<StockItem[]>([]);
  const [mock, setMock] = useState(false);
  const [jobNumber, setJobNumber] = useState(params.get("job") ?? "");
  const [part, setPart] = useState("");
  const [qty, setQty] = useState("1");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tech/inventory?q=${encodeURIComponent(query)}`)
      .then((response) => response.json())
      .then((body) => {
        if (cancelled) return;
        setItems(body.items ?? []);
        setMock(Boolean(body.mock));
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  async function requestPart(event: FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/tech/parts-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jobNumber,
        partDescription: part,
        quantity: Number(qty) || 1,
      }),
    });
    const body = await response.json();
    setMessage(response.ok ? "Requested on the parts board." : body.error || "Request failed");
  }

  return (
    <TechShell title="Parts">
      {mock ? <p className="text-sm text-accent">Mock stock until Google Sheets credentials are set. Costs stay hidden.</p> : null}
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search part name"
        className="h-12 rounded-md border border-border bg-surface px-3"
      />
      <ul className="grid gap-2">
        {items.map((item) => (
          <li key={`${item.name}-${item.location}`} className="rounded-xl border border-border bg-surface p-3">
            <p className="font-semibold">{item.name}</p>
            <p className="text-sm text-muted">
              {item.location || "No bin"} · qty {item.qtyOnHand}
              {item.partNumber ? ` · ${item.partNumber}` : ""}
            </p>
            <button
              type="button"
              className="mt-2 h-11 rounded-md border border-border px-3 text-sm"
              onClick={() => setPart(item.name)}
            >
              Use this part
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={(event) => void requestPart(event)} className="grid gap-2 rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Request a part</h2>
        <input
          value={jobNumber}
          onChange={(event) => setJobNumber(event.target.value)}
          placeholder="HCP job number"
          className="h-12 rounded-md border border-border bg-surface-2 px-3"
        />
        <input
          value={part}
          onChange={(event) => setPart(event.target.value)}
          placeholder="Part name"
          className="h-12 rounded-md border border-border bg-surface-2 px-3"
        />
        <label className="grid gap-1 text-sm text-muted">
          Quantity
          <input
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            inputMode="numeric"
            className="h-12 rounded-md border border-border bg-surface-2 px-3 text-foreground"
          />
        </label>
        <button type="submit" className="h-12 rounded-md bg-accent font-semibold text-accent-ink">
          Request
        </button>
        {message ? <p className="text-sm text-muted">{message}</p> : null}
      </form>
    </TechShell>
  );
}

export default function TechPartsPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading parts…</p>}>
      <PartsLookup />
    </Suspense>
  );
}
