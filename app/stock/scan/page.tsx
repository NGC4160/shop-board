import { Suspense } from "react";
import { StockScan } from "@/components/stock/stock-scan";

export default function ScanPage() {
  return (
    <Suspense fallback={<p className="p-4">Opening the camera…</p>}>
      <StockScan />
    </Suspense>
  );
}
