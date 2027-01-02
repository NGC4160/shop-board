import type { Viewer } from "@/lib/people/permissions";
import { canSeeCosts, type CrossRef, type StockItem, type StockMovement } from "@/lib/stock/schema";
import { activeCrossRefs, ensureLines, vendorLines } from "@/lib/stock/numbers";
import { formatCents, lineValueCents } from "@/lib/stock/money";
import { formatChicago } from "@/lib/stock/time";

export type PublicStockItem = Omit<StockItem, "unitCostCents"> & {
  unitCostCents: number | null;
  unitCostLabel: string;
  lineValueCents: number | null;
  lowStock: boolean;
  suggestedOrderQty: number;
  /** Vendor lines with their quantities. Empty when counts are combined. */
  lines: CrossRef[];
};

export type PublicMovement = StockMovement & {
  createdAtLabel: string;
  unitCostCents: number | null;
};

export function isLowStock(item: Pick<StockItem, "qtyOnHand" | "minOnHand" | "deletedAt">): boolean {
  if (item.deletedAt != null) return false;
  if (item.qtyOnHand <= 0) return true;
  if (item.minOnHand == null) return false;
  return item.qtyOnHand <= item.minOnHand;
}

/** Order enough to clear the low-stock line, at least the minimum order. */
export function suggestedOrderQty(
  item: Pick<StockItem, "qtyOnHand" | "minOnHand" | "minOrderQty">,
): number {
  const floor = item.minOnHand ?? 0;
  const deficit = Math.max(0, floor - item.qtyOnHand);
  const minOrder = item.minOrderQty ?? 0;
  if (item.qtyOnHand <= 0 && floor <= 0 && minOrder <= 0) return 1;
  if (deficit <= 0 && item.qtyOnHand > floor) return 0;
  if (minOrder > 0) {
    if (deficit <= 0) return minOrder;
    return Math.ceil(deficit / minOrder) * minOrder;
  }
  return deficit > 0 ? deficit : 0;
}

export function presentItem(stored: StockItem, role: Viewer, perVendor = true): PublicStockItem {
  const item = ensureLines(stored);
  const showCost = canSeeCosts(role);
  return {
    ...item,
    crossRefs: activeCrossRefs(item),
    lines: perVendor ? vendorLines(item) : [],
    unitCostCents: showCost ? item.unitCostCents : null,
    unitCostLabel: showCost ? formatCents(item.unitCostCents) : "",
    lineValueCents: showCost ? lineValueCents(item.qtyOnHand, item.unitCostCents) : null,
    lowStock: isLowStock(item),
    suggestedOrderQty: suggestedOrderQty(item),
  };
}

export function presentMovement(movement: StockMovement, role: Viewer): PublicMovement {
  const showCost = canSeeCosts(role);
  return {
    ...movement,
    unitCostCents: showCost ? movement.unitCostCents : null,
    createdAtLabel: formatChicago(movement.createdAt),
  };
}
