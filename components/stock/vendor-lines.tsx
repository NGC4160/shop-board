import { Check, Plus } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Code, Notice } from "@/components/stock/stock-ui";
import { NEW_VENDOR_NOTES, type NewVendorDraft } from "@/lib/stock/new-vendor";
import { findSameLine, lineLabel, lineName, suggestVendors, type ShownRef } from "@/lib/stock/numbers";
import type { LineChange } from "@/lib/stock/schema";

/** Enter moves on to the next field, so a half-filled form is never saved. */
function nextOnEnter(nextId: string) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    document.getElementById(nextId)?.focus();
  };
}

export function NewVendorFields({
  draft,
  known,
  lines,
  nextId,
  onChange,
  onUseExisting,
}: {
  draft: NewVendorDraft;
  known: string[];
  lines: ShownRef[];
  nextId: string;
  onChange: (next: NewVendorDraft) => void;
  onUseExisting: (line: ShownRef) => void;
}) {
  const suggestions = suggestVendors(known, draft.vendor);
  const same = findSameLine(lines, draft.vendor, draft.partNumber);
  const set = (field: "vendor" | "partNumber" | "note", value: string) => onChange({ ...draft, [field]: value });
  const chip = (label: string, on: boolean, pick: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={pick}>
      {on ? <Check size={18} strokeWidth={3} aria-hidden /> : null}
      {label}
    </button>
  );
  return (
    <div id="new-vendor-fields" className="stock-new-vendor stock-stack" role="group" aria-label="New vendor details">
      <div className="stock-field">
        <label className="stock-label" htmlFor="new-vendor-name">
          Vendor name
        </label>
        <input
          id="new-vendor-name"
          value={draft.vendor}
          onChange={(event) => set("vendor", event.target.value)}
          onKeyDown={nextOnEnter("new-vendor-number")}
          className="stock-input"
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="next"
          maxLength={80}
          autoFocus
        />
        {suggestions.length > 0 ? (
          <div className="stock-chips stock-suggest" role="group" aria-label="Vendors you already use">
            {suggestions.map((name) => (
              <button key={name} type="button" onClick={() => set("vendor", name)}>
                {name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="stock-field">
        <label className="stock-label" htmlFor="new-vendor-number">
          Vendor part number (optional)
        </label>
        <input
          id="new-vendor-number"
          value={draft.partNumber}
          onChange={(event) => set("partNumber", event.target.value)}
          onKeyDown={nextOnEnter(nextId)}
          className="stock-input stock-code-input"
          autoComplete="off"
          autoCapitalize="characters"
          enterKeyHint="next"
          maxLength={80}
        />
      </div>
      {same ? (
        <Notice
          tone="info"
          action={
            <button type="button" className="stock-btn stock-btn-secondary stock-btn-fit" onClick={() => onUseExisting(same)}>
              Use that line
            </button>
          }
        >
          <p>{lineLabel(same)} is already on this item.</p>
        </Notice>
      ) : null}
      <div className="stock-field">
        <p id="new-vendor-note-label" className="stock-label">
          Vendor note (optional)
        </p>
        <div className="stock-chips" role="group" aria-labelledby="new-vendor-note-label">
          {NEW_VENDOR_NOTES.map((note) => {
            const on = !draft.otherNote && draft.note === note;
            return chip(note, on, () => onChange({ ...draft, otherNote: false, note: on ? "" : note }));
          })}
          {chip("Other", draft.otherNote, () => onChange({ ...draft, otherNote: !draft.otherNote, note: "" }))}
        </div>
        {draft.otherNote ? (
          <input
            aria-label="Other note"
            value={draft.note}
            onChange={(event) => set("note", event.target.value)}
            onKeyDown={nextOnEnter(nextId)}
            className="stock-input"
            placeholder="For example, refurbished"
            autoComplete="off"
            enterKeyHint="next"
            maxLength={120}
            autoFocus
          />
        ) : null}
      </div>
    </div>
  );
}

/** Big tappable choice of vendor line. Without `addNew`, one line needs no choice. */
export function VendorPicker({
  lines,
  value,
  onPick,
  addNew,
}: {
  lines: ShownRef[];
  value: string | null;
  onPick: (id: string) => void;
  addNew?: { open: boolean; draft: NewVendorDraft; known: string[]; nextId: string; onOpen: () => void; onChange: (next: NewVendorDraft) => void; onUseExisting: (line: ShownRef) => void };
}) {
  if (lines.length === 0) return null;
  if (lines.length === 1 && !addNew) {
    const only = lines[0]!;
    return (
      <p className="stock-vendor-tag">
        {lineName(only)}
        {only.partNumber ? (
          <>
            {" · "}
            <Code>{only.partNumber}</Code>
          </>
        ) : null}
      </p>
    );
  }
  return (
    <div className="stock-field" role="group" aria-labelledby="vendor-picker-label">
      <p id="vendor-picker-label" className="stock-label">
        Which vendor?
      </p>
      {lines.map((line) => (
        <button key={line.id} type="button" className="stock-pick" aria-pressed={value === line.id} onClick={() => onPick(line.id)}>
          <span className="stock-pick-mark">{value === line.id ? <Check size={18} strokeWidth={3} aria-hidden /> : null}</span>
          <span className="stock-row-main">
            <span className="stock-strong">{lineName(line)}</span>
            <span className="stock-muted">
              {line.partNumber ? <Code>{line.partNumber}</Code> : null}
              {line.note ? `${line.partNumber ? " · " : ""}${line.note}` : ""}
            </span>
          </span>
          <span className="stock-row-qty">
            <span className="stock-strong stock-num">{line.qty ?? 0}</span>
            <span className="stock-muted">on hand</span>
          </span>
        </button>
      ))}
      {addNew ? (
        <>
          <button
            type="button"
            className="stock-pick stock-pick-new"
            aria-expanded={addNew.open}
            aria-controls={addNew.open ? "new-vendor-fields" : undefined}
            onClick={addNew.onOpen}
          >
            <span className="stock-pick-mark">{addNew.open ? <Check size={18} strokeWidth={3} aria-hidden /> : <Plus size={18} strokeWidth={3} aria-hidden />}</span>
            <span className="stock-row-main">
              <span className="stock-strong">New vendor</span>
            </span>
          </button>
          {addNew.open ? <NewVendorFields draft={addNew.draft} known={addNew.known} lines={lines} nextId={addNew.nextId} onChange={addNew.onChange} onUseExisting={addNew.onUseExisting} /> : null}
        </>
      ) : null}
    </div>
  );
}

export function VendorBreakdown({ lines }: { lines?: ShownRef[] }) {
  if (!lines || lines.length < 2) return null;
  return (
    <span className="stock-breakdown">
      {lines.map((line) => (
        <span key={line.id}>
          <span>{line.vendor && line.partNumber && lines.some((other) => other !== line && other.vendor === line.vendor) ? `${line.vendor} · ${line.partNumber}` : line.vendor || line.partNumber || lineName(line)}</span>
          <span className="stock-num">{line.qty ?? 0}</span>
        </span>
      ))}
    </span>
  );
}

/** Which vendor line a history entry touched. */
export function MovementLines({ changes, type }: { changes?: LineChange[]; type: string }) {
  if (!changes?.length || type === "crossref") return null;
  const moved = changes.length > 1 ? changes.filter((change) => change.before !== change.after) : changes;
  if (moved.length === 0) return null;
  return (
    <span className="stock-muted stock-num">
      {moved.map((change) => `${change.label}: ${change.before} → ${change.after}`).join(" · ")}
    </span>
  );
}
