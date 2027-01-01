"use client";

import { useState } from "react";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { SAMPLE_IMPORT_CSV, SAMPLE_SUPPLY_CSV } from "@/lib/stock/sample";

type Diff = { action: string; reason: string; incoming: { name: string }; changes: string[] };

export function StockImport() {
  const [kind, setKind] = useState<"part" | "supply">("part");
  const [csv, setCsv] = useState(SAMPLE_IMPORT_CSV);
  const [preview, setPreview] = useState<Diff[] | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function runPreview() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/stock/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, kind, source: "csv" }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not preview");
        setPreview(null);
        return;
      }
      setPreview(body.preview ?? []);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true);
    try {
      const response = await fetch("/api/stock/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ csv, kind, confirm: true }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not import");
        return;
      }
      setMessage(`Imported. Added ${body.added}, updated ${body.updated}, unchanged ${body.unchanged}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StockShell title="Import">
      <p className="text-sm text-[#31427a]">
        Preview first. This preview uses SAMPLE test rows only. Do not paste the live year-end sheet until Ryan says to.
        After import, use Monthly Count for the weekend audit if you want a guided walk.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`h-12 rounded-md border-2 border-[#182b6d] ${kind === "part" ? "bg-[#8cf675]" : "bg-white"}`} onClick={() => { setKind("part"); setCsv(SAMPLE_IMPORT_CSV); setPreview(null); }}>
          Parts
        </button>
        <button type="button" className={`h-12 rounded-md border-2 border-[#182b6d] ${kind === "supply" ? "bg-[#8cf675]" : "bg-white"}`} onClick={() => { setKind("supply"); setCsv(SAMPLE_SUPPLY_CSV); setPreview(null); }}>
          Supplies
        </button>
      </div>
      <textarea value={csv} onChange={(event) => { setCsv(event.target.value); setPreview(null); }} className="min-h-40 w-full rounded-md p-3 text-sm" />
      {error ? <p className="text-sm text-[#9b1c1c]">{error}</p> : null}
      {message ? <p className="stock-success rounded-md p-3 text-sm">{message}</p> : null}
      <button type="button" disabled={busy} onClick={() => void runPreview()} className="h-12 rounded-md border-2 border-[#182b6d] bg-white">
        Preview changes
      </button>
      {preview ? (
        <div className="grid gap-2">
          {preview.map((row, index) => (
            <p key={`${row.incoming.name}-${index}`} className="rounded-md bg-white p-3 text-sm">
              {row.action}: {row.incoming.name} {row.changes.length ? `(${row.changes.join(", ")})` : ""}
            </p>
          ))}
          <button type="button" disabled={busy} onClick={() => void commit()} className="h-14 rounded-md bg-[#8cf675] text-[#182b6d]">
            Commit this preview
          </button>
        </div>
      ) : null}
    </StockShell>
  );
}
