"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { QtyPad } from "@/components/stock/qty-pad";
import { StockShell, newIdempotencyKey, stockStatus } from "@/components/stock/stock-shell";
import {
  EMPTY_QUEUE,
  readQueueState,
  stockWrite,
  subscribeQueue,
  waitingCount,
  type SentSave,
} from "@/components/stock/stock-queue";
import { useStockPoll } from "@/components/stock/use-stock-poll";
import { isStaleResponse, projectOnHand } from "@/lib/stock/offline-queue";
import { isLowStock, suggestedOrderQty } from "@/lib/stock/present";

type Item = {
  id: string;
  name: string;
  partNumber: string;
  barcode: string;
  location: string;
  category: string;
  vendor: string;
  qtyOnHand: number;
  minOnHand?: number | null;
  minOrderQty?: number | null;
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
  idempotencyKey?: string;
  undone?: boolean;
  canUndo?: boolean;
};

function plainReason(reason: string): string {
  return reason.replace(/^Undid (\w+)(?:\s+\S+)?$/, "Undid $1");
}

const REASONS = {
  receive: ["Delivery", "Customer return"],
  use: ["Customer job", "Damaged"],
  count: ["Shelf fix", "Damaged"],
} as const;

export function StockItemPage({ id, startAction }: { id: string; startAction?: "receive" | "use" | "count" | null }) {
  const [loaded, setItem] = useState<Item | null>(null);
  const [loadedHistory, setHistory] = useState<HistoryRow[]>([]);
  const [revision, setRevision] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [action, setAction] = useState<"receive" | "use" | "count" | null>(startAction ?? null);
  const [qty, setQty] = useState(startAction === "count" ? "" : "1");
  const [jobNumber, setJobNumber] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ text: string; movementId: string; waiting?: boolean } | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const queuedRef = useRef(false);
  const opener = useRef<"receive" | "use" | "count" | null>(startAction ?? null);
  const receiveBtn = useRef<HTMLButtonElement>(null);
  const useBtn = useRef<HTMLButtonElement>(null);
  const countBtn = useRef<HTMLButtonElement>(null);
  const loadSeq = useRef(0);
  const shown = useRef<{ revision: number | null; seq: number }>({ revision: null, seq: 0 });
  const queue = useSyncExternalStore(subscribeQueue, readQueueState, () => EMPTY_QUEUE);

  function focusOpener(options?: FocusOptions) {
    const which = opener.current;
    const button = which === "receive" ? receiveBtn.current : which === "use" ? useBtn.current : countBtn.current;
    queueMicrotask(() => button?.focus(options));
  }

  function closeForm() {
    setAction(null);
    setReason("");
    setJobNumber("");
    setError("");
    focusOpener();
  }

  /** Resolves true when the server answered with this item. Older answers are ignored. */
  const fetchItem = useCallback(
    async (quiet = false): Promise<boolean> => {
      const seq = ++loadSeq.current;
      try {
        const response = await fetch(`/api/stock/items/${id}`, { cache: "no-store" });
        const body = await response.json();
        if (!response.ok) {
          if (quiet || seq < loadSeq.current) return false;
          setError(body.error || "Could not open that item. Go back and pick it from the list.");
          setItem(null);
          return false;
        }
        const incoming = { revision: typeof body.revision === "number" ? (body.revision as number) : null, seq };
        if (isStaleResponse(shown.current, incoming)) return true;
        shown.current = incoming;
        setItem(body.item);
        setHistory(body.history ?? []);
        setRevision(incoming.revision);
        if (startAction === "count" && body.item) {
          setQty((current) => (current === "" ? String(body.item.qtyOnHand) : current));
        }
        return true;
      } catch {
        if (!quiet) setError((current) => current || "Could not open that item. Check your signal and try again.");
        return false;
      } finally {
        setLoading(false);
      }
    },
    [id, startAction],
  );

  const load = useCallback(async () => {
    await fetchItem();
  }, [fetchItem]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // Runs before "Sent N changes" shows, until this screen has the sent changes.
  async function refreshAfterSend(sent: SentSave[]) {
    const target = Math.max(0, ...sent.map((row) => row.revision ?? 0));
    // The server already reads past its cache for a save this browser made.
    for (let tries = 0; tries < 2; tries += 1) {
      if (tries > 0) await new Promise((resolve) => window.setTimeout(resolve, 2000));
      const answered = await fetchItem(true);
      if (answered && (shown.current.revision ?? 0) >= target) break;
    }
    if (!queuedRef.current) return;
    queuedRef.current = false;
    setError("");
    setAction(null);
    setSuccess(null);
    focusOpener({ preventScroll: true });
  }
  // A failed background refresh keeps the item on screen.
  const refresh = useCallback(async () => {
    await fetchItem(shown.current.revision != null);
  }, [fetchItem]);
  useStockPoll(refresh, revision, refreshAfterSend);

  function start(next: "receive" | "use" | "count") {
    setSuccess(null);
    setError("");
    opener.current = next;
    setAction(next);
    setReason("");
    setJobNumber("");
    setQty(next === "count" && item ? String(shownQty) : "1");
  }

  useEffect(() => {
    if (!action) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeForm();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // closeForm only resets local form state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  async function submit() {
    if (!item || !action || busy) return;
    setBusy(true);
    setError("");
    setSuccess(null);
    const path = action === "receive" ? "receive" : action === "use" ? "use" : "count";
    const payload =
      action === "count" ? { counted: qty, reason } : action === "use" ? { qty, jobNumber, reason } : { qty, reason };
    try {
      const response = await stockWrite(`/api/stock/items/${item.id}/${path}`, payload, newIdempotencyKey());
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not save. Your numbers are still on the screen.");
        queueMicrotask(() => errorRef.current?.focus());
        return;
      }
      await load();
      const verb = action === "receive" ? "Received" : action === "use" ? "Used" : "Counted";
      setSuccess({ text: `${verb}. ${item.name} is now ${body.item.qtyOnHand}.`, movementId: body.movement.id });
      closeForm();
    } catch {
      queuedRef.current = true;
      const waiting = waitingCount();
      setSuccess({
        text:
          waiting > 1
            ? `${waiting} saves waiting to send. They will go out when the signal returns.`
            : `Waiting to send: ${action} ${qty}. It will go out when the signal returns.`,
        movementId: "",
        waiting: true,
      });
      closeForm();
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
      queueMicrotask(() => successRef.current?.focus());
    } finally {
      setBusy(false);
    }
  }

  const projected = projectOnHand({
    itemId: id,
    qty: loaded?.qtyOnHand ?? 0,
    revision,
    appliedKeys: loadedHistory.map((row) => row.idempotencyKey ?? ""),
    sent: queue.sent,
    waiting: queue.waiting,
  });
  const confirmed = projected.newer.filter((row) => row.item && row.movement);
  const latest = confirmed[confirmed.length - 1];
  const item: Item | null = loaded && latest ? (latest.item as Item) : loaded;
  const history: HistoryRow[] = latest
    ? [
        ...confirmed.map((row, index) => ({ ...(row.movement as HistoryRow), canUndo: index === confirmed.length - 1 })).reverse(),
        ...loadedHistory.map((row) => ({ ...row, canUndo: false })),
      ]
    : loadedHistory;
  const shownQty = projected.qty;
  const projectedItem = { qtyOnHand: shownQty, minOnHand: item?.minOnHand ?? null, minOrderQty: item?.minOrderQty ?? null, deletedAt: null };
  const lowStock = projected.waiting ? isLowStock(projectedItem) : Boolean(item?.lowStock);
  const orderQty = projected.waiting ? suggestedOrderQty(projectedItem) : (item?.suggestedOrderQty ?? 0);
  const status = item ? stockStatus(shownQty, lowStock || shownQty <= 0) : null;
  const banner = success?.waiting && queue.waiting.length === 0 ? null : success;

  return (
    <StockShell title={item?.name || "Item"}>
      {loading ? <p className="text-base text-[#24366e]">Loading this item…</p> : null}
      {banner ? (
        <div
          ref={successRef}
          tabIndex={-1}
          className={`${banner.waiting ? "stock-warn" : "stock-success"} rounded-xl p-4`}
        >
          <p className="font-semibold">{banner.text}</p>
          {banner.movementId ? (
            <button type="button" onClick={() => void undo(banner.movementId)} className="mt-3 h-12 w-full rounded-md border-2 border-[#166534] bg-white">
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
      {item ? (
        <>
        <div className="stock-desktop-split">
          <div className="rounded-xl border-2 border-[#9aabc8] bg-white p-4">
            <p className="text-5xl font-semibold leading-none">{shownQty}</p>
            <p className="mt-1 text-base text-[#24366e]">on hand</p>
            {projected.waiting && shownQty !== projected.booked ? (
              <p className="mt-2 text-base font-semibold text-[#9a3412]">
                {projected.booked} on the books, {shownQty} after waiting saves send
              </p>
            ) : null}
            {status ? <span className={`stock-chip mt-2 ${status.className}`}>{status.label}</span> : null}
            <p className="mt-3 text-base">{item.location || "No shelf listed"}</p>
            <p className="text-base text-[#24366e]">
              {item.partNumber || "No part number"} · {item.category || "No category"}
            </p>
            {item.unitCostLabel ? <p className="text-base">Cost {item.unitCostLabel}</p> : null}
            {item.note ? <p className="mt-2 text-base">{item.note}</p> : null}
            {lowStock && orderQty > 0 ? (
              <p className="mt-2 text-base text-[#9a3412]">Order {orderQty}</p>
            ) : lowStock ? (
              <p className="mt-2 text-base text-[#9a3412]">Set a reorder amount</p>
            ) : null}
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
                  focusKey={`${action}-${item.id}`}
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
              <div className="stock-chips mt-3">
                {REASONS[action].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={reason === chip}
                    className={reason === chip ? "bg-[#8cf675]" : ""}
                    onClick={() => setReason(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>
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
              <button type="button" onClick={() => closeForm()} className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white">
                Cancel
              </button>
            </form>
          ) : error ? (
            <p className="stock-error rounded-md p-3 text-base">{error}</p>
          ) : null}
        </div>
          <section>
            <h2 className="text-2xl">History</h2>
            {history.length === 0 ? <p className="mt-2 text-base text-[#24366e]">No changes yet. Receive, use, or count this item to start the history.</p> : null}
            <div className="mt-2 grid gap-2">
              {history.map((row) => (
                <div key={row.id} className="rounded-lg border-2 border-[#9aabc8] bg-white p-3 text-base">
                  <p className="font-semibold">
                    {row.actorName} · {row.type} · {row.qtyBefore} → {row.qtyAfter}
                  </p>
                  <p>{plainReason(row.reason)}</p>
                  <p className="text-[#24366e]">{row.createdAtLabel}</p>
                  {row.undone ? <p className="mt-2 font-semibold">Undone</p> : null}
                  {row.canUndo ? (
                    <button type="button" onClick={() => void undo(row.id)} className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white">
                      Undo this change
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
          <div className="stock-dock grid grid-cols-3 gap-2">
            <button ref={receiveBtn} type="button" className="h-14 rounded-md bg-[#8cf675] text-[#14245c]" onClick={() => start("receive")}>
              Receive
            </button>
            <button ref={useBtn} type="button" className="h-14 rounded-md border-2 border-[#14245c] bg-white" onClick={() => start("use")}>
              Use
            </button>
            <button ref={countBtn} type="button" className="h-14 rounded-md border-2 border-[#14245c] bg-white" onClick={() => start("count")}>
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
