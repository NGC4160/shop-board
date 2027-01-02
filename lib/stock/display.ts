/** Wording and status helpers for the stock screens. Display only. */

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
  delete: "Removed",
  undo: "Undo",
  import: "Imported",
};

export function movementLabel(type: string): string {
  return MOVEMENT_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
}

export function plainReason(reason: string): string {
  return reason.replace(/^Undid (\w+)(?:\s+\S+)?$/, "Undid $1");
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
