import { chicagoParts } from "@/lib/chicago";
import type { TechStockItem } from "@/lib/tech/inventory";

export const PULLED_FROM_STOCK_STATUS = "Pulled from stock - deduct" as const;
export const REQUESTED_STATUS = "Requested" as const;

export type StockMatch = {
  name: string;
  qtyOnHand: number;
  partNumber: string;
  stocked: boolean;
  ambiguous: boolean;
};

function sumQty(items: TechStockItem[]): number {
  return items.reduce((sum, item) => sum + (Number.isFinite(item.qtyOnHand) ? item.qtyOnHand : 0), 0);
}

/** Sum on-hand qty for an exact part name or part number. Costs never enter this match. */
export function matchStock(items: TechStockItem[], query: string): StockMatch {
  const needle = query.trim().toLowerCase();
  if (!needle) return { name: "", qtyOnHand: 0, partNumber: "", stocked: false, ambiguous: false };
  const exact = items.filter(
    (item) => item.name.trim().toLowerCase() === needle || (item.partNumber && item.partNumber.trim().toLowerCase() === needle),
  );
  if (exact.length > 0) {
    return {
      name: exact[0]!.name,
      qtyOnHand: sumQty(exact),
      partNumber: exact[0]!.partNumber,
      stocked: true,
      ambiguous: false,
    };
  }
  const fuzzy = items.filter((item) =>
    [item.name, item.partNumber].join(" ").toLowerCase().includes(needle),
  );
  if (fuzzy.length === 1) {
    return matchStock(items, fuzzy[0]!.name);
  }
  if (fuzzy.length > 1) {
    return {
      name: query.trim(),
      qtyOnHand: sumQty(fuzzy),
      partNumber: "",
      stocked: true,
      ambiguous: true,
    };
  }
  return { name: query.trim(), qtyOnHand: 0, partNumber: "", stocked: false, ambiguous: false };
}

export function chicagoStamp(ms = Date.now()): string {
  const parts = chicagoParts(ms);
  const hour = String(parts.hour).padStart(2, "0");
  const minute = String(parts.minute).padStart(2, "0");
  return `${parts.dayKey} ${hour}:${minute} CT`;
}

/** Price-free HCP note so job costing can see the pull. */
export function formatPullNote(input: {
  part: string;
  quantity: number;
  techName: string;
  jobNumber: string;
  at?: number;
}): string {
  return [
    "Pulled from stock",
    `Part: ${input.part}`,
    `Qty: ${input.quantity}`,
    `Tech: ${input.techName}`,
    `Time: ${chicagoStamp(input.at)}`,
    `Job: ${input.jobNumber}`,
  ].join("\n");
}

export function pullBoardNote(input: { quantity: number; techName: string; at?: number }): string {
  return `Pull qty ${input.quantity}. Tech ${input.techName}. ${chicagoStamp(input.at)}. Deduct from inventory sheet.`;
}
