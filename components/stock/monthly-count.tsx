"use client";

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
  const [includeSupplies, setIncludeSupplies] = useState(true);
  const [blindCount, setBlindCount] = useState(true);
  const [revision, setRevision] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [snapshots, setSnapshots] = useState<{ id: string; title: string; takenAt?: number; inventoryAssetCompareCents: number }[]>([]);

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
      setBlindCount(Boolean(body.settings?.blindCount));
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
    } finally {
      setBusy(false);
    }
  }

  async function saveBlind(next: boolean) {
    setBlindCount(next);
    await fetch("/api/stock/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
      body: JSON.stringify({ blindCount: next }),
    });
  }

  const pct = session && session.progress.total > 0 ? Math.round((session.progress.counted / session.progress.total) * 100) : 0;

  return (
    <StockShell title="Monthly count">
      <p className="stock-intro text-base text-[#24366e]">
        Walk shelf by shelf. The expected number stays hidden so the count stays honest. Pause any time and pick it up later.
      </p>
      {error ? <p className="rounded-md bg-[#fee2e2] p-3 text-sm text-[#9b1c1c]">{error}</p> : null}
      {loading ? <p className="text-sm text-[#31427a]">Loading…</p> : null}
      {session ? (
        <div className="rounded-xl border-2 border-[#182b6d] bg-white p-4">
          <p className="font-display text-2xl">{session.title}</p>
          <p className="mt-2 text-lg font-semibold">
            {session.progress.counted} of {session.progress.total} counted
          </p>
          <div className="mt-2 h-4 overflow-hidden rounded-full bg-[#eef2f8]">
            <div className="h-full bg-[#8cf675]" style={{ width: `${pct}%` }} />
          </div>
          <Link href={`/stock/count/${session.id}`} className="mt-4 flex h-14 items-center justify-center rounded-md bg-[#8cf675] text-[#182b6d]">
            {session.status === "paused" ? "Resume count" : "Keep counting"}
          </Link>
        </div>
      ) : canStart ? (
        <div className="rounded-xl border-2 border-[#9aabc8] bg-white p-4">
          <label className="flex min-h-12 items-center gap-3 text-base">
            <input className="stock-check" type="checkbox" checked={blindCount} onChange={(event) => void saveBlind(event.target.checked)} />
            Hide the expected number while counting
          </label>
          <label className="mt-2 flex min-h-12 items-center gap-3 text-base">
            <input className="stock-check" type="checkbox" checked={includeSupplies} onChange={(event) => setIncludeSupplies(event.target.checked)} />
            Include shop supplies
          </label>
          <button type="button" disabled={busy} onClick={() => void start()} className="mt-3 h-14 w-full rounded-md bg-[#8cf675] text-[#182b6d]">
            Start this month’s count
          </button>
        </div>
      ) : (
        <p className="text-sm text-[#31427a]">No count is open. Ask Ryan or Christine to start this month’s count.</p>
      )}
      <Link href="/stock/shelf-count" className="stock-link">
        Count one item instead
      </Link>
      {snapshots.length > 0 ? (
        <section>
          <h2 className="text-2xl">Past counts</h2>
          <div className="mt-2 grid gap-2">
            {snapshots.map((snap) => (
              <Link key={snap.id} href={`/stock/count/summary/${snap.id}`} className="rounded-lg border border-[#c5d0e6] bg-white p-3">
                {snap.title}
                {snap.takenAt ? ` · ${formatChicago(snap.takenAt)}` : ""}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </StockShell>
  );
}
