import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import * as threadApi from "../app/api/manager/threads/[threadId]/route.ts";
import * as itemApi from "../app/api/stock/items/[id]/route.ts";
import * as receiveApi from "../app/api/stock/items/[id]/receive/route.ts";
import * as stockApi from "../app/api/stock/route.ts";
import { setBlobClientForTests } from "./blob-store.ts";
import { createDocCache, etagMatches } from "./doc-cache.ts";
import { sampleThreadDocument } from "./manager/sample-threads.ts";
import { readCachedThreadDocument, resetThreadStoreForTests, THREAD_CACHE_TTL_MS, updateThreadDocument } from "./manager/thread-store.ts";
import { sampleStockDocument } from "./stock/sample.ts";
import { readCachedStockDocument, readStockDocument, resetStockStoreForTests, STOCK_CACHE_TTL_MS } from "./stock/store.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "./tech/session.ts";
import { fakeBlob, useEnv } from "./testing/fakes.ts";

const STOCK = "ngc-stock-catalog.json";
const THREADS = "ngc-manager-threads.json";
const stockDoc = (revision: number) => ({ ...sampleStockDocument(1_800_000_000_000), revision });
const ctx = { params: Promise.resolve({ id: "sample-fuse-10a" }) };

function request(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; cookie?: string } = {}) {
  const session = `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession("ryan-white"))}`;
  return new Request(`http://localhost${url}`, {
    method: init.method ?? "GET",
    headers: { cookie: init.cookie ? `${session}; ${init.cookie}` : session, "content-type": "application/json", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

describe("server cache for polls", () => {
  let blob: ReturnType<typeof fakeBlob>;
  let restore = () => {};
  let now = 0;

  beforeEach(() => {
    restore = useEnv({ VERCEL: "1", VERCEL_ENV: "production", BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_Live_x", TECH_APP_SESSION_SECRET: "s" });
    blob = fakeBlob();
    blob.seed(STOCK, stockDoc(10));
    blob.seed(THREADS, { ...sampleThreadDocument(), revision: 3 });
    setBlobClientForTests(blob.client);
    resetStockStoreForTests();
    resetThreadStoreForTests();
    now = 1_800_000_000_000;
    mock.method(Date, "now", () => now);
    mock.method(console, "error", () => undefined);
  });
  afterEach(() => {
    mock.restoreAll();
    setBlobClientForTests(null);
    restore();
  });

  it("shares one Blob read across many polls inside the TTL", async () => {
    const responses = await Promise.all(Array.from({ length: 20 }, () => stockApi.GET(request("/api/stock?poll=1"))));
    for (const response of responses) assert.equal((await response.json()).revision, 10);
    await itemApi.GET(request("/api/stock/items/sample-fuse-10a"), ctx);
    await stockApi.GET(request("/api/stock?kind=all&summary=1"));
    assert.equal(blob.reads().length, 1);
    assert.equal(blob.originReads().length, 0);
  });

  it("refreshes through the CDN with the last ETag after the TTL", async () => {
    await readCachedStockDocument();
    now += STOCK_CACHE_TTL_MS;
    assert.equal((await readCachedStockDocument()).revision, 10);
    assert.equal(blob.reads().length, 2);
    assert.equal(blob.reads()[1].useCache, true);
    assert.ok(blob.reads()[1].ifNoneMatch);
  });

  it("answers 304 when the browser has the current revision", async () => {
    const first = await stockApi.GET(request("/api/stock?poll=1"));
    const etag = first.headers.get("etag")!;
    const second = await stockApi.GET(request("/api/stock?poll=1", { headers: { "if-none-match": etag } }));
    assert.equal(second.status, 304);
    assert.equal(await second.text(), "");
    assert.ok(etagMatches(`W/${etag}`, etag));
    assert.ok(!etagMatches('"stock-9"', etag));
  });

  it("returns the home summary in the same response", async () => {
    const body = await (await stockApi.GET(request("/api/stock?kind=all&summary=1"))).json();
    assert.equal(typeof body.summary.lowCount, "number");
    assert.deepEqual([body.summary.lowParts, body.summary.lowSupplies, body.summary.lowCount], [2, 1, 3]);
    assert.equal(body.summary.countProgress, null);
  });

  it("never reads Blob for the old 2-second poll", async () => {
    const response = await stockApi.GET(request("/api/stock?revisionOnly=1"));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).revision, undefined);
    assert.equal(blob.calls.length, 0);
  });

  it("writes against origin storage and serves the result right away", async () => {
    await readCachedStockDocument();
    blob.freezeCdn(STOCK);
    blob.seed(STOCK, stockDoc(11));
    const saved = await receiveApi.POST(
      request("/api/stock/items/sample-fuse-10a/receive", { method: "POST", body: { qty: 1 }, headers: { "idempotency-key": "a" } }),
      ctx,
    );
    assert.equal(saved.status, 200);
    assert.equal(blob.originReads().length, 1);
    assert.equal(blob.json(STOCK).revision, 12);
    assert.equal((await readCachedStockDocument()).revision, 12);
    // The CDN still has revision 10. This instance keeps its newer copy.
    now += STOCK_CACHE_TTL_MS;
    assert.equal((await readCachedStockDocument()).revision, 12);
  });

  it("reads past a stale cache on another instance after this browser saved", async () => {
    const saved = await receiveApi.POST(
      request("/api/stock/items/sample-fuse-10a/receive", { method: "POST", body: { qty: 1 }, headers: { "idempotency-key": "b" } }),
      ctx,
    );
    const cookie = saved.headers.get("set-cookie")!.split(";")[0];
    assert.equal(cookie, "ngc_stock_rev=11");
    const written = blob.json(STOCK);
    resetStockStoreForTests();
    blob.seed(STOCK, stockDoc(10));
    blob.freezeCdn(STOCK);
    blob.seed(STOCK, written);
    assert.equal((await readCachedStockDocument()).revision, 10);
    const item = await itemApi.GET(request("/api/stock/items/sample-fuse-10a", { cookie }), ctx);
    assert.equal((await item.json()).revision, 11);
  });

  it("asks origin only once per TTL for a revision that does not exist", async () => {
    for (let i = 0; i < 5; i += 1) await readCachedStockDocument(999 + i);
    assert.equal(blob.originReads().length, 1);
  });

  it("confirms a missing document with origin storage", async () => {
    process.env.STOCK_BLOB_PATH = "ngc-stock-empty.json";
    assert.equal((await readCachedStockDocument()).revision, 0);
    assert.deepEqual(blob.reads().map((call) => call.useCache), [true, false]);
    assert.equal(blob.writes().length, 0);
  });

  it("stops calling Blob for a while after an error", async () => {
    blob.fail(true);
    const failed = await stockApi.GET(request("/api/stock?poll=1"));
    assert.equal(failed.status, 502);
    assert.equal(failed.headers.get("retry-after"), "15");
    for (let i = 0; i < 10; i += 1) await assert.rejects(readCachedStockDocument());
    assert.equal(blob.reads().length, 1);
    now += 15_000;
    await assert.rejects(readCachedStockDocument());
    now += 15_000;
    await assert.rejects(readCachedStockDocument());
    assert.equal(blob.reads().length, 2);
    blob.fail(false);
    now += 15_000;
    assert.equal((await readCachedStockDocument()).revision, 10);
    assert.equal((await readStockDocument()).revision, 10);
  });

  it("does not let a slow read replace a newer write", async () => {
    const cache = createDocCache<{ revision: number }>({
      pathname: () => STOCK,
      ttlMs: 1000,
      parse: (raw) => raw as { revision: number },
      version: (doc) => doc.revision,
      missing: async () => ({ revision: 0 }),
    });
    const pending = cache.read();
    cache.written({ revision: 50 });
    assert.equal((await pending).revision, 50);
  });

  it("caches chat polls and answers 304", async () => {
    const threadId = "sample-thread-job-173901";
    const poll = (headers: Record<string, string> = {}) =>
      threadApi.GET(request(`/api/manager/threads/${threadId}?poll=1`, { headers }), { params: Promise.resolve({ threadId }) });
    const first = await poll();
    const etag = first.headers.get("etag")!;
    for (let i = 0; i < 10; i += 1) assert.equal((await poll({ "if-none-match": etag })).status, 304);
    assert.equal(blob.reads().length, 1);

    const updated = await updateThreadDocument((doc) => doc);
    assert.ok(updated.ok);
    assert.equal(blob.json(THREADS).revision, 4);
    assert.equal((await (await poll({ "if-none-match": etag })).json()).revision, 4);
    now += THREAD_CACHE_TTL_MS;
    assert.equal((await readCachedThreadDocument()).revision, 4);
  });
});
