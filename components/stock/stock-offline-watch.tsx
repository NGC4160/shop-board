"use client";

import { useEffect, useSyncExternalStore } from "react";
import { stockPoller } from "@/components/stock/stock-poller";

export function StockOfflineWatch() {
  const offline = useSyncExternalStore(stockPoller.onStatus, stockPoller.isOffline, () => false);

  useEffect(() => {
    if (location.pathname.startsWith("/stock") && !location.pathname.startsWith("/stock/offline")) {
      sessionStorage.setItem("ngc-stock-back", location.pathname + location.search);
    }
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/stock-sw.js", { scope: "/stock" });
    }
  }, []);

  if (!offline) return null;
  return (
    <p className="stock-offline-banner stock-error rounded-md p-3 text-base">
      No signal. You can keep working. Waiting saves stay on this device and send when the signal returns.
    </p>
  );
}
