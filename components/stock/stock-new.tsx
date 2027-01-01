"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";

function NewForm() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = params.get("kind") === "supply" ? "supply" : "part";
  const [name, setName] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/stock", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ kind, name, partNumber, location, qtyOnHand: 0 }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not add that item");
        return;
      }
      router.push(`/stock/items/${body.item.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StockShell title={kind === "supply" ? "Add supply" : "Add part"}>
      <form onSubmit={(event) => void submit(event)} className="grid gap-3">
        <label className="text-sm">
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3" />
        </label>
        <label className="text-sm">
          Part number
          <input value={partNumber} onChange={(event) => setPartNumber(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3" />
        </label>
        <label className="text-sm">
          Shelf
          <input value={location} onChange={(event) => setLocation(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3" />
        </label>
        {error ? <p className="text-sm text-[#9b1c1c]">{error}</p> : null}
        <button type="submit" disabled={busy} className="h-14 rounded-md bg-[#8cf675] text-[#182b6d]">
          Save
        </button>
        <Link href={kind === "supply" ? "/stock/supplies" : "/stock/parts"} className="flex h-12 items-center justify-center rounded-md border-2 border-[#14245c] bg-white">
          Cancel
        </Link>
      </form>
    </StockShell>
  );
}

export function StockNew() {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <NewForm />
    </Suspense>
  );
}
