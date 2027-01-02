/** Integer cents only. Display uses USD. */

export function dollarsToCents(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 100);
  }
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[$,\s]/g, "").trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function parseCostCents(value: unknown): number | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && !Number.isInteger(value)) {
    return Math.round(value * 100);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    return dollarsToCents(trimmed);
  }
  return undefined;
}

export function formatCents(cents: number | null | undefined): string {
  if (cents == null) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function lineValueCents(qtyOnHand: number, unitCostCents: number | null): number {
  if (unitCostCents == null) return 0;
  return Math.round(qtyOnHand * unitCostCents);
}

/** Parts plus shop supplies. The total is always their sum. */
export function inventoryValue(partsCents: number | null | undefined, suppliesCents: number | null | undefined) {
  const parts = partsCents ?? 0;
  const supplies = suppliesCents ?? 0;
  return { partsCents: parts, suppliesCents: supplies, totalCents: parts + supplies };
}
