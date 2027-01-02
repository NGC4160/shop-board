"use client";

import { useEffect, useSyncExternalStore } from "react";
import { stockPoller } from "@/components/stock/stock-poller";
import { Notice } from "@/components/stock/stock-ui";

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
    <Notice tone="err" role="status">
      <p>No signal. You can keep working. Waiting saves stay on this device and send when the signal returns.</p>
    </Notice>
  );
}
