"use client";

import { useEffect, useState } from "react";

export function StockOfflineWatch() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const remember = () => {
      if (!location.pathname.startsWith("/stock") || location.pathname.startsWith("/stock/offline")) return;
      sessionStorage.setItem("ngc-stock-back", location.pathname + location.search);
    };
    const check = async () => {
      remember();
      if (!navigator.onLine) {
        if (!cancelled) setOffline(true);
        return;
      }
      try {
        const response = await fetch("/api/stock?revisionOnly=1", { cache: "no-store" });
        if (!cancelled) setOffline(!(response.ok || response.status === 401));
      } catch {
        if (!cancelled) setOffline(true);
      }
    };
    void check();
    const onOffline = () => setOffline(true);
    const onOnline = () => void check();
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    const timer = window.setInterval(() => void check(), 2000);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/stock-sw.js", { scope: "/stock" });
    }
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  if (!offline) return null;
  return (
    <p className="stock-offline-banner stock-error rounded-md p-3 text-base">
      No signal. You can keep working. Waiting saves stay on this device and send when the signal returns.
    </p>
  );
}
