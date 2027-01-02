import Link from "next/link";
import { AlertTriangle, Check, CheckCircle2, ChevronRight, CircleAlert, Inbox, Info, type LucideIcon } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { rowVendorNumber, type NumberedItem } from "@/lib/stock/numbers";
import { progressPercent, QUICK_REASONS, reasonParts, signedQty, stockStatus, type Tone } from "@/lib/stock/display";

const TONE_ICONS: Record<Tone, LucideIcon> = { ok: CheckCircle2, warn: AlertTriangle, err: CircleAlert, info: Info };

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`stock-chip stock-chip-${tone}`}>{children}</span>;
}

export function StatusChip({ qty, low, extra }: { qty: number; low: boolean; extra?: string }) {
  const status = stockStatus(qty, low);
  return (
    <Chip tone={status.tone}>
      {status.label}
      {extra ? ` · ${extra}` : ""}
    </Chip>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return <span className="stock-code">{children}</span>;
}

export function NgcNumber({ value, large = false }: { value?: string | null; large?: boolean }) {
  if (!value) return null;
  return <span className={large ? "stock-ngc stock-ngc-lg" : "stock-ngc"}>{value}</span>;
}

/** NGC number first, then one vendor number. */
export function ItemNumbers({ item, query }: { item: NumberedItem; query?: string }) {
  const vendor = rowVendorNumber(item, query);
  if (!item.ngcNumber && !vendor.partNumber) return null;
  return (
    <span className="stock-numbers">
      <NgcNumber value={item.ngcNumber} />
      {vendor.partNumber ? (
        <span className="stock-muted">
          <Code>{vendor.partNumber}</Code>
          {vendor.more > 0 ? ` +${vendor.more} more` : ""}
        </span>
      ) : null}
    </span>
  );
}

export function Reason({ reason, jobNumber }: { reason: string; jobNumber?: string | null }) {
  const parts = reasonParts(reason, jobNumber);
  return (
    <span className="stock-text">
      {parts.before}
      {parts.job ? <Code>{parts.job}</Code> : null}
      {parts.after}
    </span>
  );
}

export function ReasonChips({
  action,
  value,
  onPick,
}: {
  action: keyof typeof QUICK_REASONS;
  value: string;
  onPick: (reason: string) => void;
}) {
  return (
    <div className="stock-chips" role="group" aria-label="Quick reasons">
      {QUICK_REASONS[action].map((chip) => (
        <button key={chip} type="button" aria-pressed={value === chip} onClick={() => onPick(chip)}>
          {value === chip ? <Check size={18} strokeWidth={3} aria-hidden /> : null}
          {chip}
        </button>
      ))}
    </div>
  );
}

export function Notice({
  tone,
  children,
  action,
  role,
  className = "",
  ref,
}: {
  tone: Tone;
  children: ReactNode;
  action?: ReactNode;
  role?: "status" | "alert" | "note";
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const Icon = TONE_ICONS[tone];
  return (
    <div ref={ref} tabIndex={ref ? -1 : undefined} role={role ?? (tone === "err" ? "alert" : "status")} className={`stock-notice stock-notice-${tone} ${className}`.trim()}>
      <Icon className="stock-notice-icon" size={20} aria-hidden />
      <div className="stock-notice-body">
        {children}
        {action}
      </div>
    </div>
  );
}

export function ErrorNotice({ children, onRetry, ref }: { children: ReactNode; onRetry?: () => void; ref?: Ref<HTMLDivElement> }) {
  return (
    <Notice
      tone="err"
      ref={ref}
      action={
        onRetry ? (
          <button type="button" className="stock-btn stock-btn-secondary stock-btn-fit" onClick={onRetry}>
            Try again
          </button>
        ) : null
      }
    >
      <p>{children}</p>
    </Notice>
  );
}

export function Loading({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="stock-loading" role="status" aria-live="polite">
      <p className="stock-muted">{label}</p>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="stock-skeleton" aria-hidden>
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

export function Empty({
  title,
  children,
  icon: Icon = Inbox,
  action,
}: {
  title: string;
  children?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="stock-empty">
      <Icon className="stock-empty-icon" size={28} aria-hidden />
      <p className="stock-strong">{title}</p>
      {children ? <p className="stock-muted">{children}</p> : null}
      {action}
    </div>
  );
}

export function Progress({ counted, total }: { counted: number; total: number }) {
  return (
    <div
      className="stock-progress"
      role="progressbar"
      aria-label="Items counted"
      aria-valuenow={counted}
      aria-valuemin={0}
      aria-valuemax={total}
    >
      <div className="stock-progress-fill" style={{ width: `${progressPercent(counted, total)}%` }} />
    </div>
  );
}

/** A tappable row for one item, with its count on the right. */
export function ItemRow({
  href,
  name,
  numbers,
  query,
  detail,
  qty,
  qtyLabel,
  children,
}: {
  href: string;
  name: string;
  numbers?: NumberedItem;
  query?: string;
  detail: string;
  qty: number;
  qtyLabel?: string;
  children?: ReactNode;
}) {
  return (
    <Link href={href} className="stock-row">
      <span className="stock-row-main">
        <span className="stock-strong">{name}</span>
        {numbers ? <ItemNumbers item={numbers} query={query} /> : null}
        <span className="stock-muted">{detail}</span>
        {children ? <span className="stock-row-extra">{children}</span> : null}
      </span>
      <span className="stock-row-qty">
        <span className="stock-qty-figure">{qty}</span>
        {qtyLabel ? <span className="stock-muted">{qtyLabel}</span> : null}
      </span>
      <ChevronRight className="stock-row-chevron" size={20} aria-hidden />
    </Link>
  );
}

/** Label and number pairs, numbers right-aligned. `across` sets them side by side. */
export function Figures({ rows, across }: { rows: { label: string; value: ReactNode; strong?: boolean }[]; across?: boolean }) {
  return (
    <dl className={across ? "stock-figures stock-figures-across" : "stock-figures"}>
      {rows.map((row) => (
        <div key={row.label} className={row.strong ? "stock-figure-strong" : undefined}>
          <dt>{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Difference({ value }: { value: number }) {
  return <Chip tone={value === 0 ? "ok" : "warn"}>{`Difference ${signedQty(value)}`}</Chip>;
}

export function StockFooter() {
  return <footer className="stock-footer">Neighborhood Golf Carts · Internal</footer>;
}
