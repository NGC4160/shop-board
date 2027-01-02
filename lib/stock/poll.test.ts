import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fakePollEnv } from "../testing/fakes.ts";
import { startQueueRetry } from "./offline-queue.ts";
import { createStockPoller, PING_BODY, PING_URL, STOCK_POLL_URL } from "./poll.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function setup() {
  const clock = fakePollEnv();
  const server = { revision: 5, mode: "ok" as "ok" | "down" | "error" | "signed-out", urls: [] as string[] };
  const fetcher = async (url: string, init: RequestInit) => {
    server.urls.push(url);
    if (server.mode === "down") throw new TypeError("Failed to fetch");
    if (url === PING_URL) return new Response(`${PING_BODY}\n`);
    if (server.mode === "error") return Response.json({ ok: false }, { status: 502 });
    if (server.mode === "signed-out") return Response.json({ ok: false }, { status: 401 });
    const etag = `"stock-${server.revision}"`;
    if (new Headers(init.headers).get("if-none-match") === etag) return new Response(null, { status: 304 });
    return Response.json({ ok: true, revision: server.revision }, { headers: { ETag: etag } });
  };
  const poller = createStockPoller({ fetcher, env: clock.env });
  const screen = (revision: number | null = 5) => {
    const state = { revision, refreshes: 0 };
    const stop = poller.watch({
      revision: () => state.revision,
      refresh: () => {
        state.refreshes += 1;
        state.revision = server.revision;
      },
    });
    return Object.assign(state, { stop });
  };
  return { clock, server, poller, screen };
}

describe("stock poller", () => {
  it("makes one request a minute for a screen and its offline banner", async () => {
    const { clock, server, poller, screen } = setup();
    screen();
    screen();
    poller.onStatus(() => undefined);
    await clock.advance(MINUTE - 1);
    assert.equal(server.urls.length, 0);
    await clock.advance(1);
    assert.deepEqual(server.urls, [STOCK_POLL_URL]);
    await clock.advance(HOUR - MINUTE);
    assert.equal(server.urls.length, 60);
  });

  it("refreshes only when the revision moved forward", async () => {
    const { clock, server, screen } = setup();
    const view = screen(5);
    await clock.advance(MINUTE);
    assert.equal(view.refreshes, 0);
    server.revision = 4;
    await clock.advance(MINUTE);
    assert.equal(view.refreshes, 0);
    server.revision = 6;
    await clock.advance(MINUTE);
    assert.equal(view.refreshes, 1);
  });

  it("loads a screen whose first load failed", async () => {
    const { clock, screen } = setup();
    const view = screen(null);
    await clock.advance(MINUTE);
    assert.equal(view.revision, 5);
  });

  it("is silent while the tab is hidden", async () => {
    const { clock, server, poller, screen } = setup();
    screen();
    poller.onStatus(() => undefined);
    await clock.setVisible(false);
    await clock.advance(8 * HOUR);
    assert.equal(server.urls.length, 0);
    assert.equal(clock.pending(), 0);
  });

  it("shows the banner and stops while offline", async () => {
    const { clock, server, poller, screen } = setup();
    screen();
    const seen: boolean[] = [];
    poller.onStatus((offline) => seen.push(offline));
    await clock.setOnline(false);
    await clock.advance(HOUR);
    assert.equal(server.urls.length, 0);
    await clock.setOnline(true);
    assert.deepEqual(seen, [true, false]);
  });

  it("backs off on errors and clears the banner on recovery", async () => {
    const { clock, server, poller, screen } = setup();
    screen();
    server.mode = "error";
    await clock.advance(HOUR);
    assert.equal(poller.isOffline(), true);
    assert.ok(server.urls.length <= 7, `${server.urls.length} calls in an hour of errors`);
    server.mode = "ok";
    await clock.advance(15 * MINUTE);
    assert.equal(poller.isOffline(), false);
  });

  it("treats a network failure as offline and a 401 as reachable", async () => {
    const { clock, server, poller, screen } = setup();
    screen();
    server.mode = "down";
    await clock.advance(MINUTE);
    assert.equal(poller.isOffline(), true);
    server.mode = "signed-out";
    await clock.advance(2 * MINUTE);
    assert.equal(poller.isOffline(), false);
  });

  it("uses only the static ping on screens with no stock data", async () => {
    const { clock, server, poller } = setup();
    poller.onStatus(() => undefined);
    await clock.advance(3 * MINUTE);
    assert.deepEqual(server.urls, [PING_URL, PING_URL, PING_URL]);
    assert.equal(readFileSync(path.join(process.cwd(), "public", PING_URL), "utf8").trim(), PING_BODY);
  });

  it("stops when the last screen closes", async () => {
    const { clock, server, screen } = setup();
    screen().stop();
    await clock.advance(HOUR);
    assert.equal(server.urls.length, 0);
    assert.equal(clock.listeners(), 0);
  });
});

describe("waiting save retries", () => {
  it("waits 30 seconds, backs off, pauses when hidden, and sends on reconnect", async () => {
    const clock = fakePollEnv();
    let calls = 0;
    startQueueRetry(async () => (calls++, false), { env: clock.env });
    await clock.advance(29_999);
    assert.equal(calls, 0);
    await clock.advance(1);
    assert.equal(calls, 1);
    await clock.advance(MINUTE - 1);
    assert.equal(calls, 1);
    await clock.advance(1);
    assert.equal(calls, 2);
    await clock.setVisible(false);
    await clock.advance(HOUR);
    assert.equal(calls, 2);
    await clock.setOnline(false);
    await clock.setVisible(true);
    await clock.advance(HOUR);
    assert.equal(calls, 2);
    await clock.setOnline(true);
    await clock.advance(0);
    assert.equal(calls, 3);
  });
});
