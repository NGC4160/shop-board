import { isLowStock, suggestedOrderQty, type OrderPlan } from "@/lib/stock/ordering";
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

export { isLowStock, suggestedOrderQty };

export function presentItem(stored: StockItem, role: Viewer, perVendor = true, plan?: (item: StockItem) => OrderPlan): PublicStockItem {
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
    suggestedOrderQty: plan ? plan(item).qty : suggestedOrderQty(item),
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
