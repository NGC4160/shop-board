const CACHE = "ngc-stock-offline-v3";

function offlineHtml(back) {
  const safeBack = back && back.startsWith("/stock") ? back : "/stock";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>No signal</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      background: #f4f7fb;
      color: #14245c;
      font-family: "Open Sans", "Segoe UI", sans-serif;
      font-size: 1.125rem;
      line-height: 1.5;
    }
    .wrap { max-width: 40rem; margin: 0 auto; padding: 0 16px 40px; }
    header {
      margin: 0 -16px 16px;
      padding: 16px;
      background: #14245c;
      color: #fff;
    }
    .kicker {
      margin: 0;
      color: #8cf675;
      font-size: 0.875rem;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    h1 { margin: 4px 0 0; font-size: 2rem; line-height: 1.1; color: #fff; }
    .card {
      border: 2px solid #9a3412;
      background: #ffedd5;
      color: #9a3412;
      border-radius: 12px;
      padding: 16px;
    }
    .card p { margin: 0 0 12px; }
    .card p:last-child { margin: 0; }
    #stock-waiting { font-weight: 700; font-size: 1.25rem; }
    a.try {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 48px;
      margin-top: 16px;
      border-radius: 8px;
      background: #8cf675;
      color: #14245c;
      font-weight: 700;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <p class="kicker">NGC Stock</p>
      <h1>No signal</h1>
    </header>
    <div class="card">
      <p>Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.</p>
      <p id="stock-waiting">Checking waiting saves…</p>
    </div>
    <a class="try" href="${safeBack}">Try again</a>
  </div>
  <script>
    (function () {
      var back = ${JSON.stringify(safeBack)};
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
