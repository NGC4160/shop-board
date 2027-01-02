import { Check } from "lucide-react";
import { Code } from "@/components/stock/stock-ui";
import { lineName, type ShownRef } from "@/lib/stock/numbers";
import type { LineChange } from "@/lib/stock/schema";

/** Big tappable choice of vendor line. One line needs no choice. */
export function VendorPicker({ lines, value, onPick }: { lines: ShownRef[]; value: string | null; onPick: (id: string) => void }) {
  if (lines.length === 0) return null;
  if (lines.length === 1) {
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
              {line.note ? ` · ${line.note}` : ""}
            </span>
          </span>
          <span className="stock-row-qty">
            <span className="stock-strong stock-num">{line.qty ?? 0}</span>
            <span className="stock-muted">on hand</span>
          </span>
        </button>
      ))}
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
