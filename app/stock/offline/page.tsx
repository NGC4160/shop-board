import Image from "next/image";

export default function StockOfflinePage() {
  return (
    <main className="flex flex-col gap-4">
      <header className="stock-header -mx-4 -mt-4 flex items-center gap-3 px-4 py-3">
        <Image
          src="/brand/logo-white-transparent.png"
          alt="Neighborhood Golf Carts"
          width={52}
          height={52}
          className="h-12 w-12 shrink-0 object-contain"
          priority
        />
        <div className="min-w-0">
          <p className="text-sm uppercase tracking-[0.14em]">NGC Stock</p>
          <h1 className="font-display text-2xl leading-tight text-white sm:text-3xl">No signal</h1>
        </div>
      </header>
      <p role="status" className="stock-offline-banner stock-error rounded-md p-3 text-base">
        Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.
      </p>
      <div className="stock-form flex flex-col gap-3 rounded-xl border-2 border-[#14245c] bg-white p-4">
        <h2 className="text-2xl">Waiting for signal</h2>
        <p id="stock-waiting" className="stock-chip stock-chip-low self-start" suppressHydrationWarning>
          Checking waiting saves…
        </p>
        <p className="text-base text-[#24366e]">This page goes back by itself when the signal returns.</p>
        <a href="/stock" className="stock-tap flex h-14 items-center justify-center rounded-md bg-[#8cf675] text-[#14245c]">
          Try again
        </a>
      </div>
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
                el.className = "stock-chip self-start " + (n === 0 ? "stock-chip-ok" : "stock-chip-low");
              }
              function go() { location.replace(back); }
              function ping() {
                fetch("/api/stock?revisionOnly=1", { cache: "no-store" }).then(function (res) {
                  if (res.ok || res.status === 401) go();
                }).catch(function () {});
              }
              show();
              window.addEventListener("online", go);
              setInterval(function () { show(); ping(); }, 2000);
              ping();
            })();
          `,
        }}
      />
    </main>
  );
}
