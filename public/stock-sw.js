const CACHE = "ngc-stock-offline-v5";

// Everything on this page is inline, so it looks like the app with no network.
const LOGO = "data:image/png;base64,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";

const OFFLINE_CSS = `
*{box-sizing:border-box}
html,body{margin:0;background:#f4f7fb;color:#14245c}
body{min-height:100vh;font-family:"Open Sans","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:1.125rem;line-height:1.5;-webkit-font-smoothing:antialiased}
p,h1,h2{margin:0}
h1,h2{font-family:Saira,"Arial Narrow","Roboto Condensed","Segoe UI",Arial,sans-serif;font-weight:700;line-height:1.25}
.wrap{max-width:72rem;margin:0 auto}
header{display:flex;align-items:center;gap:12px;padding:12px 16px;background:#14245c;color:#fff}
header img{width:48px;height:48px;flex-shrink:0;object-fit:contain}
.kicker{font-size:.875rem;line-height:1.25rem;letter-spacing:.14em;text-transform:uppercase}
h1{font-size:1.5rem;color:#fff}
main{display:flex;flex-direction:column;gap:16px;padding:16px 16px 40px}
.banner{margin-top:12px;padding:12px;border:2px solid #9b1c1c;border-radius:6px;background:#fee2e2;color:#9b1c1c;font-size:1rem;line-height:1.5rem}
.card{display:flex;flex-direction:column;gap:12px;max-width:36rem;padding:16px;border:2px solid #14245c;border-radius:12px;background:#fff}
h2{font-size:1.5rem}
.muted{font-size:1rem;line-height:1.5rem;color:#24366e}
#stock-waiting{align-self:flex-start;display:inline-flex;align-items:center;min-height:2rem;padding:.2rem .8rem;border-radius:999px;background:#ffedd5;color:#9a3412;font-size:1rem;font-weight:700}
#stock-waiting.none{background:#dcfce7;color:#14532d}
.try{display:flex;align-items:center;justify-content:center;min-height:56px;margin-top:4px;border-radius:6px;background:#8cf675;color:#14245c;font-weight:700;letter-spacing:.02em;text-decoration:none}
.try:focus-visible{outline:3px solid #14245c;outline-offset:2px}
@media (min-width:640px){h1{font-size:1.875rem}}
@media (min-width:900px){.card{max-width:42rem}}
`;

function escapeHtml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function offlineHtml(back) {
  const safeBack = back && back.startsWith("/stock") ? back : "/stock";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#182B6D">
  <title>No signal</title>
  <style>${OFFLINE_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header>
      <img src="${LOGO}" alt="Neighborhood Golf Carts" width="48" height="48">
      <div>
        <p class="kicker">NGC Stock</p>
        <h1>No signal</h1>
      </div>
    </header>
    <main>
      <p class="banner" role="status">Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.</p>
      <section class="card">
        <h2>Waiting for signal</h2>
        <p id="stock-waiting">Checking waiting saves…</p>
        <p class="muted">This page goes back by itself when the signal returns.</p>
        <a class="try" href="${escapeHtml(safeBack)}">Try again</a>
      </section>
    </main>
  </div>
  <script>
    (function () {
      var back = ${JSON.stringify(safeBack).replace(/</g, "\\u003c")};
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
        el.className = n === 0 ? "none" : "";
      }
      var PING_MS = 30000;
      var PING_MAX_MS = 900000;
      var failures = 0;
      var timer = null;
      var busy = false;
      var done = false;
      var dueAt = 0;
      function active() { return !done && document.visibilityState === "visible" && navigator.onLine !== false; }
      function clear() { if (timer !== null) { clearTimeout(timer); timer = null; } }
      function schedule() {
        clear();
        if (!active() || busy) return;
        timer = setTimeout(ping, Math.max(0, dueAt - Date.now()));
      }
      function go() { done = true; clear(); location.replace(back); }
      function failed() {
        busy = false;
        failures += 1;
        dueAt = Date.now() + Math.min(PING_MAX_MS, PING_MS * Math.pow(2, Math.min(failures - 1, 10)));
        show();
        schedule();
      }
      function ping() {
        timer = null;
        if (!active() || busy) return;
        busy = true;
        fetch("/ping.txt", { cache: "no-store" }).then(function (res) {
          return res.ok ? res.text() : "";
        }).then(function (text) {
          if (String(text).trim() === "ngc-ok") go(); else failed();
        }).catch(failed);
      }
      show();
      window.addEventListener("online", function () { failures = 0; dueAt = 0; schedule(); });
      window.addEventListener("offline", clear);
      document.addEventListener("visibilitychange", function () { show(); schedule(); });
      schedule();
    })();
  </script>
</body>
</html>`;
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith("/stock")) return;
  event.respondWith(
    fetch(event.request).catch(() => {
      const back = url.pathname + url.search;
      return new Response(offlineHtml(back === "/stock/offline" ? "/stock" : back), {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    }),
  );
});
