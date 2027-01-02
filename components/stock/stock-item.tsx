"use client";

import { Check, Undo2 } from "lucide-react";
import { Chip, Empty, ErrorNotice, Figures, Loading, Notice, PartNumber, Reason } from "@/components/stock/stock-ui";
import { movementLabel, stockStatus } from "@/lib/stock/display";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { QtyPad } from "@/components/stock/qty-pad";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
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
  const errorRef = useRef<HTMLDivElement>(null);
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
    } catch {
      setError("Could not undo. Check your signal and try again.");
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

  const actions = (
    <div className="stock-dock" role="group" aria-label="Change stock">
      <button ref={receiveBtn} type="button" className="stock-btn stock-btn-primary stock-btn-lg" onClick={() => start("receive")}>
        Receive
      </button>
      <button ref={useBtn} type="button" className="stock-btn stock-btn-secondary stock-btn-lg" onClick={() => start("use")}>
        Use
      </button>
      <button ref={countBtn} type="button" className="stock-btn stock-btn-secondary stock-btn-lg" onClick={() => start("count")}>
        Count
      </button>
    </div>
  );

  return (
    <StockShell title={item?.name || "Item"}>
      {loading ? <Loading label="Loading this item…" rows={2} /> : null}
      {banner ? (
        <Notice
          ref={successRef}
          tone={banner.waiting ? "warn" : "ok"}
          action={
            banner.movementId ? (
              <button type="button" onClick={() => void undo(banner.movementId)} className="stock-btn stock-btn-secondary">
                <Undo2 size={20} aria-hidden />
                Undo
              </button>
            ) : null
          }
        >
          <p className="stock-strong">{banner.text}</p>
        </Notice>
      ) : null}
      {item ? (
        <>
          <div className={action ? "stock-split stock-split-open" : "stock-split"}>
            <div className="stock-card stock-kpi">
              <div className="stock-kpi-head">
                <div>
                  <p className="stock-big">{shownQty}</p>
                  <p className="stock-kpi-label">on hand</p>
                </div>
                {status ? <Chip tone={status.tone}>{status.label}</Chip> : null}
              </div>
              {projected.waiting && shownQty !== projected.booked ? (
                <p className="stock-text stock-text-warn">
                  {projected.booked} on the books, {shownQty} after waiting saves send
                </p>
              ) : null}
              {lowStock && orderQty > 0 ? (
                <p className="stock-text stock-text-warn">Order {orderQty}</p>
              ) : lowStock ? (
                <p className="stock-text stock-text-warn">Set a reorder amount</p>
              ) : null}
              <Figures
                rows={[
                  { label: "Shelf", value: item.location || "No shelf listed" },
                  { label: "Part number", value: <PartNumber value={item.partNumber} /> },
                  { label: "Category", value: item.category || "No category" },
                  ...(item.unitCostLabel ? [{ label: "Cost", value: item.unitCostLabel }] : []),
                ]}
              />
              {item.note ? <p className="stock-text stock-note">{item.note}</p> : null}
            </div>
            {action ? (
              <form
                className="stock-card stock-card-focus stock-form stock-stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                <h2 className="stock-h2">{action === "receive" ? "Receive" : action === "use" ? "Use" : "Count"}</h2>
                <QtyPad
                  inputId="item-qty"
                  focusKey={`${action}-${item.id}`}
                  value={qty}
                  onChange={setQty}
                  onEnter={() => void submit()}
                  label={action === "count" ? "Number on the shelf" : "Quantity"}
                />
                {action === "use" ? (
                  <div className="stock-field">
                    <label className="stock-label" htmlFor="item-job">
                      Job number (optional)
                    </label>
                    <input id="item-job" value={jobNumber} onChange={(event) => setJobNumber(event.target.value)} className="stock-input stock-code-input" placeholder="173128" autoComplete="off" />
                  </div>
                ) : null}
                <div className="stock-chips" role="group" aria-label="Quick reasons">
                  {REASONS[action].map((chip) => (
                    <button key={chip} type="button" aria-pressed={reason === chip} onClick={() => setReason(chip)}>
                      {reason === chip ? <Check size={18} strokeWidth={3} aria-hidden /> : null}
                      {chip}
                    </button>
                  ))}
                </div>
                <div className="stock-field">
                  <label className="stock-label" htmlFor="item-reason">
                    Note (optional)
                  </label>
                  <input id="item-reason" value={reason} onChange={(event) => setReason(event.target.value)} className="stock-input" placeholder="Why this changed" />
                </div>
                {error ? <ErrorNotice ref={errorRef}>{error}</ErrorNotice> : null}
                <div className="stock-buttons">
                  <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
                    {busy ? "Saving…" : "Done"}
                  </button>
                  <button type="button" onClick={() => closeForm()} className="stock-btn stock-btn-secondary">
                    Cancel
                  </button>
                </div>
              </form>
            ) : error ? (
              <ErrorNotice>{error}</ErrorNotice>
            ) : null}
            {actions}
          </div>
          <section className="stock-section">
            <h2 className="stock-h2 stock-h2-rule">History</h2>
            {history.length === 0 ? <Empty title="No changes yet.">Receive, use, or count this item to start the history.</Empty> : null}
            <div className="stock-rows">
              {history.map((row) => (
                <div key={row.id} className="stock-card stock-entry">
                  <div className="stock-entry-head">
                    <p className="stock-strong">
                      {movementLabel(row.type)} · {row.actorName}
                    </p>
                    <p className="stock-change">
                      {row.qtyBefore} → {row.qtyAfter}
                    </p>
                  </div>
                  <Reason reason={row.reason} jobNumber={row.jobNumber} />
                  <p className="stock-muted">{row.createdAtLabel}</p>
                  {row.undone ? (
                    <p>
                      <Chip tone="info">Undone</Chip>
                    </p>
                  ) : null}
                  {row.canUndo ? (
                    <button type="button" onClick={() => void undo(row.id)} className="stock-btn stock-btn-secondary stock-entry-action">
                      Undo this change
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </>
      ) : error ? (
        <ErrorNotice
          onRetry={() => {
            setError("");
            setLoading(true);
            void load();
          }}
        >
          {error}
        </ErrorNotice>
      ) : null}
      <Link href="/stock" className="stock-link">
        Back to home
      </Link>
    </StockShell>
  );
}
