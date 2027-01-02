"use client";

import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { newIdempotencyKey } from "@/components/stock/stock-shell";
import { Code, ErrorNotice, Notice } from "@/components/stock/stock-ui";
import { lineLabel, lineName, UNKNOWN_VENDOR, type ShownRef } from "@/lib/stock/numbers";

const NOTES = ["OEM", "Aftermarket", "Superseded"];

type Draft = { refId: string | null; vendor: string; partNumber: string; note: string };

export function CrossRefList({
  refs,
  busy = false,
  confirming = null,
  onEdit,
  onAskRemove,
  onRemove,
  readOnly = false,
}: {
  readOnly?: boolean;
  refs: ShownRef[];
  busy?: boolean;
  confirming?: string | null;
  onEdit: (ref: ShownRef) => void;
  onAskRemove: (id: string | null) => void;
  onRemove: (ref: ShownRef) => void;
}) {
  if (refs.length === 0) return <p className="stock-muted">No vendor numbers yet.</p>;
  return (
    <ul className="stock-rows">
      {refs.map((ref) => {
        const heir = refs.find((other) => other.id !== ref.id);
        return (
          <li key={ref.id} className="stock-card stock-stack-tight">
            <div className="stock-line-head">
              <div className="stock-row-main">
                {ref.isDefault || !ref.partNumber ? (
                  <p className="stock-strong">{lineName(ref)}</p>
                ) : (
                  <>
                    <p className="stock-strong">
                      <Code>{ref.partNumber}</Code>
                    </p>
                    <p className="stock-text">{ref.vendor || UNKNOWN_VENDOR}</p>
                  </>
                )}
                {ref.note ? <p className="stock-muted">{ref.note}</p> : null}
              </div>
              {ref.qty != null ? (
                <div className="stock-row-qty">
                  <span className="stock-qty-figure">{ref.qty}</span>
                  <span className="stock-muted">on hand</span>
                </div>
              ) : null}
            </div>
            {ref.isDefault || readOnly ? null : confirming === ref.id ? (
              <>
                <p className="stock-text stock-text-warn">
                  Remove this vendor number? {ref.qty ? `Its ${ref.qty} on hand will move to ${heir ? lineLabel(heir) : "No vendor listed"}. ` : ""}History keeps a record.
                </p>
                <div className="stock-pair">
                  <button type="button" disabled={busy} className="stock-btn stock-btn-primary" onClick={() => onRemove(ref)}>
                    {busy ? "Removing…" : "Yes, remove"}
                  </button>
                  <button type="button" className="stock-btn stock-btn-secondary" onClick={() => onAskRemove(null)}>
                    Keep it
                  </button>
                </div>
              </>
            ) : (
              <div className="stock-pair">
                <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Edit ${ref.partNumber || ref.vendor}`} onClick={() => onEdit(ref)}>
                  Edit
                </button>
                <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Remove ${ref.partNumber || ref.vendor}`} onClick={() => onAskRemove(ref.id)}>
                  Remove
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function CrossRefs({ itemId, refs, perVendor = false, readOnly = false, onSaved }: { itemId: string; refs: ShownRef[]; perVendor?: boolean; readOnly?: boolean; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  function open(next: Draft | null) {
    setDraft(next);
    setConfirming(null);
    setError("");
    setSaved("");
  }

  async function send(body: Record<string, unknown>, done: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const response = await fetch(`/api/stock/items/${itemId}/cross-refs`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error || "Could not save that vendor number.");
        if (response.status === 404) await onSaved();
        return;
      }
      await onSaved();
      open(null);
      setSaved(done);
    } catch {
      setError("Could not save that vendor number. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  const numberOptional = Boolean(draft?.refId) && refs.some((ref) => ref.id === draft?.refId && !ref.partNumber);
  const set = (field: "vendor" | "partNumber" | "note", value: string) => setDraft((current) => (current ? { ...current, [field]: value } : current));

  return (
    <section className="stock-section" aria-labelledby="cross-refs-title">
      <h2 id="cross-refs-title" className="stock-h2 stock-h2-rule">
        {perVendor ? "Vendor lines" : "Vendor part numbers"}
      </h2>
      {saved ? (
        <Notice tone="ok">
          <p>{saved}</p>
        </Notice>
      ) : null}
      {draft ? (
        <form
          className="stock-card stock-card-focus stock-form stock-stack"
          onSubmit={(event) => {
            event.preventDefault();
            const { refId, ...fields } = draft;
            void send(refId ? { action: "edit", refId, ...fields } : { action: "add", ...fields }, refId ? "Vendor number updated." : "Vendor number added.");
          }}
        >
          <h3 className="stock-h3">{draft.refId ? "Edit vendor number" : "Add vendor number"}</h3>
          <label className="stock-field">
            <span className="stock-label">{numberOptional ? "Vendor part number (optional)" : "Vendor part number"}</span>
            <input
              value={draft.partNumber}
              onChange={(event) => set("partNumber", event.target.value)}
              className="stock-input stock-code-input"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={80}
              autoFocus
            />
          </label>
          <label className="stock-field">
            <span className="stock-label">Vendor</span>
            <input value={draft.vendor} onChange={(event) => set("vendor", event.target.value)} className="stock-input" placeholder={UNKNOWN_VENDOR} autoComplete="off" maxLength={80} />
          </label>
          <div className="stock-chips" role="group" aria-label="Quick notes">
            {NOTES.map((note) => (
              <button key={note} type="button" aria-pressed={draft.note === note} onClick={() => set("note", draft.note === note ? "" : note)}>
                {draft.note === note ? <Check size={18} strokeWidth={3} aria-hidden /> : null}
                {note}
              </button>
            ))}
          </div>
          <label className="stock-field">
            <span className="stock-label">Note (optional)</span>
            <input value={draft.note} onChange={(event) => set("note", event.target.value)} className="stock-input" placeholder="OEM, aftermarket, superseded" maxLength={120} />
          </label>
          {error ? <ErrorNotice>{error}</ErrorNotice> : null}
          <div className="stock-buttons">
            <button type="submit" disabled={busy || !(draft.partNumber.trim() || (numberOptional && draft.vendor.trim()))} className="stock-btn stock-btn-primary stock-btn-lg">
              {busy ? "Saving…" : "Save vendor number"}
            </button>
            <button type="button" className="stock-btn stock-btn-secondary" onClick={() => open(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          {error ? <ErrorNotice>{error}</ErrorNotice> : null}
          <CrossRefList
            refs={refs}
            readOnly={readOnly}
            busy={busy}
            confirming={confirming}
            onEdit={(ref) => open({ refId: ref.id, vendor: ref.vendor, partNumber: ref.partNumber, note: ref.note })}
            onAskRemove={(id) => {
              setConfirming(id);
              setError("");
              setSaved("");
            }}
            onRemove={(ref) => void send({ action: "remove", refId: ref.id }, "Vendor number removed.")}
          />
          {readOnly ? null : (
            <button type="button" className="stock-btn stock-btn-secondary stock-btn-add" onClick={() => open({ refId: null, vendor: "", partNumber: "", note: "" })}>
              <Plus size={20} aria-hidden />
              Add vendor number
            </button>
          )}
        </>
      )}
    </section>
  );
}
