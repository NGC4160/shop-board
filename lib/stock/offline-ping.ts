/**
 * Inline script for the No signal page. It checks the static /ping.txt file,
 * waits while the tab is hidden or offline, and backs off from 30 seconds to
 * 15 minutes. Expects `back` and `show()` in scope. public/stock-sw.js carries
 * the same lines; lib/stock/offline-ping.test.ts keeps the two in step.
 */
export const OFFLINE_PING_SCRIPT = `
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
`;
