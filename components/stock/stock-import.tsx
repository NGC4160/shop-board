"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImportPreview, noCostNote, ValueRows } from "@/components/stock/import-preview";
import { StockShell, newIdempotencyKey } from "@/components/stock/stock-shell";
import { Empty, ErrorNotice, Figures, Loading, Notice } from "@/components/stock/stock-ui";
import {
  checkDraft,
  clearDraft,
  draftHasEdits,
  loadDraft,
  newCategories,
  withoutCategory,
  rowsToSend,
  saveDraft,
  shortHash,
  type DraftFields,
  type EditRow,
  type ImportDraft,
  type ImportSummary,
  type KnownCatalog,
} from "@/lib/stock/import-draft";
import { SAMPLE_IMPORT_CSV, SAMPLE_SUPPLY_CSV } from "@/lib/stock/sample";
import type { StockKind } from "@/lib/stock/schema";
import { formatChicago } from "@/lib/stock/time";

export function ImportDone({ summary, onAgain }: { summary: ImportSummary; onAgain: () => void }) {
  return (
    <div className="stock-form stock-stack">
      <Notice tone="ok">
        <p className="stock-strong">Import finished.</p>
      </Notice>
      <div className="stock-card stock-kpi stock-kpi-green">
        <h2 className="stock-h2">Import summary</h2>
        <Figures
          rows={[
            { label: "Added", value: summary.added },
            { label: "Updated", value: summary.updated },
            { label: "Skipped", value: summary.skipped },
            ...(summary.unchanged ? [{ label: "No change", value: summary.unchanged }] : []),
          ]}
        />
        <ValueRows {...summary} />
        <p className="stock-muted">{`Total value covers every row that was not skipped. ${noCostNote(summary.noCost)}`.trim()}</p>
      </div>
      <div className="stock-pair">
        <Link href="/stock/parts" className="stock-btn stock-btn-primary">
          See parts
        </Link>
        <Link href="/stock/supplies" className="stock-btn stock-btn-secondary">
          See supplies
        </Link>
      </div>
      <button type="button" className="stock-btn stock-btn-secondary" onClick={onAgain}>
        Import another list
      </button>
    </div>
  );
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const post = (path: string, body: string, key?: string) =>
  fetch(`/api/stock/import/${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, body });

export function StockImport() {
  const [kind, setKind] = useState<StockKind>("part");
  const [csv, setCsv] = useState(SAMPLE_IMPORT_CSV);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [round, setRound] = useState(0);
  const [owner, setOwner] = useState("");
  const [restored, setRestored] = useState<number | null>(null);
  const [sourceOpen, setSourceOpen] = useState(true);
  const [asking, setAsking] = useState<"replace" | "discard" | null>(null);
  const [removed, setRemoved] = useState<{ row: EditRow; at: number } | null>(null);
  const [unsaved, setUnsaved] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState("");
  const [importError, setImportError] = useState("");
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const sending = useRef(false);
  const started = useRef(false);

  const update = useCallback((change: (current: ImportDraft) => ImportDraft) => {
    setDraft((current) => (current ? { ...change(current), savedAt: Date.now() } : current));
  }, []);

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const me = await (await fetch("/api/tech/session", { cache: "no-store" })).json();
        const who = me.person?.permissions?.importStock ? String(me.person.id) : "";
        if (stale || !who) return;
        setOwner(who);
        const store = storage();
        const saved = store ? loadDraft(store, who) : null;
        if (!saved || started.current) return;
        setDraft(saved);
        setKind(saved.kind);
        setCsv(saved.csv);
        setRestored(saved.savedAt);
        setSourceOpen(false);
        // Inventory may have moved on since the draft was saved.
        const response = await post("preview", JSON.stringify({ catalogOnly: true, attempt: saved.attempt?.key }));
        const body = response.ok ? await response.json() : null;
        if (stale) return;
        if (body?.summary) {
          // The import went through before the page lost touch.
          if (store) clearDraft(store);
          setDraft(null);
          setRestored(null);
          setSourceOpen(true);
          setSummary(body.summary);
          return;
        }
        if (body?.catalog) setDraft((current) => (current ? { ...current, catalog: body.catalog } : current));
      } catch {
        // The draft still works from what it has.
      }
    })();
    return () => {
      stale = true;
    };
  }, []);

  useEffect(() => {
    if (!draft) return;
    const store = storage();
    const kept = store ? saveDraft(store, { ...draft, kind, csv }) : false;
    const timer = window.setTimeout(() => setUnsaved(!kept), 0);
    return () => window.clearTimeout(timer);
  }, [draft, kind, csv]);

  const rows = draft?.rows;
  const catalog = draft?.catalog;
  const result = useMemo(() => {
    if (!rows || !catalog) return null;
    const next = checkDraft(rows, catalog);
    return { ...next, found: newCategories(next.rows, catalog) };
  }, [rows, catalog]);
  const rowsNow = useRef<EditRow[]>([]);
  useEffect(() => {
    rowsNow.current = rows ?? [];
  }, [rows]);

  const onChange = useCallback(
    (id: string, patch: Partial<DraftFields>) => {
      setImportError("");
      setRemoved(null);
      update((current) => ({ ...current, rows: current.rows.map((row) => (row.id === id ? { ...row, fields: { ...row.fields, ...patch } } : row)) }));
    },
    [update],
  );
  const onSkip = useCallback(
    (id: string, skip: boolean) => {
      setImportError("");
      setRemoved(null);
      update((current) => ({ ...current, rows: current.rows.map((row) => (row.id === id ? { ...row, skip } : row)) }));
    },
    [update],
  );
  const onRemove = useCallback(
    (id: string) => {
      setImportError("");
      const at = rowsNow.current.findIndex((row) => row.id === id);
      if (at < 0) return;
      setRemoved({ row: rowsNow.current[at]!, at });
      update((current) => ({ ...current, removed: current.removed + 1, rows: current.rows.filter((row) => row.id !== id) }));
    },
    [update],
  );

  function undoRemove() {
    if (!removed) return;
    update((current) => {
      const next = [...current.rows];
      next.splice(removed.at, 0, removed.row);
      return { ...current, rows: next, removed: Math.max(0, current.removed - 1) };
    });
    setRemoved(null);
  }

  function forget() {
    const store = storage();
    if (store) clearDraft(store);
    setDraft(null);
    setRemoved(null);
    setRestored(null);
    setAsking(null);
    setImportError("");
    setError("");
    setSourceOpen(true);
    setUnsaved(false);
  }

  async function runPreview() {
    if (busy) return;
    started.current = true;
    setAsking(null);
    setBusy("preview");
    setError("");
    try {
      const response = await post("preview", JSON.stringify({ csv, kind, source: "csv", editable: true }));
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not preview. Check the header row and try again.");
        return;
      }
      if (body.rows.length === 0) {
        setError("No rows in that list. Add at least one row under the header row.");
        return;
      }
      setDraft({
        version: 1,
        owner: body.owner ?? owner,
        savedAt: Date.now(),
        kind,
        csv,
        source: { kind, csv },
        rows: body.rows,
        removed: 0,
        catalog: body.catalog as KnownCatalog,
        unknownHeaders: body.unknownHeaders ?? [],
        ignoreUnknown: false,
        attempt: null,
      });
      setRound((n) => n + 1);
      setRemoved(null);
      setRestored(null);
      setImportError("");
      setSourceOpen(false);
    } catch {
      setError("Could not preview. Check your signal and try again.");
    } finally {
      setBusy(null);
    }
  }

  async function runImport() {
    if (!draft || !result || sending.current) return;
    sending.current = true;
    setBusy("import");
    setImportError("");
    const payload = JSON.stringify({ confirm: true, rows: rowsToSend(draft.rows, result.rows) });
    const hash = shortHash(JSON.stringify(draft.rows.map((row) => [row.id, row.skip, row.fields])));
    const attempt = draft.attempt?.hash === hash ? draft.attempt : { key: newIdempotencyKey(), hash };
    const trying = { ...draft, kind, csv, attempt };
    setDraft(trying);
    const store = storage();
    if (store) saveDraft(store, trying);
    try {
      const response = await post("commit", payload, attempt.key);
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.summary) {
        if (body?.catalog) update((current) => ({ ...current, catalog: body.catalog }));
        setImportError(body?.error || "Could not confirm the import. Your edits are still here. Try again.");
        return;
      }
      forget();
      setSummary(body.summary);
      window.scrollTo(0, 0);
    } catch {
      setImportError("No signal. Your edits are saved on this device. Tap Import again when the signal returns.");
    } finally {
      sending.current = false;
      setBusy(null);
    }
  }

  function choose(next: StockKind) {
    if (next === kind) return;
    setKind(next);
    // Only swap the sample text. A pasted list stays.
    if (!csv.trim() || csv === SAMPLE_IMPORT_CSV || csv === SAMPLE_SUPPLY_CSV) setCsv(next === "supply" ? SAMPLE_SUPPLY_CSV : SAMPLE_IMPORT_CSV);
    setError("");
  }

  if (summary) {
    return (
      <StockShell title="Import">
        <ImportDone
          summary={summary}
          onAgain={() => {
            setSummary(null);
            setCsv("");
          }}
        />
      </StockShell>
    );
  }

  const edited = draft ? draftHasEdits(draft) : false;
  const stale = draft ? draft.source.csv !== csv || draft.source.kind !== kind : false;
  const unknown = draft?.unknownHeaders ?? [];

  return (
    <StockShell title="Import">
      {restored ? (
        <Notice tone="info">
          <p>Your unfinished import from {formatChicago(restored)} is back, with your edits.</p>
        </Notice>
      ) : null}
      {unsaved ? (
        <Notice tone="warn">
          <p>This device could not keep a copy of your edits. Finish the import before leaving this page.</p>
        </Notice>
      ) : null}
      <div className="stock-form stock-stack">
        {draft && !sourceOpen ? (
          <div className="stock-pair">
            <button type="button" className="stock-btn stock-btn-secondary" onClick={() => setSourceOpen(true)}>
              Change pasted list
            </button>
            <button type="button" className="stock-btn stock-btn-secondary" onClick={() => (edited ? setAsking("discard") : forget())}>
              Discard preview
            </button>
          </div>
        ) : (
          <>
            <p className="stock-intro">Paste rows copied from a spreadsheet, or a CSV. The sample rows below are only an example. Do not paste the real year-end sheet until management says to.</p>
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
              <textarea id="import-csv" value={csv} onChange={(event) => setCsv(event.target.value)} className="stock-input stock-textarea" spellCheck={false} />
              {stale ? <p className="stock-muted stock-text-warn">The preview below still shows the earlier list. Tap Preview changes to use this one.</p> : null}
            </div>
            <button type="button" disabled={Boolean(busy)} onClick={() => (edited ? setAsking("replace") : void runPreview())} className="stock-btn stock-btn-secondary">
              Preview changes
            </button>
            {draft ? (
              <button type="button" className="stock-link" onClick={() => setSourceOpen(false)}>
                Hide pasted list
              </button>
            ) : null}
          </>
        )}
        {asking ? (
          <Notice
            tone="warn"
            role="alert"
            action={
              <div className="stock-pair">
                <button type="button" className="stock-btn stock-btn-primary" onClick={() => (asking === "replace" ? void runPreview() : forget())}>
                  Discard edits
                </button>
                <button type="button" className="stock-btn stock-btn-secondary" onClick={() => setAsking(null)}>
                  Keep my edits
                </button>
              </div>
            }
          >
            <p className="stock-strong">Discard your edits?</p>
            <p>{asking === "replace" ? "A new preview replaces every change you made to these rows." : "Every change you made to these rows will be lost."}</p>
          </Notice>
        ) : null}
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        {unknown.length > 0 && draft ? (
          <Notice tone={draft.ignoreUnknown ? "info" : "err"} role="status">
            <p>
              {unknown.length === 1 ? "This column is" : "These columns are"} not recognized: {unknown.join(", ")}. Fix the header row, or leave {unknown.length === 1 ? "it" : "them"} out.
            </p>
            <label className="stock-check">
              <input type="checkbox" checked={draft.ignoreUnknown} onChange={(event) => update((current) => ({ ...current, ignoreUnknown: event.target.checked }))} />
              Import without {unknown.length === 1 ? "this column" : "these columns"}
            </label>
          </Notice>
        ) : null}
        {busy === "preview" ? <Loading label="Checking the list…" rows={2} /> : null}
        {!busy && !draft && !error ? <Empty title="Nothing to review yet.">Tap Preview changes to see what this list will add or update.</Empty> : null}
      </div>
      {draft && result && busy !== "preview" ? (
        <ImportPreview
          key={round}
          rows={draft.rows}
          checked={result.rows}
          totals={result.totals}
          busy={busy === "import"}
          blocked={unknown.length > 0 && !draft.ignoreUnknown}
          error={importError}
          removed={removed ? removed.row.fields.name.trim() || `row ${removed.row.row}` : ""}
          onUndoRemove={undoRemove}
          onImport={() => void runImport()}
          onChange={onChange}
          onSkip={onSkip}
          onRemove={onRemove}
          categories={draft.catalog.categories}
          found={result.found}
          onDropCategory={(entry) => update((current) => ({ ...current, rows: withoutCategory(current.rows, entry.kind, entry.name) }))}
        />
      ) : null}
    </StockShell>
  );
}
