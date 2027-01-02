/** Wording and status helpers for the stock screens. Display only. */

/** The name people see. URLs and code keep the older "stock" name. */
export const STOCK_APP_NAME = "NGC Inventory";

export function isStockPath(path: string | null | undefined): boolean {
  return /^\/stock(?:[/?#]|$)/.test(path ?? "");
}

export type Tone = "ok" | "warn" | "err" | "info";

export function stockStatus(qty: number, low: boolean): { label: string; tone: Tone } {
  if (qty <= 0) return { label: "Out of stock", tone: "err" };
  if (low) return { label: "Low stock", tone: "warn" };
  return { label: "On the shelf", tone: "ok" };
}

export function signedQty(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

export function progressPercent(counted: number, total: number): number {
  return total > 0 ? Math.round((counted / total) * 100) : 0;
}

const MOVEMENT_LABELS: Record<string, string> = {
  receive: "Received",
  use: "Used",
  count: "Counted",
  return: "Returned",
  create: "Added",
  edit: "Edited",
  crossref: "Vendor number",
  countedit: "Count changed",
  category: "Category",
  delete: "Removed",
  undo: "Undo",
  import: "Imported",
};

/** History entries that leave the quantity alone. */
export function keepsQty(type: string): boolean {
  return type === "crossref" || type === "countedit" || type === "category";
}

export function movementLabel(type: string): string {
  return MOVEMENT_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

export const COUNT_CORRECTION = "Count correction";

/** One-tap reasons on the item screen. */
export const QUICK_REASONS = {
  receive: ["Delivery", "Customer return"],
  use: ["Customer job", "Damaged"],
  count: [COUNT_CORRECTION, "Damaged"],
} as const;

export function plainReason(reason: string): string {
  return reason
    .replace(/^Undid (\w+)(?:\s+\S+)?$/, "Undid $1")
    // Movements saved before the rename keep their stored text.
    .replace(/^\s*shelf fix\b/i, COUNT_CORRECTION);
}

/** Splits low stock into the two sections of the Low stock screen. */
export function lowStockGroups<T extends { item: { kind: string } }>(rows: readonly T[]) {
  return [
    { kind: "part", title: "Parts", empty: "No parts are low.", rows: rows.filter((row) => row.item.kind !== "supply") },
    { kind: "supply", title: "Shop supplies", empty: "No shop supplies are low.", rows: rows.filter((row) => row.item.kind === "supply") },
  ];
}

/** Hint on the Home screen's Low stock tile. */
export function lowStockHint(total: number | null, split?: { parts: number; supplies: number } | null): string {
  if (total == null) return "Checking…";
  if (total === 0) return "Nothing to order";
  if (!split) return `${total} to reorder`;
  const parts = `${split.parts} ${split.parts === 1 ? "part" : "parts"}`;
  const supplies = `${split.supplies} ${split.supplies === 1 ? "supply" : "supplies"}`;
  return `${total} to reorder: ${parts}, ${supplies}`;
}

/** Splits a reason around its job number so the number can be set in mono. */
export function reasonParts(reason: string, jobNumber?: string | null): { before: string; job: string; after: string } {
  const text = plainReason(reason);
  if (!jobNumber) return { before: text, job: "", after: "" };
  const at = text.indexOf(jobNumber);
  if (at < 0) return { before: text ? `${text} · Job ` : "Job ", job: jobNumber, after: "" };
  return { before: text.slice(0, at), job: jobNumber, after: text.slice(at + jobNumber.length) };
}

const IMPORT_LABELS: Record<string, { label: string; tone: Tone }> = {
  add: { label: "Add", tone: "ok" },
  update: { label: "Update", tone: "info" },
  unchanged: { label: "No change", tone: "info" },
  skip: { label: "Skip", tone: "warn" },
  invalid: { label: "Fix this row", tone: "err" },
};

export function importStatus(action: string): { label: string; tone: Tone } {
  return IMPORT_LABELS[action] ?? { label: action, tone: "info" };
}
