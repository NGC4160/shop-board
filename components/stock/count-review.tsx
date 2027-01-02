import { CheckCircle2 } from "lucide-react";
import { lineKey } from "@/lib/stock/count-flow";
import { Difference, Empty, Figures, ItemNumbers, Notice } from "@/components/stock/stock-ui";

export type ReviewLine = {
  itemId: string;
  lineId?: string;
  lineLabel?: string;
  name: string;
  countedQty: number;
  currentQty: number;
  adjustedQty: number;
  difference: number;
  stockChanged: boolean;
  changeNote: string | null;
};

export function CountReview({
  differences,
  partNumbers,
  busy,
  onRecount,
  onApply,
  onBack,
}: {
  differences: ReviewLine[];
  partNumbers: Record<string, { ngcNumber?: string; partNumber: string }>;
  busy: boolean;
  onRecount: (itemId: string, lineId?: string) => void;
  onApply: () => void;
  onBack: () => void;
}) {
  return (
    <section className="stock-card stock-card-focus stock-form stock-stack">
      <div className="stock-stack-tight">
        <h2 className="stock-h2">Review differences</h2>
        <p className="stock-text">Check these against current stock before the shelf numbers change.</p>
      </div>
      {differences.length === 0 ? (
        <Empty title="No differences." icon={CheckCircle2}>
          Counted numbers match current stock.
        </Empty>
      ) : (
        <ul className="stock-rows">
          {differences.map((line) => (
            <li key={lineKey(line)} className="stock-subcard stock-stack-tight">
              <div className="stock-entry-head">
                <div className="stock-row-main">
                  <p className="stock-strong">{line.name}</p>
                  {partNumbers[lineKey(line)] ? <ItemNumbers item={partNumbers[lineKey(line)]!} /> : null}
                  {line.lineLabel ? <p className="stock-vendor-tag">{line.lineLabel}</p> : null}
                </div>
                {line.difference !== 0 ? <Difference value={line.difference} /> : null}
              </div>
              <Figures
                across
                rows={[
                  { label: "Current stock", value: line.currentQty },
                  { label: "Counted", value: line.countedQty },
                  ...(line.adjustedQty !== line.countedQty ? [{ label: "On hand after finish", value: line.adjustedQty, strong: true }] : []),
                ]}
              />
              {line.changeNote ? (
                <Notice tone="warn" role="note" className="stock-notice-quiet">
                  <p>{line.changeNote}</p>
                </Notice>
              ) : null}
              <button type="button" className="stock-btn stock-btn-secondary" onClick={() => onRecount(line.itemId, line.lineId)}>
                Recount
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="stock-buttons">
        <button type="button" disabled={busy} onClick={onApply} className="stock-btn stock-btn-apply stock-btn-lg">
          {busy ? "Saving…" : "Confirm and apply"}
        </button>
        <button type="button" onClick={onBack} className="stock-btn stock-btn-secondary">
          Go back
        </button>
      </div>
    </section>
  );
}
