"use client";

import { useState } from "react";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { SAMPLE_IMPORT_CSV, SAMPLE_SUPPLY_CSV } from "@/lib/stock/sample";

type Diff = {
  action: string;
  reason: string;
  incoming: { name: string; qtyOnHand: number; location: string };
  changes: string[];
  errors?: string[];
};

export function StockImport() {
  const [kind, setKind] = useState<"part" | "supply">("part");
  const [csv, setCsv] = useState(SAMPLE_IMPORT_CSV);
  const [preview, setPreview] = useState<Diff[] | null>(null);
  const [valid, setValid] = useState(false);
  const [unknownHeaders, setUnknownHeaders] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function runPreview() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/stock/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv, kind, source: "csv" }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not preview. Check the header row and try again.");
        setPreview(null);
        setValid(false);
        return;
      }
      setPreview(body.preview ?? []);
      setValid(Boolean(body.valid));
      setUnknownHeaders(body.unknownHeaders ?? []);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview || !valid || busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/stock/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ csv, kind, confirm: true }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not import. Nothing was saved.");
        return;
      }
      setMessage(`Imported. Added ${body.added}, updated ${body.updated}, unchanged ${body.unchanged}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <StockShell title="Import">
      <p className="text-base text-[#24366e]">
        Preview first. Use SAMPLE rows on this preview. Do not paste the live year-end sheet until Ryan says to.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`h-12 rounded-md border-2 border-[#14245c] ${kind === "part" ? "bg-[#8cf675]" : "bg-white"}`} onClick={() => { setKind("part"); setCsv(SAMPLE_IMPORT_CSV); setPreview(null); setValid(false); }}>
          Parts
        </button>
        <button type="button" className={`h-12 rounded-md border-2 border-[#14245c] ${kind === "supply" ? "bg-[#8cf675]" : "bg-white"}`} onClick={() => { setKind("supply"); setCsv(SAMPLE_SUPPLY_CSV); setPreview(null); setValid(false); }}>
          Supplies
        </button>
      </div>
      <label htmlFor="import-csv" className="text-base font-semibold">
        Paste the list
      </label>
      <textarea
        id="import-csv"
        value={csv}
        onChange={(event) => {
          setCsv(event.target.value);
          setPreview(null);
          setValid(false);
        }}
        className="min-h-40 w-full rounded-md p-3 text-base"
      />
      {error ? <p className="stock-error rounded-md p-3 text-base">{error}</p> : null}
      {message ? <p className="stock-success rounded-md p-3 text-base">{message}</p> : null}
      <button type="button" disabled={busy} onClick={() => void runPreview()} className="h-12 w-full rounded-md border-2 border-[#14245c] bg-white">
        Preview changes
      </button>
      {unknownHeaders.length > 0 ? (
        <p className="stock-error rounded-md p-3 text-base">Unknown columns: {unknownHeaders.join(", ")}. Fix the header row before commit.</p>
      ) : null}
      {preview ? (
        <div className="grid gap-2">
          {preview.map((row, index) => (
            <div
              key={`${row.incoming.name}-${index}`}
              className={`rounded-md border-2 p-3 text-base ${row.action === "invalid" ? "stock-error" : "border-[#9aabc8] bg-white"}`}
            >
              <p className="font-semibold">
                {row.action}: {row.incoming.name}
              </p>
              <p>
                Qty {row.incoming.qtyOnHand} · {row.incoming.location || "No location"}
              </p>
              {row.errors?.length ? <p>{row.errors.join(". ")}</p> : null}
              {row.changes.length ? <p>{row.changes.join(", ")}</p> : null}
            </div>
          ))}
          <button
            type="button"
            disabled={busy || !valid}
            onClick={() => void commit()}
            className="h-14 rounded-md bg-[#8cf675] text-[#14245c] disabled:opacity-50"
          >
            {valid ? "Commit this preview" : "Fix the red rows before commit"}
          </button>
        </div>
      ) : null}
    </StockShell>
  );
}
