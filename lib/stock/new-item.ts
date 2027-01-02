/** Rules for the Add part and Add supply form, shared by the browser and the server. */

export const STARTING_COUNT_REASON = "Starting count";
export const MAX_STARTING_QTY = 1_000_000;

/** A whole number of 0 or more. Blank is null. */
export function parseWholeQty(value: unknown, label: string): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value == null || (typeof value === "string" && value.trim() === "")) return { ok: true, value: null };
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d+$/.test(text)) return { ok: false, error: `${label} must be a whole number, 0 or more` };
  const parsed = Number(text);
  if (parsed > MAX_STARTING_QTY) return { ok: false, error: `${label} cannot be more than ${MAX_STARTING_QTY.toLocaleString("en-US")}` };
  return { ok: true, value: parsed };
}
