export default function StockOfflinePage() {
  return (
    <main
      style={{
        display: "grid",
        gap: 16,
        color: "#14245c",
        fontFamily: '"Open Sans", "Segoe UI", sans-serif',
        fontSize: "1.125rem",
        lineHeight: 1.5,
      }}
    >
      <div style={{ margin: "0 -16px", padding: 16, background: "#14245c", color: "#fff" }}>
        <p style={{ margin: 0, color: "#8cf675", fontSize: "0.875rem", letterSpacing: "0.14em", textTransform: "uppercase" }}>
          NGC Stock
        </p>
        <h1 style={{ margin: "4px 0 0", fontSize: "2rem", lineHeight: 1.1, color: "#fff" }}>No signal</h1>
      </div>
      <div style={{ border: "2px solid #9a3412", background: "#ffedd5", color: "#9a3412", borderRadius: 12, padding: 16 }}>
        <p style={{ margin: "0 0 12px" }}>
          Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.
        </p>
        <p id="stock-waiting" style={{ margin: 0, fontWeight: 700, fontSize: "1.25rem" }}>
          Checking waiting saves…
        </p>
      </div>
      <a
        href="/stock"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 48,
          borderRadius: 8,
          background: "#8cf675",
          color: "#14245c",
          fontWeight: 700,
          textDecoration: "none",
        }}
      >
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
