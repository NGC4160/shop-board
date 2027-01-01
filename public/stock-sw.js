const CACHE = "ngc-stock-offline-v2";

function offlineHtml(back) {
  const safeBack = back && back.startsWith("/stock") ? back : "/stock";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>No signal</title>
  <style>
    body { margin: 0; padding: 16px; color: #14245c; font-family: sans-serif; background: #f4f7fb; }
    h1 { font-size: 2rem; margin: 0 0 12px; }
    p { font-size: 1.125rem; line-height: 1.5; }
    a { color: #14245c; font-weight: 700; }
  </style>
</head>
<body>
  <h1>No signal</h1>
  <p>Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.</p>
  <p id="stock-waiting"><strong>Checking waiting saves…</strong></p>
  <p><a href="${safeBack}">Try again</a></p>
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
