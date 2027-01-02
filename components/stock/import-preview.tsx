"use client";

import { Pencil, Search, Undo2 } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CategoryPicker } from "@/components/stock/category-picker";
import { Chip, Code, Empty, ErrorNotice, Figures, NgcNumber, Notice } from "@/components/stock/stock-ui";
import { findCategory, type CategoryLists } from "@/lib/stock/category-list";
import { importStatus } from "@/lib/stock/display";
import {
  draftOrder,
  editedFields,
  FIELD_LABELS,
  fieldsOnFile,
  isUncounted,
  kindLabel,
  matchesFilter,
  needFixLabel,
  shownCost,
  TEXT_LIMITS,
  type CheckedRow,
  type DraftField,
  type DraftFields,
  type DraftFilter,
  type EditRow,
  type ImportTotals,
  type NewCategory,
} from "@/lib/stock/import-draft";
import { formatCents } from "@/lib/stock/money";
import { UNKNOWN_VENDOR } from "@/lib/stock/numbers";
import type { StockKind } from "@/lib/stock/schema";

export const PAGE_SIZE = 30;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const FILTERS: [DraftFilter, string][] = [
  ["all", "All"],
  ["invalid", "Need a fix"],
  ["add", "New"],
  ["update", "Updates"],
  ["unchanged", "No change"],
  ["edited", "Edited"],
  ["uncounted", "Not recounted"],
  ["skip", "Skipped"],
];

export type RowHandlers = {
  onEdit: (id: string | null) => void;
  onChange: (id: string, patch: Partial<DraftFields>) => void;
  onSkip: (id: string, skip: boolean) => void;
  onRemove: (id: string) => void;
};

function Segment<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (next: T) => void }) {
  return (
    <div className="stock-segment" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} className="stock-nav-link" onClick={() => onPick(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

const KINDS: [StockKind, string][] = [
  ["part", "Part"],
  ["supply", "Shop supply"],
];

function StatusChip({ checked }: { checked: CheckedRow }) {
  const status = checked.action === "skip" ? { label: "Skipped", tone: "warn" as const } : importStatus(checked.action);
  return <Chip tone={status.tone}>{status.label}</Chip>;
}

/** A value on a card, marked when this import changes it or the person edited it. */
function Mark({ field, row, checked, children }: { field: DraftField; row: EditRow; checked: CheckedRow; children: ReactNode }) {
  const change = checked.changes.find((entry) => entry.field === field);
  const edited = row.fields[field].trim() !== row.original[field].trim();
  if (!change && !edited) return <>{children}</>;
  return (
    <mark className="stock-mark">
      {children}
      <span className="stock-mark-was">{change ? `was ${change.before}` : "edited"}</span>
    </mark>
  );
}

type CardProps = { row: EditRow; checked: CheckedRow; editing: boolean; handlers: RowHandlers; categories?: CategoryLists };

const NO_LISTS: CategoryLists = { part: [], supply: [] };

function ImportField({ field, row, checked, handlers, numeric, code, area }: Omit<CardProps, "editing"> & { field: Exclude<DraftField, "kind">; numeric?: boolean; code?: boolean; area?: boolean }) {
  const id = `imp-${row.id}-${field}`;
  const problems = checked.problems.filter((problem) => problem.field === field);
  const change = checked.changes.find((entry) => entry.field === field);
  const edited = row.fields[field].trim() !== row.original[field].trim();
  const kept = checked.existing && !row.fields[field].trim() ? (fieldsOnFile(checked.existing, row.fields)[field] ?? "") : "";
  const hint = change ? `On file: ${change.before}` : edited ? `Edited. Was ${row.original[field].trim() || "blank"}` : kept ? `Blank keeps ${kept}` : "";
  const props = {
    id,
    value: row.fields[field],
    onChange: (event: { target: { value: string } }) => handlers.onChange(row.id, { [field]: event.target.value }),
    className: `stock-input${code ? " stock-code-input" : ""}${area ? " stock-textarea stock-textarea-sm" : ""}${change || edited ? " stock-input-changed" : ""}`,
    "aria-invalid": problems.length > 0 || undefined,
    "aria-describedby": problems.length > 0 || hint ? `${id}-help` : undefined,
    maxLength: Math.max(TEXT_LIMITS[field] ?? 40, row.fields[field].length),
    autoComplete: "off",
    placeholder: kept || undefined,
  };
  return (
    <div className="stock-field">
      <label className="stock-label" htmlFor={id}>
        {FIELD_LABELS[field]}
      </label>
      {area ? <textarea {...props} rows={2} /> : <input {...props} inputMode={numeric ? "decimal" : undefined} />}
      {problems.length > 0 || hint ? (
        <div id={`${id}-help`} aria-live="polite">
          {problems.map((problem) => (
            <p key={problem.message} className="stock-muted stock-text-err">
              {problem.message}
            </p>
          ))}
          {problems.length === 0 ? <p className="stock-muted stock-hint-changed">{hint}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

const SHOWN_FIELDS: DraftField[] = ["name", "location", "qty", "cost", "reorderAt", "minOrder", "vendor", "partNumber", "note", "category"];

function CategoryField({ row, checked, handlers, categories = NO_LISTS }: Omit<CardProps, "editing">) {
  const id = `imp-${row.id}-category`;
  const problem = checked.problems.find((entry) => entry.field === "category");
  const change = checked.changes.find((entry) => entry.field === "category");
  const edited = row.fields.category.trim() !== row.original.category.trim();
  const onFile = checked.existing?.category ?? "";
  const hint = problem?.message ?? (change ? `On file: ${change.before}` : edited ? `Edited. Was ${row.original.category.trim() || "blank"}` : "");
  return (
    <div className="stock-field">
      <CategoryPicker
        key={row.fields.kind}
        id={id}
        options={categories[row.fields.kind]}
        value={row.fields.category}
        onChange={(category) => handlers.onChange(row.id, { category })}
        blankLabel={onFile ? `Keep ${onFile}` : undefined}
        changed={Boolean(change) || edited}
        describedBy={hint ? `${id}-help` : undefined}
        saveWord="import"
      />
      {hint ? (
        <p id={`${id}-help`} className={problem ? "stock-muted stock-text-err" : "stock-muted stock-hint-changed"}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function Card({ row, checked, editing, handlers, categories = NO_LISTS }: CardProps) {
  const f = row.fields;
  const title = f.name.trim() || `Row ${row.row}`;
  const mark = (field: DraftField, children: ReactNode) => (
    <Mark field={field} row={row} checked={checked}>
      {children}
    </Mark>
  );

  if (editing) {
    const field = (name: Exclude<DraftField, "kind">, extra: { numeric?: boolean; code?: boolean; area?: boolean } = {}) => (
      <ImportField key={name} field={name} row={row} checked={checked} handlers={handlers} {...extra} />
    );
    const loose = checked.problems.filter((problem) => !problem.field || problem.field === "kind");
    return (
      <form
        className="stock-card stock-card-focus stock-stack"
        data-row={row.id}
        aria-label={`Edit row ${row.row}`}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          handlers.onEdit(null);
        }}
      >
        <div className="stock-entry-head">
          <h3 className="stock-h3">Row {row.row}</h3>
          <StatusChip checked={checked} />
        </div>
        {checked.existing ? (
          <div className="stock-subcard stock-stack-tight">
            <p className="stock-text">
              Already in inventory as <NgcNumber value={checked.existing.ngcNumber} /> {checked.existing.name}
            </p>
            <Segment
              label="What to do with this item"
              value={row.skip ? "skip" : "update"}
              options={[
                ["update", "Update it"],
                ["skip", "Skip it"],
              ]}
              onPick={(next) => handlers.onSkip(row.id, next === "skip")}
            />
          </div>
        ) : row.skip ? (
          <Notice
            tone="warn"
            action={
              <button type="button" className="stock-btn stock-btn-secondary stock-btn-fit" onClick={() => handlers.onSkip(row.id, false)}>
                Include
              </button>
            }
          >
            <p>This row is skipped and will not be imported.</p>
          </Notice>
        ) : null}
        {loose.map((problem) => (
          <ErrorNotice key={problem.message}>{problem.message}</ErrorNotice>
        ))}
        {field("name")}
        <div className="stock-field">
          <p className="stock-label">Type</p>
          <Segment label="Type" value={f.kind} options={KINDS} onPick={(kind) => handlers.onChange(row.id, { kind })} />
        </div>
        {f.ngcNumber || row.original.ngcNumber ? field("ngcNumber", { code: true }) : null}
        {field("location")}
        <CategoryField row={row} checked={checked} handlers={handlers} categories={categories} />
        <div className="stock-pair stock-pair-fields">
          {field("qty", { numeric: true })}
          {field("cost", { numeric: true })}
          {field("reorderAt", { numeric: true })}
          {field("minOrder", { numeric: true })}
        </div>
        {checked.existing && checked.existing.lineCount > 1 ? (
          <p className="stock-muted">This item has {checked.existing.lineCount} vendor lines. The quantity here is the total of all of them.</p>
        ) : null}
        {field("vendor")}
        {field("partNumber", { code: true })}
        {f.barcode || row.original.barcode ? field("barcode", { code: true }) : null}
        {field("note", { area: true })}
        <div className="stock-buttons">
          <button type="submit" className="stock-btn stock-btn-primary">
            Done
          </button>
          <div className="stock-pair">
            {editedFields(row).length > 0 ? (
              <button type="button" className="stock-btn stock-btn-secondary" onClick={() => handlers.onChange(row.id, row.original)}>
                Undo edits
              </button>
            ) : null}
            <button type="button" className="stock-btn stock-btn-secondary" onClick={() => handlers.onRemove(row.id)}>
              Remove row
            </button>
          </div>
        </div>
      </form>
    );
  }

  const v = checked.values;
  const num = (value: number | null | undefined, raw: string) => (v ? (value ?? "—") : raw.trim() || "—");
  const cost = v ? (v.costCents == null ? "—" : formatCents(v.costCents)) : shownCost(f.cost);
  const vendor = v?.vendor ?? f.vendor.trim();
  const location = v?.location ?? f.location.trim();
  const note = v?.note ?? f.note.trim();
  const category = v?.category ?? f.category.trim();
  const extra = checked.changes.filter((change) => !SHOWN_FIELDS.includes(change.field));
  const figure = (field: DraftField, label: string, value: ReactNode) => {
    const change = checked.changes.find((entry) => entry.field === field);
    const edited = f[field].trim() !== row.original[field].trim();
    return (
      <div className={change || edited ? "stock-figure-changed" : undefined}>
        <dt>{label}</dt>
        <dd>{value}</dd>
        {change ? <dd className="stock-mark-was">was {change.before}</dd> : edited ? <dd className="stock-mark-was">edited</dd> : null}
      </div>
    );
  };

  return (
    <article className={`stock-card stock-import-card${checked.action === "invalid" ? " stock-import-bad" : row.skip ? " stock-import-skipped" : ""}`} data-row={row.id} aria-label={`Row ${row.row}: ${title}`}>
      {/* Tapping the details opens the editor too. The Edit button is the keyboard path. */}
      <div className="stock-import-body" onClick={() => handlers.onEdit(row.id)}>
        <div className="stock-entry-head">
          <p className="stock-muted stock-num">
            Row {row.row} · {mark("kind", kindLabel(f.kind))}
          </p>
          <StatusChip checked={checked} />
        </div>
        <p className="stock-strong">{mark("name", title)}</p>
        {checked.ngcNumber ? (
          <p className="stock-numbers">
            <NgcNumber value={checked.ngcNumber} />
            {checked.action === "add" ? <span className="stock-muted">New NGC number</span> : null}
          </p>
        ) : null}
        {row.skip ? (
          <p className="stock-muted">{checked.existing ? "Left as it is in inventory." : "Will not be imported."}</p>
        ) : (
          <>
            <p className="stock-muted">
              {f.partNumber.trim() || vendor ? (
                <>
                  {f.partNumber.trim() ? mark("partNumber", <Code>{f.partNumber.trim()}</Code>) : null}
                  {f.partNumber.trim() ? " · " : ""}
                  {mark("vendor", vendor || UNKNOWN_VENDOR)}
                </>
              ) : (
                "No vendor number"
              )}
            </p>
            <p className="stock-muted">{mark("location", location || "No shelf")}</p>
            {category ? <p className="stock-muted">Category: {mark("category", findCategory(categories[f.kind], category) ? category : `${category} (new)`)}</p> : null}
            <dl className="stock-import-figures">
              {figure("qty", "Quantity", num(v?.qty, f.qty))}
              {figure("cost", "Unit cost", cost)}
              {figure("reorderAt", "Reorder at", num(v?.reorderAt, f.reorderAt))}
              {figure("minOrder", "Min order", num(v?.minOrder, f.minOrder))}
            </dl>
            {isUncounted(row) ? <p className="stock-muted">No new count. Using the original quantity.</p> : null}
            {note ? <p className="stock-muted">{mark("note", note)}</p> : null}
            {extra.map((change) => (
              <p key={change.field} className="stock-muted">
                {FIELD_LABELS[change.field]}: {mark(change.field, change.after)}
              </p>
            ))}
            {checked.problems.map((problem) => (
              <p key={problem.message} className="stock-text stock-text-err">
                {problem.message}
              </p>
            ))}
          </>
        )}
      </div>
      <div className="stock-dock stock-import-actions">
        <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Edit ${title}`} onClick={() => handlers.onEdit(row.id)}>
          <Pencil size={16} aria-hidden />
          Edit
        </button>
        <button type="button" className="stock-btn stock-btn-secondary" aria-label={`${row.skip ? "Include" : "Skip"} ${title}`} onClick={() => handlers.onSkip(row.id, !row.skip)}>
          {row.skip ? "Include" : "Skip"}
        </button>
        <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Remove ${title}`} onClick={() => handlers.onRemove(row.id)}>
          Remove
        </button>
      </div>
    </article>
  );
}

/** Typing in one card leaves the others alone. */
export const ImportCard = memo(
  Card,
  (a, b) =>
    a.row === b.row &&
    a.editing === b.editing &&
    a.handlers === b.handlers &&
    a.categories === b.categories &&
    a.checked.existing === b.checked.existing &&
    JSON.stringify({ ...a.checked, existing: null }) === JSON.stringify({ ...b.checked, existing: null }),
);

export function FixBanner({ count, onShow }: { count: number; onShow?: () => void }) {
  if (count === 0) return null;
  return (
    <Notice
      tone="err"
      role="status"
      action={
        onShow ? (
          <button type="button" className="stock-btn stock-btn-secondary stock-btn-fit" onClick={onShow}>
            {count === 1 ? "Show that row" : "Show those rows"}
          </button>
        ) : undefined
      }
    >
      <p className="stock-strong">{needFixLabel(count)}</p>
      <p>Fix or skip {count === 1 ? "it" : "them"} before importing.</p>
    </Notice>
  );
}

export function ValueRows({ partsCents, suppliesCents, totalCents }: { partsCents: number; suppliesCents: number; totalCents: number }) {
  return (
    <Figures
      rows={[
        { label: "Parts", value: formatCents(partsCents) },
        { label: "Shop supplies", value: formatCents(suppliesCents) },
        { label: "Total value", value: formatCents(totalCents), strong: true },
      ]}
    />
  );
}

export function noCostNote(count: number): string {
  return count === 0 ? "" : `${plural(count, "row has", "rows have")} no unit cost and ${count === 1 ? "counts" : "count"} as $0.00.`;
}

export function NewCategories({ found, onDrop }: { found: NewCategory[]; onDrop: (category: NewCategory) => void }) {
  if (found.length === 0) return null;
  return (
    <Notice tone="info" role="note">
      <p className="stock-strong">{found.length === 1 ? "1 new category" : `${found.length} new categories`}</p>
      <p>{found.length === 1 ? "It" : "They"} will be added to your category list when you import.</p>
      <ul className="stock-stack-tight">
        {found.map((entry) => (
          <li key={`${entry.kind}-${entry.name}`} className="stock-new-category">
            <span className="stock-row-main">
              <span className="stock-strong">{entry.name}</span>
              <span className="stock-num">
                {entry.kind === "supply" ? "Shop supplies" : "Parts"} · {plural(entry.rows, "row")}
              </span>
            </span>
            <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Leave out ${entry.name}`} onClick={() => onDrop(entry)}>
              Leave out
            </button>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

export function ImportPreview({
  rows,
  checked,
  totals,
  busy,
  blocked,
  error,
  removed,
  onUndoRemove,
  onImport,
  onChange,
  onSkip,
  onRemove,
  categories,
  found = [],
  onDropCategory,
}: {
  categories?: CategoryLists;
  found?: NewCategory[];
  onDropCategory?: (category: NewCategory) => void;
  rows: EditRow[];
  checked: CheckedRow[];
  totals: ImportTotals;
  busy: boolean;
  blocked: boolean;
  error: string;
  removed: string;
  onUndoRemove: () => void;
  onImport: () => void;
} & Omit<RowHandlers, "onEdit">) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DraftFilter>("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  // While a card is open the list holds still, so the card never jumps away mid-edit.
  const [open, setOpen] = useState<{ id: string; order: string[] } | null>(null);

  const live = useMemo(() => draftOrder(rows, checked, filter, query), [rows, checked, filter, query]);
  const order = open?.order ?? live;
  const index = useMemo(() => new Map(rows.map((row, at) => [row.id, at])), [rows]);
  const counts = useMemo(() => {
    const found = Object.fromEntries(FILTERS.map(([key]) => [key, 0])) as Record<DraftFilter, number>;
    rows.forEach((row, at) => {
      for (const [key] of FILTERS) if (matchesFilter(key, row, checked[at]!)) found[key] += 1;
    });
    return found;
  }, [rows, checked]);

  const latest = useRef(order);
  useEffect(() => {
    latest.current = order;
  }, [order]);

  const openId = open?.id ?? null;
  const wasOpen = useRef<string | null>(null);
  useEffect(() => {
    const closed = wasOpen.current;
    wasOpen.current = openId;
    if (openId) {
      const card = document.querySelector<HTMLElement>(`form[data-row="${openId}"]`);
      const bad = card?.querySelector<HTMLElement>('[aria-invalid="true"]');
      (bad ?? card?.querySelector<HTMLElement>("input"))?.focus({ preventScroll: true });
      (bad?.closest(".stock-field") ?? card)?.scrollIntoView({ block: bad ? "center" : "start" });
    } else if (closed) {
      const card = document.querySelector<HTMLElement>(`article[data-row="${closed}"]`);
      card?.querySelector("button")?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: "nearest" });
    }
  }, [openId]);

  const handlers = useMemo<RowHandlers>(
    () => ({
      onChange,
      onSkip,
      onRemove: (id) => {
        setOpen(null);
        onRemove(id);
      },
      onEdit: (id) => setOpen(id ? { id, order: latest.current } : null),
    }),
    [onChange, onSkip, onRemove],
  );

  function show(next: DraftFilter, text = query) {
    setOpen(null);
    setFilter(next);
    setQuery(text);
    setLimit(PAGE_SIZE);
  }

  const visible = order.filter((id) => index.has(id));
  const saving = totals.add + totals.update;
  const ready = totals.invalid === 0 && saving > 0 && !blocked;

  return (
    <section className="stock-stack" aria-labelledby="import-preview-title">
      <h2 id="import-preview-title" className="stock-h2">
        Preview
      </h2>
      <p className="stock-text">Tap a row to change it before importing. Each new item gets the next NGC number.</p>
      <FixBanner count={totals.invalid} onShow={filter === "invalid" && !query ? undefined : () => show("invalid", "")} />
      {onDropCategory ? <NewCategories found={found} onDrop={onDropCategory} /> : null}
      <div className="stock-field">
        <label className="stock-label" htmlFor="import-search">
          Search this preview
        </label>
        <span className="stock-search">
          <Search className="stock-search-icon" size={20} aria-hidden />
          <input id="import-search" type="search" value={query} onChange={(event) => show(filter, event.target.value)} className="stock-input" placeholder="Name, shelf, vendor, number" autoComplete="off" />
        </span>
      </div>
      <div className="stock-chips stock-import-filters" role="group" aria-label="Show rows">
        {FILTERS.filter(([key]) => key === "all" || key === filter || counts[key] > 0).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => show(key)}>
            {label} <span className="stock-num">{counts[key]}</span>
          </button>
        ))}
      </div>
      {removed ? (
        <Notice
          tone="info"
          className="stock-import-undo"
          action={
            <button type="button" className="stock-btn stock-btn-secondary stock-btn-fit" onClick={onUndoRemove}>
              <Undo2 size={18} aria-hidden />
              Put it back
            </button>
          }
        >
          <p>Removed {removed}.</p>
        </Notice>
      ) : null}
      {visible.length === 0 ? (
        rows.length === 0 ? (
          <Empty title="No rows left.">Paste the list again to start over.</Empty>
        ) : (
          <Empty
            title="No rows match."
            action={
              <button type="button" className="stock-btn stock-btn-secondary stock-btn-fit" onClick={() => show("all", "")}>
                Show all rows
              </button>
            }
          />
        )
      ) : (
        <div className="stock-rows stock-rows-2 stock-import-rows">
          {visible.slice(0, limit).map((id) => {
            const at = index.get(id)!;
            return <ImportCard key={id} row={rows[at]!} checked={checked[at]!} editing={open?.id === id} handlers={handlers} categories={categories} />;
          })}
        </div>
      )}
      {visible.length > limit ? (
        <button type="button" className="stock-btn stock-btn-secondary" onClick={() => setLimit(limit + PAGE_SIZE)}>
          Show {Math.min(PAGE_SIZE, visible.length - limit)} more ({visible.length - limit} left)
        </button>
      ) : null}
      <div className="stock-card stock-kpi stock-form">
        <h3 className="stock-h2">Import totals</h3>
        <Figures
          rows={[
            { label: "New items", value: totals.add },
            { label: "Updates", value: totals.update },
            ...(totals.unchanged ? [{ label: "No change", value: totals.unchanged }] : []),
            { label: "Skipped", value: totals.skip },
            ...(totals.invalid ? [{ label: "Need a fix", value: totals.invalid, strong: true }] : []),
          ]}
        />
        <ValueRows {...totals} />
        {totals.noCost ? <p className="stock-muted">{noCostNote(totals.noCost)}</p> : null}
        {error ? <ErrorNotice>{error}</ErrorNotice> : null}
        {totals.invalid > 0 ? (
          <button
            type="button"
            className="stock-btn stock-btn-secondary"
            onClick={() => {
              show("invalid", "");
              document.getElementById("import-preview-title")?.scrollIntoView();
            }}
          >
            Go to rows that need a fix
          </button>
        ) : null}
        <button type="button" disabled={busy || !ready} onClick={onImport} className="stock-btn stock-btn-apply stock-btn-lg">
          {busy ? "Importing…" : totals.invalid > 0 ? needFixLabel(totals.invalid) : blocked ? "Check the columns above" : saving === 0 ? "Nothing to import" : `Import ${plural(saving, "row")}`}
        </button>
      </div>
    </section>
  );
}
