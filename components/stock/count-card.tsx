"use client";

import { AlertTriangle, CheckCircle2, ChevronDown, CircleAlert, Info, MapPin } from "lucide-react";
import type { Ref } from "react";
import { keepFocus, QtyPad } from "@/components/stock/qty-pad";
import { Chip, Code, ItemNumbers, NgcNumber, Progress } from "@/components/stock/stock-ui";
import { countOrder, itemTotal, lineKey, needsCount } from "@/lib/stock/count-flow";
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
  if (line.countedQty != null) return { tone: "info", text: `Counted ${line.countedQty} by ${line.countedByName ?? "someone"}. Save to replace it.` };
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

export function CountStatusLine({ status, change }: { status: CountStatus; change?: { name: string; onChange: () => void } | null }) {
  const Icon = ICONS[status.tone];
  return (
    <div className={`stock-count-status stock-chip-${status.tone}`}>
      <p className="stock-count-status-text" role={status.tone === "err" ? "alert" : "status"}>
        <Icon size={18} aria-hidden />
        <span>{status.text}</span>
      </p>
      {change && status.tone !== "err" ? (
        <button type="button" className="stock-btn stock-btn-secondary stock-count-change" aria-label={`Change ${change.name}`} onMouseDown={keepFocus} onClick={change.onChange}>
          Change
        </button>
      ) : null}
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
  change,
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
  /** Reopens the entry saved last. */
  change?: { name: string; onChange: () => void } | null;
}) {
  const shown: CountStatus =
    conflict && status.tone !== "err" ? { tone: "warn", text: `Already counted by ${conflict.name}: ${conflict.qty}. Your number ${conflict.mine} is still here.` } : status;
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
        <CountStatusLine status={shown} change={conflict ? null : change} />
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

/** Rows for one section. Vendor lines of the same item sit together under it. */
function CountRows({ rows, all, activeId, onPick }: { rows: CountRow[]; all: CountRow[]; activeId: string | null; onPick?: (key: string) => void }) {
  return (
    <>
      {(["part", "supply"] as const).map((kind) => {
        const ofKind = rows.filter((line) => line.kind === kind);
        if (ofKind.length === 0) return null;
        return (
          <div key={kind} className="stock-stack-tight">
            <h3 className="stock-h3">{kind === "supply" ? "Shop supplies" : "Parts"}</h3>
            <ul className="stock-count-list">
              {groupByItem(ofKind).map((group) => {
                const siblings = all.filter((line) => line.itemId === group[0]!.itemId);
                const rowProps = (line: CountRow, className: string) => ({
                  type: "button" as const,
                  className,
                  "aria-current": lineKey(line) === activeId ? ("true" as const) : undefined,
                  disabled: !onPick,
                  onMouseDown: keepFocus,
                  onClick: () => onPick?.(lineKey(line)),
                });
                if (siblings.length > 1) {
                  return (
                    <li key={group[0]!.itemId}>
                      <GroupHead lines={siblings} />
                      <ul>
                        {group.map((line) => (
                          <li key={lineKey(line)} data-item={lineKey(line)}>
                            <button {...rowProps(line, "stock-count-row stock-count-subrow")}>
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
                  );
                }
                const line = group[0]!;
                return (
                  <li key={lineKey(line)} data-item={lineKey(line)}>
                    <button {...rowProps(line, "stock-count-row")}>
                      <span className="stock-count-row-top">
                        <NgcNumber value={line.ngcNumber} />
                        {rowState(line)}
                      </span>
                      <span className="stock-strong">{line.name}</span>
                      {line.lineLabel && line.partNumber ? <span className="stock-muted">{line.lineLabel}</span> : null}
                      <span className="stock-muted">{line.location}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </>
  );
}

/** What is left, in shelf order, then a folded list of finished counts to reopen. */
export function CountList({ lines, activeId, onPick }: { lines: CountRow[]; activeId: string | null; onPick?: (key: string) => void }) {
  const ordered = countOrder(lines);
  const open = ordered.filter(needsCount);
  const done = ordered.filter((line) => !needsCount(line));
  return (
    <>
      {open.length > 0 ? (
        <section className="stock-section">
          <h2 className="stock-h2 stock-h2-rule">Not counted yet</h2>
          <CountRows rows={open} all={ordered} activeId={activeId} onPick={onPick} />
        </section>
      ) : null}
      {done.length > 0 ? (
        <details className="stock-fold">
          <summary className="stock-h2">
            <span className="stock-num">{`Counted (${done.length})`}</span>
            <ChevronDown size={22} aria-hidden />
          </summary>
          <div className="stock-section">
            {onPick ? <p className="stock-muted">Tap one to change its number.</p> : null}
            <CountRows rows={done} all={ordered} activeId={activeId} onPick={onPick} />
          </div>
        </details>
      ) : null}
    </>
  );
}
