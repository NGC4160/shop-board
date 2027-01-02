"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QtyPad } from "@/components/stock/qty-pad";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { stockWrite } from "@/components/stock/stock-queue";
import { useStockPoll } from "@/components/stock/use-stock-poll";

type Line = {
  itemId: string;
  kind: "part" | "supply";
  name: string;
  location: string;
  partNumber: string;
  barcode: string;
  expectedQty: number | null;
  countedQty: number | null;
  countedById: string | null;
  countedByName: string | null;
  recountNeeded: boolean;
  skipped: boolean;
};

type Session = {
  id: string;
  title: string;
  status: string;
  includeSupplies: boolean;
  blindCount: boolean;
  lines: Line[];
  claims?: { location: string; actorId: string; actorName: string }[];
  progress: { total: number; counted: number; remaining: number; recounts: number };
};

type Conflict = { itemId: string; name: string; qty: number; mine: string };

type ReviewLine = {
  itemId: string;
  name: string;
  countedQty: number;
  currentQty: number;
  adjustedQty: number;
  difference: number;
  stockChanged: boolean;
  changeNote: string | null;
};

function draftKey(sessionId: string, itemId: string) {
  return `ngc-stock-count:${sessionId}:${itemId}`;
}

function shelfOrder(lines: Line[]): Line[] {
  return [...lines].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "part" ? -1 : 1;
    const shelf = a.location.localeCompare(b.location, undefined, { sensitivity: "base", numeric: true });
    if (shelf !== 0) return shelf;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
}

export function MonthlyCountSession({ id }: { id: string }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [qty, setQty] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [meId, setMeId] = useState("");
  const [message, setMessage] = useState("");
  const [review, setReview] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [reviewLines, setReviewLines] = useState<ReviewLine[]>([]);

  const load = useCallback(async () => {
    try {
      const [sessionRes, meRes] = await Promise.all([
        fetch(`/api/stock/count/${id}`, { cache: "no-store" }),
        fetch("/api/tech/session"),
      ]);
      const body = await sessionRes.json();
      const me = await meRes.json();
      setAdmin(me.person?.role === "admin");
      setMeId(me.person?.id ?? "");
      if (!sessionRes.ok) {
        setError(body.error || "Could not open this count");
        return;
      }
      setError("");
      setSession(body.session);
      setSnapshotId(body.snapshotId ?? null);
      setRevision(body.revision ?? null);
      if (body.session?.status === "finished" && body.snapshotId) {
        router.replace(`/stock/count/summary/${body.snapshotId}`);
      }
    } catch {
      setError("Could not open this count. Check your signal.");
    }
  }, [id, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useStockPoll(load, revision);

  const nextLine = useMemo(() => {
    if (!session || session.status === "finished") return null;
    const open = shelfOrder(session.lines.filter((line) => !line.skipped));
    const claimedElsewhere = new Set(
      (session.claims ?? []).filter((claim) => claim.actorId !== meId).map((claim) => claim.location),
    );
    const free = open.filter((line) => !claimedElsewhere.has(line.location));
    const pool = free.length > 0 ? free : open;
    return pool.find((line) => line.recountNeeded) ?? pool.find((line) => line.countedQty == null) ?? null;
  }, [session, meId]);

  const current = useMemo(() => {
    if (!session) return null;
    if (conflict) return session.lines.find((line) => line.itemId === conflict.itemId) ?? nextLine;
    if (activeId) {
      const held = session.lines.find((line) => line.itemId === activeId && !line.skipped);
      if (held && (held.countedQty == null || held.recountNeeded || qty !== "")) return held;
    }
    return nextLine;
  }, [session, conflict, activeId, qty, nextLine]);

  useEffect(() => {
    if (!current || conflict) return;
    const timer = window.setTimeout(() => {
      setActiveId(current.itemId);
      setMessage("");
      const saved = window.localStorage.getItem(draftKey(id, current.itemId));
      if (saved != null) setQty(saved);
      else if (!session?.blindCount && current.expectedQty != null) setQty(String(current.expectedQty));
      else setQty("");
      setFocusTick((value) => value + 1);
    }, 0);
    return () => window.clearTimeout(timer);
    // current is read from the item id above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.itemId, conflict, id, session?.blindCount, current?.expectedQty]);

  useEffect(() => {
    if (!session || !activeId || conflict) return;
    const line = session.lines.find((row) => row.itemId === activeId);
    const mine = window.localStorage.getItem(draftKey(id, activeId)) ?? qty;
    if (!line || line.countedQty == null || !line.countedById || line.countedById === meId) return;
    if (mine === "") return;
    const timer = window.setTimeout(() => {
      setConflict({
        itemId: line.itemId,
        name: line.countedByName ?? "someone",
        qty: line.countedQty ?? 0,
        mine,
      });
      setQty(mine);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [session, activeId, conflict, id, meId, qty]);

  async function post(body: Record<string, unknown>, key = newIdempotencyKey()) {
    setBusy(true);
    setError("");
    try {
      const response = await stockWrite(`/api/stock/count/${id}`, body, key);
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || "Could not save. Your number is still on the screen.");
        return null;
      }
      await load();
      return payload;
    } catch {
      setError("No signal. Your number is saved on this device and will send when the signal returns.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveCount(replace = false) {
    if (!current || qty === "") return;
    window.localStorage.setItem(draftKey(id, current.itemId), qty);
    const payload = await post({ action: "count", itemId: current.itemId, counted: qty, replace });
    if (!payload) return;
    window.localStorage.removeItem(draftKey(id, current.itemId));
    const left = (payload.session?.progress?.remaining ?? 1) as number;
    const recount = Boolean(payload.line?.recountNeeded);
    setMessage(
      recount
        ? `Saved ${current.name}. Please recount this item.`
        : left > 0
          ? `Saved ${current.name}. Next item is ready.`
          : `Saved ${current.name}. Review the differences, then finish.`,
    );
    setConflict(null);
    setActiveId(null);
    setQty("");
    setFocusTick((value) => value + 1);
  }

  function useTheirs() {
    if (!conflict) return;
    window.localStorage.removeItem(draftKey(id, conflict.itemId));
    setConflict(null);
    setActiveId(null);
    setQty("");
    setMessage(`Using ${conflict.name}'s count of ${conflict.qty}.`);
    setFocusTick((value) => value + 1);
  }

  async function openReview() {
    setBusy(true);
    try {
      const response = await fetch(`/api/stock/count/${id}?reveal=1`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not load the review");
        return;
      }
      setSession(body.session);
      setReviewLines(Array.isArray(body.review) ? body.review : []);
      setMessage("");
      setReview(true);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    try {
      const response = await fetch(`/api/stock/count/${id}/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ confirm: true }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not finish");
        setReview(false);
        return;
      }
      router.push(`/stock/count/summary/${body.snapshot.id}`);
    } finally {
      setBusy(false);
    }
  }

  const pct = session && session.progress.total > 0 ? Math.round((session.progress.counted / session.progress.total) * 100) : 0;
  const remaining = session ? shelfOrder(session.lines.filter((line) => !line.skipped && line.countedQty == null)) : [];
  const recounts = session?.lines.filter((line) => line.recountNeeded) ?? [];
  const differences = reviewLines.filter((line) => line.difference !== 0 || line.stockChanged);

  return (
    <StockShell title={session?.title || "Monthly count"}>
      {error ? <p className="stock-error rounded-md p-3 text-base">{error}</p> : null}
      {message && session?.status !== "paused" ? <p className="stock-success rounded-md p-3 text-base">{message}</p> : null}
      {conflict ? (
        <div className="rounded-md border-2 border-[#9a3412] bg-[#ffedd5] p-3 text-base text-[#9a3412]">
          <p className="font-semibold">
            Already counted by {conflict.name}: {conflict.qty}
          </p>
          <p className="mt-1">Your number {conflict.mine} is still here.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="h-12 rounded-md bg-[#8cf675] text-[#14245c]" onClick={() => void saveCount(true)}>
              Keep mine
            </button>
            <button type="button" className="h-12 rounded-md border-2 border-[#14245c] bg-white text-[#14245c]" onClick={useTheirs}>
              Use theirs
            </button>
          </div>
        </div>
      ) : null}
      {session?.status === "paused" ? (
        <p className="rounded-md border-2 border-[#14245c] bg-white p-3 text-base">This count is paused. Tap Resume to keep going.</p>
      ) : null}
      {session?.status === "finished" ? (
        <p className="mt-2 text-base">This count is finished. {snapshotId ? "Opening the summary…" : "Open Past counts for the summary."}</p>
      ) : null}
      {session && session.status !== "finished" ? (
        <>
          <p className="text-lg font-semibold">
            {session.progress.counted} of {session.progress.total} counted
          </p>
          <div
            className="h-4 overflow-hidden rounded-full bg-[#eef2f8]"
            role="progressbar"
            aria-valuenow={session.progress.counted}
            aria-valuemin={0}
            aria-valuemax={session.progress.total}
          >
            <div className="h-full bg-[#8cf675]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-base text-[#24366e]">
            {session.blindCount ? "Expected numbers are hidden." : "Expected numbers are filled in."} {session.progress.remaining} left.{" "}
            {session.progress.recounts === 1 ? "1 needs a recount." : `${session.progress.recounts} need a recount.`}
          </p>
          {review ? (
            <div className="rounded-xl border-2 border-[#14245c] bg-white p-4">
              <h2 className="text-2xl">Review differences</h2>
              <p className="mt-2 text-base">Check these against current stock before the shelf numbers change.</p>
              {differences.length === 0 ? <p className="mt-2 text-base">No differences. Counted numbers match current stock.</p> : null}
              <ul className="mt-2 grid gap-3 text-base">
                {differences.map((line) => (
                  <li key={line.itemId} className="rounded-md border-2 border-[#9aabc8] p-3">
                    <p className="font-semibold">{line.name}</p>
                    <p>
                      Current stock {line.currentQty}, counted {line.countedQty}
                      {line.adjustedQty !== line.countedQty ? `, on hand after finish ${line.adjustedQty}` : ""}
                    </p>
                    {line.changeNote ? <p className="mt-1 font-semibold text-[#9a3412]">{line.changeNote}</p> : null}
                    {line.difference !== 0 ? (
                      <p className="mt-1">
                        Difference {line.difference > 0 ? "+" : ""}
                        {line.difference}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white"
                      onClick={() => {
                        void post({ action: "recount", itemId: line.itemId }).then((payload) => {
                          if (!payload) return;
                          setReview(false);
                          setActiveId(line.itemId);
                          setQty("");
                        });
                      }}
                    >
                      Recount
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={busy} onClick={() => void finish()} className="mt-4 h-14 w-full rounded-md bg-[#14245c] text-white">
                {busy ? "Saving…" : "Confirm and apply"}
              </button>
              <button type="button" onClick={() => setReview(false)} className="mt-2 h-12 w-full rounded-md border-2 border-[#14245c] bg-white">
                Go back
              </button>
            </div>
          ) : session.status === "paused" ? (
            <div className="rounded-xl border-2 border-[#14245c] bg-white p-4">
              <p className="font-semibold">Paused.</p>
              <button
                type="button"
                className="mt-3 h-12 w-full rounded-md bg-[#8cf675] text-[#14245c]"
                onClick={() => {
                  setMessage("");
                  void post({ action: "resume" });
                }}
              >
                Resume
              </button>
            </div>
          ) : current ? (
            <form
              className="stock-form rounded-xl border-2 border-[#14245c] bg-white p-4"
              onSubmit={(event) => {
                event.preventDefault();
                void saveCount(Boolean(conflict));
              }}
            >
              <p className="text-base text-[#24366e]">
                {current.kind === "supply" ? "Shop supplies" : "Parts"} · {current.location}
              </p>
              <h2 className="text-2xl">{current.name}</h2>
              <p className="text-base">{current.partNumber || "No part number"}</p>
              {current.expectedQty != null ? <p className="text-base">Expected {current.expectedQty}</p> : null}
              {current.recountNeeded && !conflict ? (
                <p className="mt-2 text-base text-[#9a3412]">Please recount this one. The first number was far from the books.</p>
              ) : null}
              <div className="mt-3">
                <QtyPad
                  inputId="monthly-qty"
                  focusKey={`${current.itemId}-${focusTick}`}
                  value={qty}
                  onChange={(next) => {
                    setQty(next);
                    window.localStorage.setItem(draftKey(id, current.itemId), next);
                  }}
                  onEnter={() => void saveCount(Boolean(conflict))}
                  label="Number on the shelf"
                />
              </div>
              {conflict ? null : (
                <button type="submit" disabled={busy || qty === ""} className="mt-4 h-14 w-full rounded-md bg-[#8cf675] text-[#14245c] disabled:opacity-50">
                  {busy ? "Saving…" : "Save and next"}
                </button>
              )}
            </form>
          ) : (
            <div className="rounded-xl border-2 border-[#9aabc8] bg-white p-4">
              <p className="font-semibold">Every item is counted.</p>
              <p className="mt-1 text-base">Review the differences, then finish.</p>
            </div>
          )}
          {remaining.length > 0 ? (
            <section className="mt-4">
              <h2 className="text-xl">Not counted yet</h2>
              <p className="mt-2 text-base font-semibold">Parts</p>
              <ul className="mt-1 grid gap-1 text-base">
                {remaining
                  .filter((line) => line.kind === "part")
                  .map((line) => (
                    <li key={line.itemId}>
                      {line.name} · {line.location}
                    </li>
                  ))}
              </ul>
              {remaining.some((line) => line.kind === "supply") ? (
                <>
                  <p className="mt-3 text-base font-semibold">Shop supplies</p>
                  <ul className="mt-1 grid gap-1 text-base">
                    {remaining
                      .filter((line) => line.kind === "supply")
                      .map((line) => (
                        <li key={line.itemId}>
                          {line.name} · {line.location}
                        </li>
                      ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}
          {recounts.length > 0 ? (
            <section className="mt-4">
              <h2 className="text-xl">Needs a recount</h2>
              <ul className="mt-2 grid gap-1 text-base text-[#9a3412]">
                {recounts.map((line) => (
                  <li key={line.itemId}>
                    {line.name} · counted by {line.countedByName}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="h-12 rounded-md border-2 border-[#14245c] bg-white"
              onClick={() => {
                setMessage("");
                void post({ action: session.status === "paused" ? "resume" : "pause" });
              }}
            >
              {session.status === "paused" ? "Resume" : "Pause"}
            </button>
            {admin ? (
              <button
                type="button"
                disabled={busy || session.progress.remaining > 0 || session.progress.recounts > 0}
                onClick={() => void openReview()}
                className="h-12 rounded-md bg-[#14245c] text-white disabled:opacity-50"
              >
                Finish count
              </button>
            ) : null}
          </div>
          {admin && session.includeSupplies ? (
            <button type="button" className="stock-link" onClick={() => void post({ action: "skip-supplies" })}>
              Skip shop supplies
            </button>
          ) : null}
        </>
      ) : null}
      <Link href="/stock/count" className="stock-link">
        Back to monthly count
      </Link>
    </StockShell>
  );
}
