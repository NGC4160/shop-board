"use client";

import { ChevronRight, ClipboardCheck } from "lucide-react";
import { Chip, Empty, ErrorNotice, Loading, Progress } from "@/components/stock/stock-ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { useStockPoll } from "@/components/stock/use-stock-poll";
import { formatChicago } from "@/lib/stock/time";

type Session = {
  id: string;
  title: string;
  status: string;
  includeSupplies: boolean;
  blindCount: boolean;
  progress: { total: number; counted: number; remaining: number; recounts: number };
};

export function MonthlyCountHome() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [canStart, setCanStart] = useState(false);
  const [canSet, setCanSet] = useState(false);
  const [includeSupplies, setIncludeSupplies] = useState(true);
  const [blindCount, setBlindCount] = useState(true);
  const [perVendor, setPerVendor] = useState(true);
  const [revision, setRevision] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [snapshots, setSnapshots] = useState<{ id: string; title: string; takenAt?: number }[]>([]);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/stock/count", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not load the monthly count");
        return;
      }
      setError("");
      setSession(body.session);
      setCanStart(Boolean(body.canStart));
      setCanSet(Boolean(body.canChangeSettings));
      setBlindCount(Boolean(body.settings?.blindCount));
      setPerVendor(body.settings?.perVendorCounts !== false);
      setSnapshots(body.snapshots ?? []);
      setRevision(body.revision ?? null);
    } catch {
      setError("Could not load the monthly count. Check your signal.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useStockPoll(load, revision);

  async function start() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/stock/count", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ includeSupplies }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not start the count");
        return;
      }
      router.push(`/stock/count/${body.session.id}`);
    } catch {
      setError("Could not start the count. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveSetting(field: "blindCount" | "perVendorCounts", next: boolean) {
    const set = field === "blindCount" ? setBlindCount : setPerVendor;
    set(next);
    setError("");
    try {
      const response = await fetch("/api/stock/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ [field]: next }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        set(!next);
        setError(body.error || "Could not save that setting");
      }
    } catch {
      set(!next);
      setError("Could not save that setting. Check your signal and try again.");
    }
  }

  const ready = !loading && !(error && revision == null);

  return (
    <StockShell title="Monthly count">
      <div className="stock-form stock-stack">
        <p className="stock-intro">Walk shelf by shelf. The expected number stays hidden so the count stays honest. Pause any time and pick it up later.</p>
        {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : null}
        {loading ? <Loading label="Loading the monthly count…" rows={2} /> : null}
        {!ready ? null : session ? (
          <div className="stock-card stock-card-focus stock-stack">
            <div className="stock-entry-head">
              <h2 className="stock-h2">{session.title}</h2>
              <Chip tone={session.status === "paused" ? "warn" : "info"}>{session.status === "paused" ? "Paused" : "In progress"}</Chip>
            </div>
            <div className="stock-stack-tight">
              <p className="stock-strong stock-num">
                {session.progress.counted} of {session.progress.total} counted
              </p>
              <Progress counted={session.progress.counted} total={session.progress.total} />
            </div>
            <Link href={`/stock/count/${session.id}`} className="stock-btn stock-btn-primary stock-btn-lg">
              {session.status === "paused" ? "Resume count" : "Keep counting"}
            </Link>
          </div>
        ) : canStart || canSet ? (
          <div className="stock-card stock-card-focus stock-stack">
            <div className="stock-checks">
              {canSet ? (
                <label className="stock-check">
                  <input type="checkbox" checked={blindCount} onChange={(event) => void saveSetting("blindCount", event.target.checked)} />
                  Hide the expected number while counting
                </label>
              ) : null}
              {canStart ? (
                <label className="stock-check">
                  <input type="checkbox" checked={includeSupplies} onChange={(event) => setIncludeSupplies(event.target.checked)} />
                  Include shop supplies
                </label>
              ) : null}
              {canSet ? (
                <label className="stock-check">
                  <input type="checkbox" checked={perVendor} onChange={(event) => void saveSetting("perVendorCounts", event.target.checked)} />
                  Count each vendor separately everywhere
                </label>
              ) : null}
            </div>
            {canStart ? (
              <button type="button" disabled={busy} onClick={() => void start()} className="stock-btn stock-btn-primary stock-btn-lg">
                {busy ? "Starting…" : "Start this month’s count"}
              </button>
            ) : (
              <p className="stock-muted">No count is open. Ask an admin to start this month’s count.</p>
            )}
          </div>
        ) : (
          <Empty title="No count is open." icon={ClipboardCheck}>
            Ask an admin to start this month’s count.
          </Empty>
        )}
        <Link href="/stock/shelf-count" className="stock-link">
          Count one item instead
        </Link>
        {ready ? (
          <section className="stock-section">
            <h2 className="stock-h2 stock-h2-rule">Past counts</h2>
            {snapshots.length === 0 ? <Empty title="No finished counts yet.">Each finished month shows up here.</Empty> : null}
            <div className="stock-rows">
              {snapshots.map((snap) => (
                <Link key={snap.id} href={`/stock/count/summary/${snap.id}`} className="stock-row">
                  <span className="stock-row-main">
                    <span className="stock-strong">{snap.title}</span>
                    {snap.takenAt ? <span className="stock-muted">{formatChicago(snap.takenAt)}</span> : null}
                  </span>
                  <ChevronRight className="stock-row-chevron" size={20} aria-hidden />
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </StockShell>
  );
}
