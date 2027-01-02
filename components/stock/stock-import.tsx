"use client";

import { Chip, Code, Empty, ErrorNotice, Figures, Loading, NgcNumber, Notice } from "@/components/stock/stock-ui";
import { importStatus } from "@/lib/stock/display";
import { UNKNOWN_VENDOR } from "@/lib/stock/numbers";
import { formatCents } from "@/lib/stock/money";
import { useState } from "react";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { SAMPLE_IMPORT_CSV, SAMPLE_SUPPLY_CSV } from "@/lib/stock/sample";

export type Diff = {
  ngcNumber?: string;
  crossRef?: { vendor: string; partNumber: string; isNew: boolean } | null;
  action: string;
  reason: string;
  incoming: { name: string; qtyOnHand: number; location: string; partNumber?: string; unitCostCents?: number | null };
  changes: string[];
  errors?: string[];
};

export function ImportPreviewRows({ rows }: { rows: Diff[] }) {
  return (
    <>
      <p className="stock-text">Each new item gets the next NGC number. The Part Number column is saved as a vendor number.</p>
      <div className="stock-rows">
        {rows.map((row, index) => {
          const status = importStatus(row.action);
          const changes = row.changes.filter((change) => change !== "create");
          return (
            <div key={`${row.incoming.name}-${index}`} className={`stock-card stock-entry${row.action === "invalid" ? " stock-card-err" : ""}`}>
              <div className="stock-entry-head">
                <p className="stock-strong">{row.incoming.name || `Row ${index + 1}`}</p>
                <Chip tone={status.tone}>{status.label}</Chip>
              </div>
              {row.ngcNumber ? (
                <p className="stock-numbers">
                  <NgcNumber value={row.ngcNumber} />
                  {row.action === "add" ? <span className="stock-muted">New NGC number</span> : null}
                </p>
              ) : null}
              <p className="stock-muted">
                {row.crossRef ? (
                  <>
                    {row.crossRef.isNew ? "Adds vendor number " : "Vendor number "}
                    <Code>{row.crossRef.partNumber}</Code>
                    {row.crossRef.isNew ? ` · ${row.crossRef.vendor || UNKNOWN_VENDOR}` : ""}
                  </>
                ) : row.incoming.partNumber ? (
                  <Code>{row.incoming.partNumber}</Code>
                ) : (
                  "No vendor number"
                )}
              </p>
              <p className="stock-muted">{row.incoming.location || "No location"}</p>
              <Figures
                across
                rows={[
                  { label: "Quantity", value: row.incoming.qtyOnHand },
                  ...(row.incoming.unitCostCents != null ? [{ label: "Unit cost", value: formatCents(row.incoming.unitCostCents) }] : []),
                ]}
              />
              {row.errors?.length ? <p className="stock-text stock-text-err">{row.errors.join(". ")}</p> : null}
              {changes.length ? <p className="stock-text">Changes: {changes.join(", ")}</p> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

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
    } catch {
      setError("Could not preview. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview || !valid || busy) return;
    setBusy(true);
    setError("");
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
    } catch {
      setError("Could not confirm the import. Check your signal, then preview again.");
    } finally {
      setBusy(false);
    }
  }

  function choose(next: "part" | "supply") {
    if (next === kind) return;
    setKind(next);
    setCsv(next === "supply" ? SAMPLE_SUPPLY_CSV : SAMPLE_IMPORT_CSV);
    setPreview(null);
    setValid(false);
    setUnknownHeaders([]);
    setError("");
    setMessage("");
  }

  return (
    <StockShell title="Import">
      <div className="stock-form stock-stack">
        <p className="stock-intro">Preview first. Use SAMPLE rows on this preview. Do not paste the live year-end sheet until management says to.</p>
        <div className="stock-segment" role="group" aria-label="Kind of list">
          <button type="button" aria-pressed={kind === "part"} className="stock-nav-link" onClick={() => choose("part")}>
            Parts
          </button>
          <button type="button" aria-pressed={kind === "supply"} className="stock-nav-link" onClick={() => choose("supply")}>
            Supplies
          </button>
        </div>
        <div className="stock-field">
          <label htmlFor="import-csv" className="stock-label">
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
            className="stock-input stock-textarea"
            spellCheck={false}
          />
        </div>
        <button type="button" disabled={busy} onClick={() => void runPreview()} className="stock-btn stock-btn-secondary">
          Preview changes
        </button>
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        {message ? (
          <Notice tone="ok">
            <p>{message}</p>
          </Notice>
        ) : null}
        {unknownHeaders.length > 0 ? <ErrorNotice>Unknown columns: {unknownHeaders.join(", ")}. Fix the header row before commit.</ErrorNotice> : null}
        {busy && !preview ? <Loading label="Checking the list…" rows={2} /> : null}
        {!busy && !preview && !error && !message ? <Empty title="Nothing to review yet.">Tap Preview changes to see what this list will add or update.</Empty> : null}
        {preview && preview.length === 0 ? <Empty title="No rows in that list.">Add at least one row under the header row.</Empty> : null}
        {preview && preview.length > 0 ? (
          <section className="stock-stack">
            <h2 className="stock-h2">Preview</h2>
            <ImportPreviewRows rows={preview} />
            <button type="button" disabled={busy || !valid} onClick={() => void commit()} className="stock-btn stock-btn-apply stock-btn-lg">
              {busy ? "Saving…" : valid ? "Commit this preview" : "Fix the red rows before commit"}
            </button>
          </section>
        ) : null}
      </div>
    </StockShell>
  );
}
