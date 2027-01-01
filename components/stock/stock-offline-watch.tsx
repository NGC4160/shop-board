"use client";

import { useEffect, useState } from "react";

export function StockOfflineWatch() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/stock-sw.js", { scope: "/stock" });
    }
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline) return null;
  return (
    <p className="stock-offline-banner stock-error rounded-md p-3 text-base">
      No signal. You can keep working. Waiting saves stay on this device and send when the signal returns.
    </p>
  );
}
