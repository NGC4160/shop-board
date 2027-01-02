"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { ErrorNotice, Loading } from "@/components/stock/stock-ui";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";

function NewForm() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = params.get("kind") === "supply" ? "supply" : "part";
  const [name, setName] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [vendor, setVendor] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ kind, name, partNumber, vendor, location, qtyOnHand: 0 }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not add that item");
        return;
      }
      router.push(`/stock/items/${body.item.id}`);
    } catch {
      setError("Could not add that item. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <StockShell title={kind === "supply" ? "Add supply" : "Add part"}>
      <form onSubmit={(event) => void submit(event)} className="stock-card stock-form stock-stack">
        <label className="stock-field">
          <span className="stock-label">Name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} className="stock-input" autoComplete="off" />
        </label>
        <p className="stock-muted">The next NGC number ({kind === "supply" ? "NGC-S-" : "NGC-P-"}…) is assigned when you save.</p>
        <label className="stock-field">
          <span className="stock-label">Vendor part number (optional)</span>
          <input value={partNumber} onChange={(event) => setPartNumber(event.target.value)} className="stock-input stock-code-input" autoComplete="off" />
        </label>
        <label className="stock-field">
          <span className="stock-label">Vendor (optional)</span>
          <input value={vendor} onChange={(event) => setVendor(event.target.value)} className="stock-input" autoComplete="off" />
        </label>
        <label className="stock-field">
          <span className="stock-label">Shelf</span>
          <input value={location} onChange={(event) => setLocation(event.target.value)} className="stock-input" autoComplete="off" />
        </label>
        <p className="stock-muted">New items start at 0 on hand. Receive or count it after saving.</p>
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        <div className="stock-buttons">
          <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
            {busy ? "Saving…" : "Save"}
          </button>
          <Link href={kind === "supply" ? "/stock/supplies" : "/stock/parts"} className="stock-btn stock-btn-secondary">
            Cancel
          </Link>
        </div>
      </form>
    </StockShell>
  );
}

export function StockNew() {
  return (
    <Suspense
      fallback={
        <div className="stock-frame stock-body">
          <Loading label="Loading…" rows={1} />
        </div>
      }
    >
      <NewForm />
    </Suspense>
  );
}
