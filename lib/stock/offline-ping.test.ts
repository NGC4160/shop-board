import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";
import { fakePollEnv } from "../testing/fakes.ts";
import { OFFLINE_PING_SCRIPT } from "./offline-ping.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function workerScript(): string {
  const context = vm.createContext({ self: { addEventListener() {} }, URL });
  vm.runInContext(readFileSync(path.join(process.cwd(), "public/stock-sw.js"), "utf8"), context);
  const html = context.offlineHtml("/stock/parts") as string;
  return /<script>([\s\S]*)<\/script>/.exec(html)![1];
}

function open(script: string, start: { visible?: boolean; online?: boolean } = {}) {
  const clock = fakePollEnv(start);
  const page = { urls: [] as string[], went: [] as string[], answer: null as string | null };
  const handlers = new Map<string, () => void>();
  const addEventListener = (name: string, run: () => void) => void handlers.set(name, run);
  const context = vm.createContext({
    back: "/stock/parts",
    show() {},
    Date: { now: clock.env.now },
    setTimeout: clock.env.setTimer,
    clearTimeout: clock.env.clearTimer,
    document: {
      get visibilityState() {
        return clock.env.isVisible() ? "visible" : "hidden";
      },
      getElementById: () => ({}),
      addEventListener,
    },
    navigator: {
      get onLine() {
        return clock.env.isOnline();
      },
    },
    window: { addEventListener },
    localStorage: { getItem: () => "[]" },
    location: { replace: (url: string) => page.went.push(url) },
    fetch: async (url: string) => {
      page.urls.push(url);
      if (page.answer == null) throw new TypeError("Failed to fetch");
      return new Response(page.answer);
    },
  });
  clock.env.subscribe((event) => handlers.get(event === "visibility" ? "visibilitychange" : event)?.());
  vm.runInContext(script, context);
  return { clock, page };
}

for (const [name, script] of [
  ["offline page", OFFLINE_PING_SCRIPT],
  ["service worker page", workerScript()],
] as const) {
  describe(`${name} ping`, () => {
    it("checks only the static file and backs off from 30 seconds", async () => {
      const { clock, page } = open(script);
      await clock.advance(0);
      assert.deepEqual(page.urls, ["/ping.txt"]);
      await clock.advance(29_999);
      assert.equal(page.urls.length, 1);
      await clock.advance(1);
      assert.equal(page.urls.length, 2);
      await clock.advance(MINUTE - 1);
      assert.equal(page.urls.length, 2);
      await clock.advance(1);
      assert.equal(page.urls.length, 3);
      await clock.advance(HOUR);
      assert.ok(page.urls.length <= 10);
      assert.ok(page.urls.every((url) => url === "/ping.txt"));
    });

    it("is silent while hidden", async () => {
      const { clock, page } = open(script, { visible: false });
      await clock.advance(HOUR);
      assert.equal(page.urls.length, 0);
      assert.equal(clock.pending(), 0);
      await clock.setVisible(true);
      await clock.advance(0);
      assert.equal(page.urls.length, 1);
      await clock.setVisible(false);
      assert.equal(clock.pending(), 0);
    });

    it("waits offline and returns once the signal is back", async () => {
      const { clock, page } = open(script, { online: false });
      await clock.advance(HOUR);
      assert.equal(page.urls.length, 0);
      page.answer = "ngc-ok\n";
      await clock.setOnline(true);
      await clock.advance(0);
      assert.deepEqual(page.went, ["/stock/parts"]);
      assert.equal(clock.pending(), 0);
    });

    it("ignores a Wi-Fi sign-in page", async () => {
      const { clock, page } = open(script);
      page.answer = "<html>Sign in to Wi-Fi</html>";
      await clock.advance(0);
      assert.deepEqual(page.went, []);
    });
  });
}

it("ships the same ping script in both places", () => {
  const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
  assert.ok(lines(workerScript()).includes(lines(OFFLINE_PING_SCRIPT)));
});
