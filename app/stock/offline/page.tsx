import Image from "next/image";
import { Notice, StockFooter } from "@/components/stock/stock-ui";
import { STOCK_APP_NAME } from "@/lib/stock/display";
import { OFFLINE_PING_SCRIPT } from "@/lib/stock/offline-ping";

export default function StockOfflinePage() {
  return (
    <div className="stock-shell">
      <header className="stock-header">
        <div className="stock-frame stock-header-inner">
          <Image src="/brand/logo-white-transparent.png" alt="Neighborhood Golf Carts" width={48} height={48} className="stock-logo" priority />
          <div className="stock-header-text">
            <p className="stock-eyebrow">{STOCK_APP_NAME}</p>
            <h1 className="stock-title">No signal</h1>
          </div>
        </div>
      </header>
      <div className="stock-frame stock-body">
        <main className="stock-main">
          <Notice tone="err" role="status">
            <p>{STOCK_APP_NAME} cannot load right now. Your waiting saves stay on this device and send when the signal returns.</p>
          </Notice>
          <div className="stock-card stock-card-focus stock-form stock-stack">
            <h2 className="stock-h2">Waiting for signal</h2>
            <p id="stock-waiting" className="stock-chip stock-chip-warn" suppressHydrationWarning>
              Checking waiting saves…
            </p>
            <p className="stock-intro">This page goes back by itself when the signal returns.</p>
            <a href="/stock" className="stock-btn stock-btn-primary stock-btn-lg">
              Try again
            </a>
          </div>
        </main>
        <StockFooter />
          <script
            dangerouslySetInnerHTML={{
              __html: `
                (function () {
                  var back = "/stock";
                  try {
                    var saved = sessionStorage.getItem("ngc-stock-back");
                    if (saved && saved.indexOf("/stock") === 0 && saved.indexOf("/stock/offline") !== 0) back = saved;
                  } catch (e) {}
                  function count() {
                    try {
                      var rows = JSON.parse(localStorage.getItem("ngc-stock-waiting") || "[]");
                      return Array.isArray(rows) ? rows.length : 0;
                    } catch (e) { return 0; }
                  }
                  function show() {
                    var n = count();
                    var el = document.getElementById("stock-waiting");
                    if (!el) return;
                    el.textContent = n === 1 ? "1 save waiting to send" : n + " saves waiting to send";
                    el.className = "stock-chip " + (n === 0 ? "stock-chip-ok" : "stock-chip-warn");
                  }
${OFFLINE_PING_SCRIPT}            })();
              `,
            }}
          />
      </div>
    </div>
  );
}
