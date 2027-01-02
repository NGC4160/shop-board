import type { Metadata } from "next";
import { InventoryApp } from "@/components/inventory/inventory-app";

export const metadata: Metadata = {
  title: "Neighborhood Golf Carts — Inventory",
  description:
    "On-hand inventory for Neighborhood Golf Carts.",
};

export default function InventoryPage() {
  return <InventoryApp />;
}
