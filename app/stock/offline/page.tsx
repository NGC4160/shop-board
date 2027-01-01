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
              function count() {
                try {
                  var rows = JSON.parse(localStorage.getItem("ngc-stock-waiting") || "[]");
                  return Array.isArray(rows) ? rows.length : 0;
                } catch (e) { return 0; }
              }
              function show() {
                var n = count();
                var el = document.getElementById("stock-waiting");
                if (el) el.textContent = n === 1 ? "1 waiting to send" : n + " waiting to send";
              }
              function back() { location.replace("/stock"); }
              show();
              window.addEventListener("online", back);
              if (navigator.onLine) back();
            })();
          `,
        }}
      />
    </main>
  );
}
