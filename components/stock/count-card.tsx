"use client";

import { AlertTriangle, CheckCircle2, CircleAlert, Info, MapPin } from "lucide-react";
import type { Ref } from "react";
import { keepFocus, QtyPad } from "@/components/stock/qty-pad";
import { Chip, Code, ItemNumbers, NgcNumber, Progress } from "@/components/stock/stock-ui";
import { countOrder, itemTotal, lineKey } from "@/lib/stock/count-flow";
import type { Tone } from "@/lib/stock/display";

export type CountRow = {
  itemId: string;
  kind: "part" | "supply";
  name: string;
  location: string;
  ngcNumber?: string;
  partNumber: string;
  barcode: string;
  expectedQty: number | null;
  countedQty: number | null;
  countedById: string | null;
  countedByName: string | null;
  recountNeeded: boolean;
  skipped: boolean;
  lineId?: string;
  lineLabel?: string;
  lineOrder?: number;
};

export type CountStatus = { tone: Tone; text: string };
export type CountConflict = { key: string; name: string; qty: number; mine: string };

const ICONS = { ok: CheckCircle2, warn: AlertTriangle, err: CircleAlert, info: Info };

export function CountProgress({ progress, blind }: { progress: { total: number; counted: number; remaining: number; recounts: number }; blind: boolean }) {
  return (
    <div className="stock-stack-tight">
      <p className="stock-strong stock-num">
        {progress.counted} of {progress.total} counted
      </p>
      <Progress counted={progress.counted} total={progress.total} />
      <p className="stock-muted stock-num">
        {progress.remaining} left · {progress.recounts} to recount · {blind ? "Expected hidden" : "Expected filled in"}
      </p>
    </div>
  );
}

/** What the fixed status line says. One message at a time, so the card keeps its height. */
export function countStatus(line: CountRow, error: string, message: string): CountStatus {
  if (error) return { tone: "err", text: error };
  if (line.recountNeeded) return { tone: "warn", text: message || "Please recount this one. The first number was far from the books." };
  if (message) return { tone: "ok", text: message };
  if (line.countedQty != null) return { tone: "info", text: `Counted ${line.countedQty} by ${line.countedByName ?? "someone"}. Save to change it.` };
  return { tone: "info", text: "Enter what is on the shelf." };
}

function CountHead({ line, ghost = false }: { line: CountRow; ghost?: boolean }) {
  const Title = ghost ? "p" : "h2";
  return (
    <div className={ghost ? "stock-count-head stock-count-ghost" : "stock-count-head"} aria-hidden={ghost || undefined}>
      <p className="stock-shelf">
        <MapPin size={18} aria-hidden />
        <span>
          {line.kind === "supply" ? "Shop supplies" : "Parts"} · {line.location}
        </span>
      </p>
      <Title className="stock-h2">{line.name}</Title>
      {line.lineId ? (
        <>
          <span className="stock-numbers">
            <NgcNumber value={line.ngcNumber} />
          </span>
          <p className="stock-vendor-tag">{line.lineLabel}</p>
        </>
      ) : (
        <ItemNumbers item={line} />
      )}
      {line.expectedQty != null ? <p className="stock-text stock-num">Expected {line.expectedQty}</p> : null}
    </div>
  );
}

export function CountCard({
  line,
  sizers = [],
  group,
  qty,
  busy,
  status,
  conflict,
  focusKey,
  anchorRef,
  onChange,
  onSave,
  onUseTheirs,
}: {
  line: CountRow;
  sizers?: CountRow[];
  group?: { count: number; index: number };
  qty: string;
  busy: boolean;
  status: CountStatus;
  conflict: CountConflict | null;
  focusKey: string;
  anchorRef?: Ref<HTMLDivElement>;
  onChange: (next: string) => void;
  onSave: () => void;
  onUseTheirs: () => void;
}) {
  const shown: CountStatus =
    conflict && status.tone !== "err" ? { tone: "warn", text: `Already counted by ${conflict.name}: ${conflict.qty}. Your number ${conflict.mine} is still here.` } : status;
  const Icon = ICONS[shown.tone];
  return (
    <form
      className="stock-card stock-card-focus stock-stack stock-count-card"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="stock-count-heads">
        <CountHead line={line} />
        {sizers.map((row) => (
          <CountHead key={row.itemId} line={row} ghost />
        ))}
      </div>
      <div ref={anchorRef} className="stock-stack">
        <QtyPad steady inputId="monthly-qty" focusKey={focusKey} value={qty} onChange={onChange} onEnter={onSave} label={group && group.count > 1 ? `Number for vendor ${group.index + 1} of ${group.count}` : "Number on the shelf"} />
        <div className="stock-count-actions">
          {conflict ? (
            <div className="stock-pair">
              <button type="button" className="stock-btn stock-btn-apply stock-btn-lg" onMouseDown={keepFocus} onClick={onSave}>
                Keep mine
              </button>
              <button type="button" className="stock-btn stock-btn-secondary stock-btn-lg" onMouseDown={keepFocus} onClick={onUseTheirs}>
                Use theirs
              </button>
            </div>
          ) : (
            <button type="submit" disabled={busy || qty === ""} className="stock-btn stock-btn-primary stock-btn-lg" onMouseDown={keepFocus}>
              {busy ? "Saving…" : "Save and next"}
            </button>
          )}
        </div>
        <p className={`stock-count-status stock-chip-${shown.tone}`} role={shown.tone === "err" ? "alert" : "status"}>
          <Icon size={18} aria-hidden />
          <span>{shown.text}</span>
        </p>
      </div>
    </form>
  );
}

function rowState(line: CountRow) {
  if (line.recountNeeded) return <Chip tone="warn">Recount</Chip>;
  if (line.countedQty != null) return <Chip tone="ok">{`Counted ${line.countedQty}`}</Chip>;
  return <Chip tone="info">To count</Chip>;
}

function groupByItem(rows: CountRow[]): CountRow[][] {
  const groups: CountRow[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last[0]!.itemId === row.itemId) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

function GroupHead({ lines }: { lines: CountRow[] }) {
  const first = lines[0]!;
  const { total, count, done } = itemTotal(lines, first.itemId);
  return (
    <div className="stock-count-group-head">
      <span className="stock-count-row-top">
        <NgcNumber value={first.ngcNumber} />
        {total == null ? <span className="stock-muted stock-num">{`${done} of ${count} vendors`}</span> : <span className="stock-strong stock-num">{`Total ${total}`}</span>}
      </span>
      <span className="stock-strong">{first.name}</span>
      <span className="stock-muted">{first.location}</span>
    </div>
  );
}

/** Every item, always in the same place. Counted items are marked where they are. */
export function CountList({ lines, activeId, onPick }: { lines: CountRow[]; activeId: string | null; onPick?: (itemId: string) => void }) {
  const ordered = countOrder(lines);
  if (ordered.length === 0) return null;
  return (
    <section className="stock-section">
      <h2 className="stock-h2 stock-h2-rule">All items</h2>
      {(["part", "supply"] as const).map((kind) => {
        const rows = ordered.filter((line) => line.kind === kind);
        if (rows.length === 0) return null;
        return (
          <div key={kind} className="stock-stack-tight">
            <h3 className="stock-h3">{kind === "supply" ? "Shop supplies" : "Parts"}</h3>
            <ul className="stock-count-list">
              {groupByItem(rows).map((group) =>
                group.length > 1 ? (
                  <li key={group[0]!.itemId}>
                    <GroupHead lines={group} />
                    <ul>
                      {group.map((line) => (
                            <li key={lineKey(line)} data-item={lineKey(line)}>
                              <button
                                type="button"
                                className="stock-count-row stock-count-subrow"
                                aria-current={lineKey(line) === activeId ? "true" : undefined}
                                disabled={!onPick}
                                onMouseDown={keepFocus}
                                onClick={() => onPick?.(lineKey(line))}
                              >
                                <span className="stock-count-subrow-in">
                                  <span className="stock-row-main">
                                <span className="stock-text">{line.partNumber ? line.lineLabel?.slice(0, -(line.partNumber.length + 3)) : line.lineLabel}</span>
                                {line.partNumber ? (
                                  <span className="stock-muted">
                                    <Code>{line.partNumber}</Code>
                                  </span>
                                ) : null}
                              </span>
                                  {rowState(line)}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ) : (
                      group.map((line) => (
                    <li key={lineKey(line)} data-item={lineKey(line)}>
                      <button
                        type="button"
                        className="stock-count-row"
                        aria-current={lineKey(line) === activeId ? "true" : undefined}
                        disabled={!onPick}
                        onMouseDown={keepFocus}
                        onClick={() => onPick?.(lineKey(line))}
                      >
                        <span className="stock-count-row-top">
                          <NgcNumber value={line.ngcNumber} />
                          {rowState(line)}
                        </span>
                        <span className="stock-strong">{line.name}</span>
                        {line.lineLabel && line.partNumber ? <span className="stock-muted">{line.lineLabel}</span> : null}
                        <span className="stock-muted">{line.location}</span>
                      </button>
                    </li>
                  ))
                ),
              )}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
