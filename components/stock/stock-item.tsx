"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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

const UNDOABLE = new Set(["receive", "use", "count", "return"]);

export function StockItemPage({ id, startAction }: { id: string; startAction?: "receive" | "use" | "count" | null }) {
  const [item, setItem] = useState<Item | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [action, setAction] = useState<"receive" | "use" | "count" | null>(startAction ?? null);
  const [qty, setQty] = useState(startAction === "count" ? "" : "1");
  const [jobNumber, setJobNumber] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ text: string; movementId: string } | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/stock/items/${id}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not open that item. Go back and pick it from the list.");
        setItem(null);
        return;
      }
      setItem(body.item);
      setHistory(body.history ?? []);
      setRevision(body.revision ?? null);
      if (startAction === "count" && body.item) {
        setQty((current) => (current === "" ? String(body.item.qtyOnHand) : current));
      }
    } catch {
      setError("Could not open that item. Check your signal and try again.");
    } finally {
      setLoading(false);
    }
  }, [id, startAction]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useStockPoll(load, revision);

  function start(next: "receive" | "use" | "count") {
    setSuccess(null);
    setError("");
    setAction(next);
    setQty(next === "count" && item ? String(item.qtyOnHand) : "1");
  }

  async function submit() {
    if (!item || !action || busy) return;
    setBusy(true);
    setError("");
    setSuccess(null);
    const path = action === "receive" ? "receive" : action === "use" ? "use" : "count";
    const payload =
      action === "count" ? { counted: qty, reason } : action === "use" ? { qty, jobNumber, reason } : { qty, reason };
    try {
      const response = await fetch(`/api/stock/items/${item.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not save. Your numbers are still on the screen.");
        queueMicrotask(() => errorRef.current?.focus());
        return;
      }
      await load();
      const verb = action === "receive" ? "Received" : action === "use" ? "Used" : "Counted";
      setSuccess({ text: `${verb}. ${item.name} is now ${body.item.qtyOnHand}.`, movementId: body.movement.id });
      setAction(null);
      setReason("");
    } catch {
      setError("Could not save. Your numbers are still on the screen. Check your signal and tap Done again.");
      queueMicrotask(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  async function undo(movementId: string) {
    if (!movementId || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/stock/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ movementId }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not undo");
        return;
      }
      await load();
      setSuccess({ text: `Undone. ${body.item.name} is back to ${body.item.qtyOnHand}.`, movementId: "" });
    } finally {
      setBusy(false);
    }
  }

  const status = item ? stockStatus(item.qtyOnHand, item.lowStock) : null;
  const latestUndo = history.find((row) => UNDOABLE.has(row.type));

  return (
    <StockShell title={item?.name || "Item"}>
      {loading ? <p className="text-base text-[#24366e]">Loading this item…</p> : null}
      {success ? (
        <div className="stock-success rounded-xl p-4">
          <p className="font-semibold">{success.text}</p>
          {success.movementId ? (
            <button type="button" onClick={() => void undo(success.movementId)} className="mt-3 h-12 w-full rounded-md border-2 border-[#166534] bg-white">
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
      {item ? (
        <>
          <div className="rounded-xl border-2 border-[#9aabc8] bg-white p-4">
            <p className="text-5xl font-semibold leading-none">{item.qtyOnHand}</p>
            <p className="mt-1 text-base text-[#24366e]">on hand</p>
            {status ? <span className={`stock-chip mt-2 ${status.className}`}>{status.label}</span> : null}
            <p className="mt-3 text-base">{item.location || "No shelf listed"}</p>
            <p className="text-base text-[#24366e]">
              {item.partNumber || "No part number"} · {item.category || "No category"}
            </p>
            {item.unitCostLabel ? <p className="text-base">Cost {item.unitCostLabel}</p> : null}
            {item.note ? <p className="mt-2 text-base">{item.note}</p> : null}
            {item.lowStock ? <p className="mt-2 text-base text-[#9a3412]">Order {item.suggestedOrderQty}</p> : null}
          </div>
          {action ? (
            <form
              className="stock-form rounded-xl border-2 border-[#14245c] bg-white p-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <h2 className="text-2xl">{action === "receive" ? "Receive" : action === "use" ? "Use" : "Count"}</h2>
              <div className="mt-3">
                <QtyPad
                  inputId="item-qty"
                  value={qty}
                  onChange={setQty}
                  onEnter={() => void submit()}
                  label={action === "count" ? "Number on the shelf" : "Quantity"}
                />
              </div>
              {action === "use" ? (
                <label className="mt-3 block text-base" htmlFor="item-job">
                  Job number (optional)
                  <input id="item-job" value={jobNumber} onChange={(event) => setJobNumber(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3" placeholder="173128" />
                </label>
              ) : null}
              <label className="mt-3 block text-base" htmlFor="item-reason">
                Note (optional)
                <input id="item-reason" value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 h-12 w-full rounded-md px-3" placeholder="Why this changed" />
              </label>
              {error ? (
                <p ref={errorRef} tabIndex={-1} className="stock-error mt-3 rounded-md p-3 text-base">
                  {error}
                </p>
              ) : null}
              <button type="submit" disabled={busy} className="mt-4 h-14 w-full rounded-md bg-[#8cf675] text-lg text-[#14245c] disabled:opacity-50">
                {busy ? "Saving…" : "Done"}
              </button>
              <button type="button" onClick={() => setAction(null)} className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white">
                Cancel
              </button>
            </form>
          ) : error ? (
            <p className="stock-error rounded-md p-3 text-base">{error}</p>
          ) : null}
          <section>
            <h2 className="text-2xl">History</h2>
            {history.length === 0 ? <p className="mt-2 text-base text-[#24366e]">No changes yet. Receive, use, or count this item to start the history.</p> : null}
            <div className="mt-2 grid gap-2">
              {history.map((row) => (
                <div key={row.id} className="rounded-lg border-2 border-[#9aabc8] bg-white p-3 text-base">
                  <p className="font-semibold">
                    {row.actorName} · {row.type} · {row.qtyBefore} → {row.qtyAfter}
                  </p>
                  <p>{row.reason}</p>
                  <p className="text-[#24366e]">{row.createdAtLabel}</p>
                  {latestUndo?.id === row.id ? (
                    <button type="button" onClick={() => void undo(row.id)} className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white">
                      Undo this change
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
          <div className="stock-dock grid grid-cols-3 gap-2">
            <button type="button" className="h-14 rounded-md bg-[#8cf675] text-[#14245c]" onClick={() => start("receive")}>
              Receive
            </button>
            <button type="button" className="h-14 rounded-md border-2 border-[#14245c] bg-white" onClick={() => start("use")}>
              Use
            </button>
            <button type="button" className="h-14 rounded-md border-2 border-[#14245c] bg-white" onClick={() => start("count")}>
              Count
            </button>
          </div>
        </>
      ) : error ? (
        <p className="stock-error rounded-md p-3 text-base">{error}</p>
      ) : null}
      <Link href="/stock" className="stock-link">
        Back to home
      </Link>
    </StockShell>
  );
}
