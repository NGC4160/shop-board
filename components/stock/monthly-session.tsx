"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QtyPad } from "@/components/stock/qty-pad";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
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
  progress: { total: number; counted: number; remaining: number; recounts: number };
};

type Loc = { location: string; total: number; counted: number; claimedBy: string | null };

export function MonthlyCountSession({ id }: { id: string }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [locations, setLocations] = useState<Loc[]>([]);
  const [location, setLocation] = useState<string | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [qty, setQty] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [message, setMessage] = useState("");
  const [scan, setScan] = useState("");

  const load = useCallback(async () => {
    try {
      const [sessionRes, meRes] = await Promise.all([
        fetch(`/api/stock/count/${id}`, { cache: "no-store" }),
        fetch("/api/tech/session"),
      ]);
      const body = await sessionRes.json();
      const me = await meRes.json();
      setAdmin(me.person?.role === "admin");
      if (!sessionRes.ok) {
        setError(body.error || "Could not open this count");
        return;
      }
      setError("");
      setSession(body.session);
      setLocations(body.locations ?? []);
      setRevision(body.revision ?? null);
    } catch {
      setError("Could not open this count. Check your signal.");
    }
  }, [id]);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);
  useStockPoll(load, revision);

  const current = useMemo(() => {
    if (!session || !location) return null;
    const lines = session.lines.filter((line) => !line.skipped && line.location === location);
    return lines.find((line) => line.countedQty == null || line.recountNeeded) ?? null;
  }, [session, location]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/stock/count/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || "Could not save");
        return null;
      }
      await load();
      return payload;
    } finally {
      setBusy(false);
    }
  }

  async function saveCount() {
    if (!current) return;
    const payload = await post({ action: "count", itemId: current.itemId, counted: qty });
    if (!payload) return;
    setMessage(`Saved ${current.name}.`);
    setQty("");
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
        return;
      }
      router.push(`/stock/count/summary/${body.snapshot.id}`);
    } finally {
      setBusy(false);
    }
  }

  const pct = session && session.progress.total > 0 ? Math.round((session.progress.counted / session.progress.total) * 100) : 0;
  const remaining = session?.lines.filter((line) => !line.skipped && line.countedQty == null) ?? [];
  const recounts = session?.lines.filter((line) => line.recountNeeded) ?? [];

  return (
    <StockShell title={session?.title || "Monthly count"}>
      {error ? <p className="rounded-md bg-[#fee2e2] p-3 text-sm text-[#9b1c1c]">{error}</p> : null}
      {message ? <p className="stock-success rounded-md p-3 text-sm">{message}</p> : null}
      {session ? (
        <>
          <p className="text-lg font-semibold">
            {session.progress.counted} of {session.progress.total} counted
          </p>
          <div className="h-4 overflow-hidden rounded-full bg-[#eef2f8]">
            <div className="h-full bg-[#8cf675]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm text-[#31427a]">
            {session.blindCount ? "Expected numbers are hidden." : "Expected numbers are visible."}{" "}
            {session.progress.remaining} left. {session.progress.recounts} need a recount.
          </p>
          {!location ? (
            <div className="grid gap-4">
              <p className="text-sm">Pick a shelf. Two people can count different shelves at the same time.</p>
              {(
                [
                  { title: "Parts", kind: "part" as const },
                  { title: "Shop supplies", kind: "supply" as const },
                ] as const
              ).map((section) => {
                const rows = locations.filter((row) =>
                  session.lines.some((line) => !line.skipped && line.location === row.location && line.kind === section.kind),
                );
                if (rows.length === 0) return null;
                return (
                  <section key={section.kind} className="grid gap-2">
                    <h2 className="text-xl">{section.title}</h2>
                    {rows.map((row) => (
                      <button
                        key={`${section.kind}-${row.location}`}
                        type="button"
                        className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4 text-left"
                        onClick={() => {
                          setLocation(row.location);
                          void post({ action: "claim", location: row.location });
                        }}
                      >
                        <p className="font-semibold">{row.location}</p>
                        <p className="text-sm text-[#31427a]">
                          {row.counted} of {row.total} counted
                          {row.claimedBy ? ` · ${row.claimedBy} is here` : ""}
                        </p>
                      </button>
                    ))}
                  </section>
                );
              })}
            </div>
          ) : current ? (
            <div className="rounded-xl border-2 border-[#182b6d] bg-white p-4">
              <p className="text-sm text-[#31427a]">{current.location}</p>
              <h2 className="text-2xl">{current.name}</h2>
              <p className="text-sm">{current.partNumber || "No part number"}</p>
              <form
                className="mt-3 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const needle = scan.trim().toLowerCase();
                  const match = session.lines.find(
                    (line) =>
                      !line.skipped &&
                      (line.barcode.trim().toLowerCase() === needle || line.partNumber.trim().toLowerCase() === needle),
                  );
                  if (!match) {
                    setError("No item on this count has that barcode. Type the number instead.");
                    return;
                  }
                  setLocation(match.location);
                  setScan("");
                  setError("");
                }}
              >
                <input value={scan} onChange={(event) => setScan(event.target.value)} className="h-12 flex-1 rounded-md px-3" placeholder="Scan or type barcode" />
                <button type="submit" className="h-12 rounded-md border-2 border-[#182b6d] bg-white px-3">
                  Find
                </button>
              </form>
              {current.expectedQty != null ? <p className="text-sm">Expected {current.expectedQty}</p> : null}
              {current.recountNeeded ? <p className="mt-2 text-sm text-[#9a3412]">Please recount this one. The first number was far from the books.</p> : null}
              <div className="mt-3">
                <QtyPad value={qty} onChange={setQty} label="Number on the shelf" />
              </div>
              <button type="button" disabled={busy || qty === ""} onClick={() => void saveCount()} className="mt-4 h-14 w-full rounded-md bg-[#8cf675] text-[#182b6d] disabled:opacity-50">
                Save and next
              </button>
              <button type="button" onClick={() => setLocation(null)} className="mt-2 h-12 w-full rounded-md border-2 border-[#182b6d] bg-white">
                Change shelf
              </button>
            </div>
          ) : (
            <div className="rounded-xl border-2 border-[#c5d0e6] bg-white p-4">
              <p className="font-semibold">This shelf is done.</p>
              <button type="button" onClick={() => setLocation(null)} className="mt-3 h-12 w-full rounded-md bg-[#8cf675] text-[#182b6d]">
                Pick another shelf
              </button>
            </div>
          )}
          {remaining.length > 0 ? (
            <section>
              <h2 className="text-xl">Not counted yet</h2>
              <p className="mt-2 text-sm font-semibold">Parts</p>
              <ul className="mt-1 grid gap-1 text-sm">
                {remaining.filter((line) => line.kind === "part").slice(0, 12).map((line) => (
                  <li key={line.itemId}>
                    {line.name} · {line.location}
                  </li>
                ))}
              </ul>
              {remaining.some((line) => line.kind === "supply") ? (
                <>
                  <p className="mt-3 text-sm font-semibold">Shop supplies</p>
                  <ul className="mt-1 grid gap-1 text-sm">
                    {remaining.filter((line) => line.kind === "supply").slice(0, 12).map((line) => (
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
            <section>
              <h2 className="text-xl">Needs a recount</h2>
              <ul className="mt-2 grid gap-1 text-sm text-[#9a3412]">
                {recounts.map((line) => (
                  <li key={line.itemId}>
                    {line.name} · counted by {line.countedByName}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="h-12 rounded-md border-2 border-[#182b6d] bg-white" onClick={() => void post({ action: session.status === "paused" ? "resume" : "pause" })}>
              {session.status === "paused" ? "Resume" : "Pause"}
            </button>
            {admin ? (
              <button type="button" disabled={busy} onClick={() => void finish()} className="h-12 rounded-md bg-[#182b6d] text-white">
                Finish count
              </button>
            ) : null}
          </div>
          {admin && session.includeSupplies ? (
            <button type="button" className="text-sm underline" onClick={() => void post({ action: "skip-supplies" })}>
              Skip shop supplies
            </button>
          ) : null}
        </>
      ) : null}
      <Link href="/stock/count" className="text-sm underline">
        Back to monthly count
      </Link>
    </StockShell>
  );
}
