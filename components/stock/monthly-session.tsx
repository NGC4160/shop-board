"use client";

import { CheckCircle2 } from "lucide-react";
import { CountCard, CountList, CountProgress, CountStatusLine, countStatus, type CountConflict, type CountRow } from "@/components/stock/count-card";
import { CountReview, type ReviewLine } from "@/components/stock/count-review";
import { Empty, ErrorNotice, Loading, Notice } from "@/components/stock/stock-ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { stockWrite } from "@/components/stock/stock-queue";
import { useStockPoll } from "@/components/stock/use-stock-poll";
import { anchorShift, itemTotal, lineKey, needsCount, nextToCount, tallestLines } from "@/lib/stock/count-flow";

type Session = {
  id: string;
  title: string;
  status: string;
  includeSupplies: boolean;
  blindCount: boolean;
  lines: CountRow[];
  claims?: { location: string; actorId: string; actorName: string }[];
  progress: { total: number; counted: number; remaining: number; recounts: number };
};

/** The item on the card and the number typed for it. `picked` means chosen from the list. */
/** `back` is where to return after fixing an earlier count. */
type Active = { key: string; qty: string; picked: boolean; back?: string };

function draftKey(sessionId: string, itemId: string) {
  return `ngc-stock-count:${sessionId}:${itemId}`;
}

function startQty(session: Session, line: CountRow): string {
  const saved = window.localStorage.getItem(draftKey(session.id, lineKey(line)));
  if (saved != null) return saved;
  if (line.countedQty != null && !line.recountNeeded) return String(line.countedQty);
  if (!session.blindCount && line.expectedQty != null) return String(line.expectedQty);
  return "";
}

const countedByOther = (line: CountRow, meId: string) => line.countedQty != null && Boolean(line.countedById) && line.countedById !== meId;

export function MonthlyCountSession({ id }: { id: string }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [canPeek, setCanPeek] = useState(false);
  const [peek, setPeek] = useState(false);
  const peeking = useRef(false);
  const [meId, setMeId] = useState("");
  const [message, setMessage] = useState("");
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [active, setActive] = useState<Active | null>(null);
  const [conflict, setConflict] = useState<CountConflict | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [reviewLines, setReviewLines] = useState<ReviewLine[]>([]);

  const latest = useRef<{ active: Active | null; conflict: CountConflict | null; revision: number }>({ active: null, conflict: null, revision: -1 });
  const saving = useRef(false);
  const anchor = useRef<HTMLDivElement>(null);
  const held = useRef<number | null>(null);

  /** Remember where the controls sit so the next render leaves them there. */
  const hold = useCallback(() => {
    held.current = anchor.current ? anchor.current.getBoundingClientRect().top : null;
  }, []);

  useLayoutEffect(() => {
    const before = held.current;
    held.current = null;
    if (before == null || !anchor.current) return;
    const shift = anchorShift(before, anchor.current.getBoundingClientRect().top);
    if (shift) window.scrollBy(0, shift);
  });

  const show = useCallback((next: Active | null, clash: CountConflict | null = null) => {
    latest.current.active = next;
    latest.current.conflict = clash;
    setActive(next);
    setConflict(clash);
  }, []);

  const advance = useCallback(
    (from: Session, me: string, fromId: string | null) => {
      const next = from.status === "finished" ? null : nextToCount(from.lines, from.claims ?? [], me, fromId);
      show(next ? { key: lineKey(next), qty: startQty(from, next), picked: false } : null);
      setFocusTick((value) => value + 1);
    },
    [show],
  );

  const load = useCallback(async () => {
    try {
      const [sessionRes, meRes] = await Promise.all([
        fetch(`/api/stock/count/${id}${peeking.current ? "?reveal=1" : ""}`, { cache: "no-store" }),
        fetch("/api/tech/session"),
      ]);
      const body = await sessionRes.json();
      const me = await meRes.json();
      const who = (me.person?.id ?? "") as string;
      setAdmin(Boolean(body.canFinish));
      setCanPeek(Boolean(body.canSeeExpected));
      setMeId(who);
      if (!sessionRes.ok) {
        hold();
        setError(body.error || "Could not open this count");
        return;
      }
      if (typeof body.revision === "number") {
        if (body.revision < latest.current.revision) return;
        latest.current.revision = body.revision;
      }
      const fresh = body.session as Session;
      hold();
      setError("");
      setSession(fresh);
      setSnapshotId(body.snapshotId ?? null);
      setRevision(body.revision ?? null);
      if (fresh.status === "finished" && body.snapshotId) {
        router.replace(`/stock/count/summary/${body.snapshotId}`);
        return;
      }
      const now = latest.current.active;
      const line = now ? fresh.lines.find((row) => lineKey(row) === now.key && !row.skipped) : undefined;
      if (!now || !line) {
        advance(fresh, who, null);
      } else if (!latest.current.conflict && !now.picked && !needsCount(line)) {
        if (countedByOther(line, who) && now.qty !== "") {
          show(now, { key: now.key, name: line.countedByName ?? "someone", qty: line.countedQty ?? 0, mine: now.qty });
        } else {
          window.localStorage.removeItem(draftKey(id, now.key));
          advance(fresh, who, now.key);
        }
      }
    } catch {
      hold();
      setError("Could not open this count. Check your signal.");
    }
  }, [id, router, advance, hold, show]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useStockPoll(load, revision);

  const current = useMemo(
    () => (session && active ? (session.lines.find((line) => lineKey(line) === active.key) ?? null) : null),
    [session, active],
  );

  const sizers = useMemo(() => (session ? tallestLines(session.lines) : []), [session]);

  /** Resolves with the response body, or the HTTP status when refused. */
  async function post(body: Record<string, unknown>): Promise<{ ok: true; session: Session; line?: CountRow } | { ok: false; status: number }> {
    if (saving.current) return { ok: false, status: 0 };
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await stockWrite(`/api/stock/count/${id}`, peeking.current ? { ...body, reveal: true } : body, newIdempotencyKey());
      const payload = await response.json();
      hold();
      if (!response.ok) {
        setError(payload.error || "Could not save. Your number is still on the screen.");
        return { ok: false, status: response.status };
      }
      if (typeof payload.revision === "number") {
        latest.current.revision = payload.revision;
        setRevision(payload.revision);
      }
      setSession(payload.session);
      return payload;
    } catch {
      hold();
      setError("No signal. Your number is saved on this device and will send when the signal returns.");
      return { ok: false, status: 0 };
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function saveCount() {
    if (!current || !active || active.qty === "" || saving.current) return;
    if (!conflict && countedByOther(current, meId) && !current.recountNeeded) {
      show(active, { key: active.key, name: current.countedByName ?? "someone", qty: current.countedQty ?? 0, mine: active.qty });
      return;
    }
    const replace = Boolean(conflict);
    window.localStorage.setItem(draftKey(id, active.key), active.qty);
    const result = await post({ action: "count", itemId: current.itemId, lineId: current.lineId, counted: active.qty, replace });
    if (!result.ok) {
      // Someone else got there first. Reloading offers Keep mine or Use theirs.
      if (result.status === 409) await load();
      return;
    }
    window.localStorage.removeItem(draftKey(id, active.key));
    if (result.line?.recountNeeded) {
      show({ key: active.key, qty: startQty(result.session, result.line), picked: false, back: active.back });
      setLastSaved(null);
      setMessage("Saved. Please recount this one. The first number was far from the books.");
      setFocusTick((value) => value + 1);
      return;
    }
    const { remaining, recounts } = result.session.progress;
    const group = itemTotal(result.session.lines, current.itemId);
    const verb = active.picked ? "Updated to" : "Saved";
    const saved = group.count > 1 && group.total != null ? `${verb} ${active.qty}. Total for ${current.name}: ${group.total}.` : `${verb} ${active.qty} for ${current.name}.`;
    setMessage(remaining + recounts > 0 ? saved : `${group.count > 1 ? saved : `${verb} ${active.qty} for ${current.name}.`} Review the differences, then finish.`);
    setLastSaved(active.key);
    const back = active.back ? result.session.lines.find((line) => lineKey(line) === active.back && needsCount(line)) : undefined;
    if (back) {
      show({ key: lineKey(back), qty: startQty(result.session, back), picked: false });
      setFocusTick((value) => value + 1);
    } else {
      advance(result.session, meId, active.key);
    }
  }

  function useTheirs() {
    if (!conflict || !session) return;
    window.localStorage.removeItem(draftKey(id, conflict.key));
    hold();
    setError("");
    setMessage(`Using ${conflict.name}'s count of ${conflict.qty}.`);
    setLastSaved(null);
    advance(session, meId, conflict.key);
  }

  function pick(key: string) {
    const line = session?.lines.find((row) => lineKey(row) === key);
    if (!session || !line || saving.current) return;
    if (conflict) window.localStorage.removeItem(draftKey(id, conflict.key));
    hold();
    setError("");
    setMessage("");
    setLastSaved(null);
    const picked = !needsCount(line);
    const back = picked && active ? (active.picked ? active.back : active.key) : undefined;
    show({ key, qty: startQty(session, line), picked, back });
    setFocusTick((value) => value + 1);
  }

  function type(qty: string) {
    if (!active || saving.current) return;
    window.localStorage.setItem(draftKey(id, active.key), qty);
    show({ ...active, qty }, latest.current.conflict);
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
      setLastSaved(null);
      setError("");
      setReview(true);
    } catch {
      setError("Could not load the review. Check your signal and try again.");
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
    } catch {
      setError("Could not confirm the finish. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  function setPaused(paused: boolean) {
    setMessage("");
    setLastSaved(null);
    void post({ action: paused ? "pause" : "resume" });
  }

  const differences = reviewLines.filter((line) => line.difference !== 0 || line.stockChanged);
  const siblings = session && current ? session.lines.filter((line) => line.itemId === current.itemId && !line.skipped) : [];
  const group = current ? { count: siblings.length, index: siblings.indexOf(current) } : undefined;
  const last = lastSaved && lastSaved !== active?.key ? session?.lines.find((line) => lineKey(line) === lastSaved && !line.skipped) : undefined;
  const change = last && message ? { name: last.name, onChange: () => pick(lineKey(last)) } : null;
  const counting = Boolean(session && session.status === "open" && !review && current && active);

  return (
    <StockShell title={session?.title || "Monthly count"}>
      {!session && !error ? <Loading label="Loading this count…" rows={2} /> : null}
      {session?.status === "paused" ? (
        <Notice tone="info">
          <p>This count is paused. Tap Resume to keep going.</p>
        </Notice>
      ) : null}
      {session?.status === "finished" ? (
        <Notice tone="info">
          <p>This count is finished. {snapshotId ? "Opening the summary…" : "Open Past counts for the summary."}</p>
        </Notice>
      ) : null}
      {!counting && error ? <ErrorNotice onRetry={session ? undefined : () => void load()}>{error}</ErrorNotice> : null}
      {!counting && message && session?.status === "open" ? <CountStatusLine status={{ tone: "ok", text: message }} change={change} /> : null}
      {session && session.status !== "finished" ? (
        <div className="stock-form stock-stack">
          <CountProgress progress={session.progress} blind={session.blindCount} />
          {review ? (
            <CountReview
              differences={differences}
              partNumbers={Object.fromEntries(session.lines.map((line) => [lineKey(line), { ngcNumber: line.ngcNumber, partNumber: line.lineId ? "" : line.partNumber }]))}
              busy={busy}
              onRecount={(itemId, lineId) => {
                const key = lineKey({ itemId, lineId });
                void post({ action: "recount", itemId, lineId }).then((result) => {
                  if (!result.ok) return;
                  const line = result.session.lines.find((row) => lineKey(row) === key);
                  window.localStorage.removeItem(draftKey(id, key));
                  setReview(false);
                  setMessage("Enter the new count for this item.");
                  if (line) show({ key, qty: startQty(result.session, line), picked: false });
                });
              }}
              onApply={() => void finish()}
              onBack={() => {
                setReview(false);
                void load();
              }}
            />
          ) : session.status === "paused" ? (
            <div className="stock-card stock-stack">
              <p className="stock-strong">Paused.</p>
              <button type="button" className="stock-btn stock-btn-primary stock-btn-lg" onClick={() => setPaused(false)}>
                Resume
              </button>
            </div>
          ) : current && active ? (
            <CountCard
              line={current}
              sizers={sizers}
              group={group}
              qty={active.qty}
              busy={busy}
              status={countStatus(current, error, message)}
              conflict={conflict}
              focusKey={`${active.key}-${focusTick}`}
              anchorRef={anchor}
              onChange={type}
              onSave={() => void saveCount()}
              onUseTheirs={useTheirs}
              change={change}
            />
          ) : session.progress.total === 0 ? (
            <Empty title="Nothing to count.">This count has no items in it.</Empty>
          ) : (
            <Empty title="Every item is counted." icon={CheckCircle2}>
              Review the differences, then finish.
            </Empty>
          )}
          <div className={admin ? "stock-pair" : "stock-buttons"}>
            <button type="button" className="stock-btn stock-btn-secondary" onClick={() => setPaused(session.status !== "paused")}>
              {session.status === "paused" ? "Resume" : "Pause"}
            </button>
            {admin ? (
              <button
                type="button"
                disabled={busy || session.progress.remaining > 0 || session.progress.recounts > 0}
                onClick={() => void openReview()}
                className="stock-btn stock-btn-primary"
              >
                Finish count
              </button>
            ) : null}
          </div>
          {canPeek && session.blindCount && !review ? (
            <label className="stock-check">
              <input
                type="checkbox"
                checked={peek}
                onChange={(event) => {
                  peeking.current = event.target.checked;
                  setPeek(event.target.checked);
                  void load();
                }}
              />
              Show expected numbers
            </label>
          ) : null}
          {admin && session.includeSupplies ? (
            <button
              type="button"
              className="stock-link"
              onClick={() =>
                void post({ action: "skip-supplies" }).then((result) => {
                  if (result.ok && current?.kind === "supply") advance(result.session, meId, null);
                })
              }
            >
              Skip shop supplies
            </button>
          ) : null}
          <CountList lines={session.lines} activeId={counting ? (active?.key ?? null) : null} onPick={session.status === "open" && !review ? pick : undefined} />
        </div>
      ) : null}
      <Link href="/stock/count" className="stock-link">
        Back to monthly count
      </Link>
    </StockShell>
  );
}
