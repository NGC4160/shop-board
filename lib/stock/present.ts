import { canSeeCosts, type StockItem, type StockMovement } from "@/lib/stock/schema";
import { activeCrossRefs } from "@/lib/stock/numbers";
import { formatCents, lineValueCents } from "@/lib/stock/money";
import { formatChicago } from "@/lib/stock/time";

export type PublicStockItem = Omit<StockItem, "unitCostCents"> & {
  unitCostCents: number | null;
  unitCostLabel: string;
  lineValueCents: number | null;
  lowStock: boolean;
  suggestedOrderQty: number;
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

export function presentItem(item: StockItem, role: string | undefined): PublicStockItem {
  const showCost = canSeeCosts(role);
  return {
    ...item,
    crossRefs: activeCrossRefs(item),
    unitCostCents: showCost ? item.unitCostCents : null,
    unitCostLabel: showCost ? formatCents(item.unitCostCents) : "",
    lineValueCents: showCost ? lineValueCents(item.qtyOnHand, item.unitCostCents) : null,
    lowStock: isLowStock(item),
    suggestedOrderQty: suggestedOrderQty(item),
  };
}

export function presentMovement(movement: StockMovement, role: string | undefined): PublicMovement {
  const showCost = canSeeCosts(role);
  return {
    ...movement,
    unitCostCents: showCost ? movement.unitCostCents : null,
    createdAtLabel: formatChicago(movement.createdAt),
  };
}
