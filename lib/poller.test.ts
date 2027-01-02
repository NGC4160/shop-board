import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  BOARD_POLL_INTERVAL_MS,
  browserPollEnv,
  HCP_SYNC_CHECK_INTERVAL_MS,
  MAX_POLL_BACKOFF_MS,
  MIN_POLL_INTERVAL_MS,
  pollDelayMs,
  retryAfter,
  startPoller,
  STOCK_POLL_INTERVAL_MS,
  STOCK_RETRY_INTERVAL_MS,
  THREAD_POLL_INTERVAL_MS,
  type PollResult,
} from "./poller.ts";
import { fakePollEnv } from "./testing/fakes.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

function counter(result: () => PollResult | Promise<PollResult> = () => true) {
  const state = { calls: 0, run: async () => (state.calls++, result()) };
  return state;
}

describe("poll intervals", () => {
  it("keeps every interval at 30 seconds or slower", () => {
    for (const ms of [STOCK_POLL_INTERVAL_MS, STOCK_RETRY_INTERVAL_MS, THREAD_POLL_INTERVAL_MS, BOARD_POLL_INTERVAL_MS, HCP_SYNC_CHECK_INTERVAL_MS]) {
      assert.ok(ms >= 30 * SECOND, `${ms}ms is too fast`);
    }
    assert.equal(STOCK_POLL_INTERVAL_MS, 60 * SECOND);
    assert.equal(THREAD_POLL_INTERVAL_MS, 30 * SECOND);
  });

  it("runs once per interval", async () => {
    const clock = fakePollEnv();
    const job = counter();
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    await clock.advance(MINUTE - 1);
    assert.equal(job.calls, 0);
    await clock.advance(1);
    assert.equal(job.calls, 1);
    await clock.advance(HOUR - MINUTE);
    assert.equal(job.calls, 60);
  });

  it("refuses to poll faster than 30 seconds", async () => {
    const clock = fakePollEnv();
    const job = counter();
    startPoller({ intervalMs: 1500, run: job.run, env: clock.env });
    await clock.advance(MIN_POLL_INTERVAL_MS - 1);
    assert.equal(job.calls, 0);
    await clock.advance(HOUR - MIN_POLL_INTERVAL_MS + 1);
    assert.equal(job.calls, 120);
  });

  it("never overlaps a slow request", async () => {
    const clock = fakePollEnv();
    let release = () => {};
    const job = counter(() => new Promise<void>((resolve) => (release = resolve)));
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    await clock.advance(5 * MINUTE);
    assert.equal(job.calls, 1);
    release();
    await clock.advance(0);
    assert.equal(job.calls, 2);
  });
});

describe("hidden tabs and offline", () => {
  it("holds no timer and makes no calls while hidden", async () => {
    const clock = fakePollEnv();
    const job = counter();
    const poller = startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    assert.equal(poller.isScheduled(), true);
    await clock.setVisible(false);
    assert.equal(poller.isScheduled(), false);
    assert.equal(clock.pending(), 0);
    await clock.advance(HOUR);
    assert.equal(job.calls, 0);
    await clock.setVisible(true);
    await clock.advance(0);
    assert.equal(job.calls, 1);
  });

  it("does not start in a tab opened in the background", async () => {
    const clock = fakePollEnv({ visible: false });
    const job = counter();
    startPoller({ intervalMs: MINUTE, run: job.run, immediate: true, env: clock.env });
    await clock.advance(HOUR);
    assert.equal(job.calls, 0);
    assert.equal(clock.pending(), 0);
  });

  it("does not reschedule when the tab hides during a request", async () => {
    const clock = fakePollEnv();
    let release = () => {};
    const job = counter(() => new Promise<void>((resolve) => (release = resolve)));
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    await clock.advance(MINUTE);
    await clock.setVisible(false);
    release();
    await clock.settle();
    assert.equal(clock.pending(), 0);
  });

  it("adds no calls when someone flips between tabs", async () => {
    const clock = fakePollEnv();
    const job = counter();
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    for (let i = 0; i < 100; i += 1) {
      await clock.setVisible(false);
      await clock.setVisible(true);
      await clock.advance(500);
    }
    assert.equal(job.calls, 0);
  });

  it("stops while offline and resumes when back online", async () => {
    const clock = fakePollEnv();
    const job = counter();
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    await clock.setOnline(false);
    assert.equal(clock.pending(), 0);
    await clock.advance(HOUR);
    assert.equal(job.calls, 0);
    await clock.setOnline(true);
    await clock.advance(0);
    assert.equal(job.calls, 1);
  });

  it("stays stopped after reconnecting in a hidden tab", async () => {
    const clock = fakePollEnv({ visible: false, online: false });
    const job = counter();
    startPoller({ intervalMs: MINUTE, run: job.run, runOnReconnect: true, env: clock.env });
    await clock.setOnline(true);
    await clock.advance(HOUR);
    assert.equal(job.calls, 0);
  });

  it("reads the Page Visibility API and navigator.onLine in the browser", async () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
    const win = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
    const nav = { onLine: true };
    const globals = globalThis as Record<string, unknown>;
    const saved = ["document", "window", "navigator"].map((key) => [key, Object.getOwnPropertyDescriptor(globals, key)] as const);
    const define = (key: string, value: unknown) => Object.defineProperty(globals, key, { value, configurable: true, writable: true });
    define("document", doc);
    define("window", win);
    define("navigator", nav);
    try {
      const env = browserPollEnv();
      const seen: string[] = [];
      const stop = env.subscribe((event) => seen.push(event));
      assert.equal(env.isVisible(), true);
      doc.visibilityState = "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
      assert.equal(env.isVisible(), false);
      nav.onLine = false;
      win.dispatchEvent(new Event("offline"));
      assert.equal(env.isOnline(), false);
      win.dispatchEvent(new Event("online"));
      stop();
      doc.dispatchEvent(new Event("visibilitychange"));
      assert.deepEqual(seen, ["visibility", "offline", "online"]);
    } finally {
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globals, key, descriptor);
        else delete globals[key];
      }
    }
  });
});

describe("backoff", () => {
  it("doubles the wait after each error up to 15 minutes", async () => {
    const clock = fakePollEnv();
    const at: number[] = [];
    const start = clock.env.now();
    startPoller({
      intervalMs: MINUTE,
      env: clock.env,
      run: () => {
        at.push((clock.env.now() - start) / MINUTE);
        if (at.length % 2) throw new Error("offline");
        return false;
      },
    });
    await clock.advance(46 * MINUTE);
    assert.deepEqual(at, [1, 3, 7, 15, 30, 45]);
    assert.equal(pollDelayMs(MINUTE, 50), MAX_POLL_BACKOFF_MS);
  });

  it("returns to the normal interval after a success", async () => {
    const clock = fakePollEnv();
    let ok = false;
    const job = counter(() => ok);
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    await clock.advance(MINUTE);
    ok = true;
    await clock.advance(2 * MINUTE);
    assert.equal(job.calls, 2);
    await clock.advance(MINUTE);
    assert.equal(job.calls, 3);
  });

  it("honors Retry-After", async () => {
    const clock = fakePollEnv();
    const job = counter(() => retryAfter(new Response(null, { status: 502, headers: { "Retry-After": "300" } })));
    startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    await clock.advance(5 * MINUTE);
    assert.equal(job.calls, 1);
    await clock.advance(MINUTE);
    assert.equal(job.calls, 2);
  });

  it("cleans up on stop", async () => {
    const clock = fakePollEnv();
    const job = counter();
    const poller = startPoller({ intervalMs: MINUTE, run: job.run, env: clock.env });
    poller.stop();
    await clock.advance(HOUR);
    assert.equal(job.calls, 0);
    assert.equal(clock.pending(), 0);
    assert.equal(clock.listeners(), 0);
  });
});

describe("no other polling loops", () => {
  const root = process.cwd();
  const files = ["app", "components", "lib", "public"].flatMap((dir) =>
    (readdirSync(path.join(root, dir), { recursive: true }) as string[])
      .filter((file) => /\.(tsx?|js)$/.test(file) && !file.endsWith(".test.ts"))
      .map((file) => path.join(dir, file)),
  );

  it("only uses setInterval for on-screen clocks", () => {
    const loops = files.flatMap((file) =>
      readFileSync(path.join(root, file), "utf8")
        .split("\n")
        .filter((line) => line.includes("setInterval("))
        .filter((line) => !line.includes("setNow(Date.now())"))
        .map((line) => `${file}: ${line.trim()}`),
    );
    assert.deepEqual(loops, []);
  });
});
