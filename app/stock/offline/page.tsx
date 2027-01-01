export default function StockOfflinePage() {
  return (
    <main className="grid gap-3" style={{ color: "#14245c", fontFamily: "sans-serif", padding: 16 }}>
      <h1 className="text-3xl">No signal</h1>
      <p>Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.</p>
      <p id="stock-waiting" className="font-semibold">
        Checking waiting saves…
      </p>
      <a href="/stock" className="stock-link">
        Try again
      </a>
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
                if (el) el.textContent = n === 1 ? "1 save waiting to send" : n + " saves waiting to send";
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
