"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { CategoryPicker } from "@/components/stock/category-picker";
import { QtyPad } from "@/components/stock/qty-pad";
import { ErrorNotice, Loading, NgcNumber } from "@/components/stock/stock-ui";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { categoryProblem, cleanCategory } from "@/lib/stock/category-list";
import { parseWholeQty } from "@/lib/stock/new-item";

function NewForm() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = params.get("kind") === "supply" ? "supply" : "part";
  const [name, setName] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [vendor, setVendor] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [startingCount, setStartingCount] = useState("");
  const [reorderAt, setReorderAt] = useState("");
  const [nextNumber, setNextNumber] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Retrying the same values reuses the key, so a lost answer cannot create the item twice.
  const attempt = useRef({ body: "", key: "" });

  useEffect(() => {
    let stale = false;
    fetch("/api/stock?next=1", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (stale) return;
        setNextNumber(body?.nextNgcNumbers?.[kind] ?? "");
        setCategories(body?.categories?.[kind] ?? []);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [kind]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const start = parseWholeQty(startingCount, "Starting count");
    const reorder = parseWholeQty(reorderAt, "Reorder at");
    const problem = !name.trim() ? "Name is required" : category.trim() && categoryProblem(category) ? categoryProblem(category) : !start.ok ? start.error : !reorder.ok ? reorder.error : "";
    setError(problem);
    if (problem || !start.ok || !reorder.ok) return;
    setBusy(true);
    const payload = JSON.stringify({ kind, name, partNumber, vendor, location, category: cleanCategory(category), startingCount: start.value, reorderAt: reorder.value });
    if (attempt.current.body !== payload) attempt.current = { body: payload, key: newIdempotencyKey() };
    try {
      const response = await fetch("/api/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": attempt.current.key },
        body: payload,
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
      <form onSubmit={(event) => void submit(event)} className="stock-card stock-form stock-stack" noValidate>
        <NextNgcNumber kind={kind} value={nextNumber} />
        <label className="stock-field">
          <span className="stock-label">Name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} className="stock-input" autoComplete="off" />
        </label>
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
        <CategoryPicker id="new-category" label="Category (optional)" options={categories} value={category} onChange={setCategory} />
        <div className="stock-field">
          <QtyPad manual inputId="new-count" label="Starting count (optional)" value={startingCount} onChange={setStartingCount} describedBy="new-count-help" />
          <p id="new-count-help" className="stock-muted">
            Leave Starting count blank to start at 0.
          </p>
        </div>
        <div className="stock-field">
          <label htmlFor="new-reorder" className="stock-label">
            Reorder at (optional)
          </label>
          <input
            id="new-reorder"
            value={reorderAt}
            onChange={(event) => setReorderAt(event.target.value)}
            className="stock-input"
            inputMode="numeric"
            autoComplete="off"
            aria-describedby="new-reorder-help"
          />
          <p id="new-reorder-help" className="stock-muted">
            Shows as low stock at or below this number.
          </p>
        </div>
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

export function NextNgcNumber({ kind, value }: { kind: "part" | "supply"; value: string }) {
  if (!value) return <p className="stock-muted">The next NGC number ({kind === "supply" ? "NGC-S-" : "NGC-P-"}…) is assigned when you save.</p>;
  return (
    <p className="stock-numbers">
      <NgcNumber value={value} />
      <span className="stock-muted">Assigned when you save</span>
    </p>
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
