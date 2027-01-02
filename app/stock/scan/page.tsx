import { Suspense } from "react";
import { StockScan } from "@/components/stock/stock-scan";
import { Loading } from "@/components/stock/stock-ui";

export default function ScanPage() {
  return (
    <Suspense
      fallback={
        <div className="stock-frame stock-body">
          <Loading label="Opening the camera…" rows={1} />
        </div>
      }
    >
      <StockScan />
    </Suspense>
  );
}
