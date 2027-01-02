"use client";

import { ErrorNotice, StockFooter } from "@/components/stock/stock-ui";
import { STOCK_APP_NAME } from "@/lib/stock/display";

export default function StockError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="stock-shell">
      <header className="stock-header">
        <div className="stock-frame stock-header-inner">
          <div className="stock-header-text">
            <p className="stock-eyebrow">{STOCK_APP_NAME}</p>
            <h1 className="stock-title">Something went wrong</h1>
          </div>
        </div>
      </header>
      <div className="stock-frame stock-body">
        <main className="stock-main">
          <ErrorNotice onRetry={() => retry()}>This screen could not open. Waiting saves stay on this device.</ErrorNotice>
          <a href="/stock" className="stock-link">
            Back to home
          </a>
        </main>
        <StockFooter />
      </div>
    </div>
  );
}
