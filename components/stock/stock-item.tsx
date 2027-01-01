"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { QtyPad } from "@/components/stock/qty-pad";
import { StockShell, newIdempotencyKey, stockStatus } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Item = {
  id: string;
  name: string;
  partNumber: string;
  barcode: string;
  location: string;
  category: string;
  vendor: string;
  qtyOnHand: number;
  note: string;
  lowStock: boolean;
  unitCostLabel: string;
  suggestedOrderQty: number;
  kind: "part" | "supply";
};

type HistoryRow = {
  id: string;
  type: string;
  qtyBefore: number;
  qtyAfter: number;
  actorName: string;
  reason: string;
  jobNumber: string | null;
  createdAtLabel: string;
};

export function StockItemPage({ id, startAction }: { id: string; startAction?: "receive" | "use" | "count" | null }) {
  const [item, setItem] = useState<Item | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [action, setAction] = useState<"receive" | "use" | "count" | null>(startAction ?? null);
  const [qty, setQty] = useState(startAction === "count" ? "" : "1");
  const [jobNumber, setJobNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ text: string; movementId: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/stock/items/${id}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not open that item. Go back and pick it from the list.");
        setItem(null);
        return;
      }
      setError("");
      setItem(body.item);
      setHistory(body.history ?? []);
      setRevision(body.revision ?? null);
      if (startAction === "count" && body.item && qty === "") setQty(String(body.item.qtyOnHand));
    } catch {
      setError("Could not open that item. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, [id, qty, startAction]);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useStockPoll(load, revision);

  async function submit() {
    if (!item || !action || busy) return;
    setBusy(true);
    setError("");
    const path = action === "receive" ? "receive" : action === "use" ? "use" : "count";
    const payload =
      action === "count" ? { counted: qty } : action === "use" ? { qty, jobNumber } : { qty };
    try {
      const response = await fetch(`/api/stock/items/${item.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not save. Your numbers are still on the screen.");
        return;
      }
      const verb = action === "receive" ? "Received" : action === "use" ? "Used" : "Counted";
      setSuccess({ text: `${verb}. ${item.name} is now ${body.item.qtyOnHand}.`, movementId: body.movement.id });
      setAction(null);
      await load();
    } catch {
      setError("Could not save. Your numbers are still on the screen.");
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!success) return;
    setBusy(true);
    try {
      const response = await fetch("/api/stock/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ movementId: success.movementId }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not undo");
        return;
      }
      setSuccess({ text: `Undone. ${body.item.name} is back to ${body.item.qtyOnHand}.`, movementId: "" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  const status = item ? stockStatus(item.qtyOnHand, item.lowStock) : null;

  return (
    <StockShell title={item?.name || "Item"}>
      {loading ? <p className="text-sm text-[#31427a]">Loading this item…</p> : null}
      {error ? <p className="rounded-md bg-[#fee2e2] p-3 text-sm text-[#9b1c1c]">{error}</p> : null}
      {success ? (
        <div className="stock-success rounded-xl p-4">
          <p className="font-semibold">{success.text}</p>
          {success.movementId ? (
            <button type="button" onClick={() => void undo()} className="mt-3 h-12 w-full rounded-md border-2 border-[#166534] bg-white">
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
      {item ? (
        <>
          <div className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4">
            <p className="text-5xl font-semibold leading-none">{item.qtyOnHand}</p>
            <p className="mt-1 text-sm text-[#31427a]">on hand</p>
            {status ? (
              <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}>{status.label}</span>
            ) : null}
            <p className="mt-3 text-sm">{item.location || "No shelf listed"}</p>
            <p className="text-sm text-[#31427a]">{item.partNumber || "No part number"} · {item.category || "No category"}</p>
            {item.unitCostLabel ? <p className="text-sm">Cost {item.unitCostLabel}</p> : null}
            {item.note ? <p className="mt-2 text-sm">{item.note}</p> : null}
            {item.lowStock ? <p className="mt-2 text-sm text-[#9a3412]">Order {item.suggestedOrderQty}</p> : null}
          </div>
          {action ? (
            <div className="rounded-xl border-2 border-[#182b6d] bg-white p-4">
              <h2 className="text-2xl">{action === "receive" ? "Receive" : action === "use" ? "Use" : "Count"}</h2>
              <div className="mt-3">
                <QtyPad value={qty} onChange={setQty} label={action === "count" ? "Number on the shelf" : "Quantity"} />
              </div>
              {action === "use" ? (
                <label className="mt-3 block text-sm">
                  Job number (optional)
                  <input value={jobNumber} onChange={(event) => setJobNumber(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3" placeholder="173128" />
                </label>
              ) : null}
              <button type="button" disabled={busy} onClick={() => void submit()} className="mt-4 h-14 w-full rounded-md bg-[#8cf675] text-lg text-[#182b6d] disabled:opacity-50">
                {busy ? "Saving…" : "Done"}
              </button>
              <button type="button" onClick={() => setAction(null)} className="mt-2 h-12 w-full rounded-md border-2 border-[#182b6d] bg-white">
                Cancel
              </button>
            </div>
          ) : null}
          <section>
            <h2 className="text-2xl">History</h2>
            {history.length === 0 ? <p className="mt-2 text-sm text-[#31427a]">No changes yet. Receive, use, or count this item to start the history.</p> : null}
            <div className="mt-2 grid gap-2">
              {history.map((row) => (
                <div key={row.id} className="rounded-lg border border-[#c5d0e6] bg-white p-3 text-sm">
                  <p className="font-semibold">
                    {row.actorName} · {row.type} · {row.qtyBefore} → {row.qtyAfter}
                  </p>
                  <p>{row.reason}</p>
                  <p className="text-[#31427a]">{row.createdAtLabel}</p>
                </div>
              ))}
            </div>
          </section>
          <div className="stock-dock grid grid-cols-3 gap-2">
            <button type="button" className="h-14 rounded-md bg-[#8cf675] text-[#182b6d]" onClick={() => { setAction("receive"); setQty("1"); }}>
              Receive
            </button>
            <button type="button" className="h-14 rounded-md border-2 border-[#182b6d] bg-white" onClick={() => { setAction("use"); setQty("1"); }}>
              Use
            </button>
            <button type="button" className="h-14 rounded-md border-2 border-[#182b6d] bg-white" onClick={() => { setAction("count"); setQty(String(item.qtyOnHand)); }}>
              Count
            </button>
          </div>
        </>
      ) : null}
      <Link href="/stock" className="text-sm underline">
        Back to home
      </Link>
    </StockShell>
  );
}
