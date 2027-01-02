import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import * as boardApi from "../../app/api/board/route.ts";
import * as inventoryApi from "../../app/api/inventory/route.ts";
import * as threadApi from "../../app/api/manager/threads/[threadId]/route.ts";
import * as partsApi from "../../app/api/parts/route.ts";
import * as receiveApi from "../../app/api/stock/items/[id]/receive/route.ts";
import * as stockApi from "../../app/api/stock/route.ts";
import * as bootstrapApi from "../../app/api/tech/bootstrap/route.ts";
import * as invitesApi from "../../app/api/tech/invites/route.ts";
import * as sessionApi from "../../app/api/tech/session/route.ts";
import { getBlob, getBlobText, putBlob, setBlobClientForTests, usesBlob, withWriteRetry, WRITE_ATTEMPTS, WriteConflictError } from "../blob-store.ts";
import { sampleThreadDocument } from "../manager/sample-threads.ts";
import { readCachedThreadDocument, readManagerPhoto, readThreadDocument, resetThreadStoreForTests, saveManagerPhoto, updateThreadDocument } from "../manager/thread-store.ts";
import { readSharedParts, resetSharedPartsDocumentCacheForTests } from "../parts-board-backend.ts";
import { parseSharedBoardDocument } from "../shared-board.ts";
import { readSharedBoard, resetSharedBoardDocumentCacheForTests, writeSharedBoardIfEmpty } from "../shared-board-backend.ts";
import { sampleStockDocument } from "../stock/sample.ts";
import { readCachedStockDocument, readStockDocument, resetStockStoreForTests, STOCK_CACHE_TTL_MS } from "../stock/store.ts";
import { resolveStorageMode, storageBackend } from "../storage-mode.ts";
import { consumeInvite, issueFirstAdminInvite, issueInvite } from "../tech/invites.ts";
import { listTechJobRecords, readTechJobRecord, readTechPhoto, saveTechPhoto, updateTechJobRecord } from "../tech/job-store.ts";
import { emptyJobRecord } from "../tech/phase2.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { addSignOff, readTraining } from "../tech/training-store.ts";
import { fakeBoardResponse, fakePartsResponse } from "../testing/fake-snapshots.ts";
import { FAKE_KEY, fakeJwt, fakeSupabase, LIVE_REF, liveEnv, migratedDb, migrationFiles, previewEnv, raceOnce, TEST_REF, type FakeSupabase } from "../testing/fake-supabase.ts";
import { fakeBlob, useEnv } from "../testing/fakes.ts";
import { DOC_KEYS, openTarget, storedDoc } from "./cli.ts";
import { createSupabaseStore, setSupabaseFetchForTests, type SupabaseStore } from "./client.ts";
import { stripResponseFields } from "./import.ts";

const AUTH = {
  TECH_APP_SESSION_SECRET: "test-session",
  TECH_APP_BOOTSTRAP_SECRET: "test-bootstrap",
  TECH_APP_EMAIL_RYAN_WHITE: "admin@example.test",
  PARTS_WRITE_TOKEN: "parts-secret",
};
const PARTS = DOC_KEYS.parts;
const partsDoc = () => stripResponseFields(fakePartsResponse()).doc as ReturnType<typeof fakePartsResponse>;
const boardDoc = () => stripResponseFields(fakeBoardResponse()).doc;

const cookieFor = (person: string) => `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(person))}`;

function request(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  return new Request(`http://localhost${url}`, {
    method: init.method ?? "GET",
    headers: { cookie: cookieFor("ryan-white"), "content-type": "application/json", authorization: "Bearer parts-secret", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

const patchPart = (note: string, ifMatch?: string) =>
  partsApi.PATCH(request("/api/parts", { method: "PATCH", body: { id: "fake-part-0", note }, headers: ifMatch ? { "if-match": ifMatch } : {} }));

let fake: FakeSupabase;
let blob: ReturnType<typeof fakeBlob>;
let store: SupabaseStore;
let restore = () => {};

function use(env: Record<string, string>) {
  restore();
  restore = useEnv({ ...AUTH, ...env });
}

function resetCaches() {
  resetStockStoreForTests();
  resetThreadStoreForTests();
  resetSharedBoardDocumentCacheForTests();
  resetSharedPartsDocumentCacheForTests();
}

before(async () => {
  fake = await fakeSupabase();
});
after(async () => {
  await fake.close();
});
beforeEach(async () => {
  await fake.reset();
  setSupabaseFetchForTests(fake.fetcher);
  blob = fakeBlob();
  setBlobClientForTests(blob.client);
  resetCaches();
  use(liveEnv);
  store = await openTarget("live", liveEnv);
  fake.calls.length = 0;
  mock.method(console, "error", () => undefined);
});
afterEach(() => {
  mock.restoreAll();
  setSupabaseFetchForTests(null);
  setBlobClientForTests(null);
  restore();
  restore = () => {};
});

describe("migrations", () => {
  it("turns on RLS with no policies and shuts out public roles", async () => {
    const tables = await fake.db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'",
    );
    assert.equal(tables.rows.length, 4);
    for (const table of tables.rows) {
      assert.equal(table.relrowsecurity, true, table.relname);
      for (const role of ["anon", "authenticated"]) {
        const { rows } = await fake.db.query<{ ok: boolean }>("select has_table_privilege($1, $2, 'select,insert,update,delete') as ok", [role, `public.${table.relname}`]);
        assert.equal(rows[0].ok, false, `${role} ${table.relname}`);
      }
    }
    assert.equal((await fake.db.query("select * from pg_policies")).rows.length, 0);
    const fns = await fake.db.query<{ name: string; open: boolean; definer: boolean }>(
      `select proname as name, prosecdef as definer,
         has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute') as open
       from pg_proc where pronamespace = 'public'::regnamespace`,
    );
    assert.equal(fns.rows.length, 6);
    for (const fn of fns.rows) assert.deepEqual([fn.open, fn.definer], [false, false], fn.name);
    const bucket = await fake.db.query<{ public: boolean }>("select public from storage.buckets where id = 'ngc-photos'");
    assert.deepEqual(bucket.rows, [{ public: false }]);
  });

  it("needs no extensions and rolls back cleanly", async () => {
    const up = migrationFiles("up");
    const down = migrationFiles("down");
    assert.equal(up.length, down.length);
    for (const file of up) assert.doesNotMatch(readFileSync(file, "utf8"), /create\s+extension/i);
    const db = await migratedDb();
    for (const file of down) await db.exec(readFileSync(file, "utf8"));
    assert.equal((await db.query("select 1 from pg_tables where schemaname = 'public'")).rows.length, 0);
    assert.equal((await db.query("select 1 from pg_proc where pronamespace = 'public'::regnamespace")).rows.length, 0);
    for (const file of up) await db.exec(readFileSync(file, "utf8"));
    await db.close();
  });
});

describe("compare-and-set", () => {
  it("writes only when the stored revision matches", async () => {
    assert.deepEqual(await store.write("k", { a: 1 }, 1), { status: "conflict", revision: null });
    assert.equal((await store.write("k", { a: 1 }, null)).revision, 1);
    assert.deepEqual(await store.write("k", { a: 2 }, null), { status: "conflict", revision: 1 });
    assert.equal((await store.write("k", { a: 2 }, 1)).revision, 2);
    assert.deepEqual(await store.write("k", { a: 3 }, 1), { status: "conflict", revision: 2 });
    assert.deepEqual(storedDoc(await store.read("k")), { a: 2 });
    assert.equal((await store.read("k", 2)).status, "unchanged");
  });

  it("lets exactly one of many concurrent writers win", async () => {
    const creates = await Promise.all([1, 2, 3, 4].map((n) => store.write("k", { n }, null)));
    assert.equal(creates.filter((result) => result.status === "ok").length, 1);
    const updates = await Promise.all([5, 6, 7, 8].map((n) => store.write("k", { n }, 1)));
    assert.equal(updates.filter((result) => result.status === "ok").length, 1);
    assert.equal((await store.snapshot()).history.length, 2);
  });

  it("keeps both changes when two instances write at once", async () => {
    await store.write(DOC_KEYS.jobs, { jobs: {} }, null);
    raceOnce(fake, () => ({ jobs: { "100": emptyJobRecord("100", 1) } }));
    assert.equal((await updateTechJobRecord("200", (record) => record)).ok, true);
    assert.deepEqual((await listTechJobRecords()).map((job) => job.jobNumber).sort(), ["100", "200"]);

    raceOnce(fake, () => ({ people: { other: { personId: "other", modulesDone: [], retakesOwed: [], safetyHold: true, nextMondayTest: "", signOffs: [] } } }));
    await addSignOff({ personId: "someone", certification: "Battery diagnostic", signedBy: "Test", signedAt: 1 });
    assert.equal((await readTraining("other")).safetyHold, true);
    assert.equal((await readTraining("someone")).signOffs.length, 1);

    await store.write(DOC_KEYS.threads, { ...sampleThreadDocument(), revision: 3 }, null);
    raceOnce(fake, (doc) => ({ ...doc, revision: 4, threads: (doc!.threads as unknown[]).slice(0, 1) }));
    const result = await updateThreadDocument((doc) => ({ ...doc, threads: doc.threads.map((t) => ({ ...t, title: "changed" })) }));
    assert.ok(result.ok);
    assert.equal(result.doc.revision, 5);
    assert.equal(result.doc.threads.length, 1);
  });

  it("gives up after repeated conflicts without overwriting", async () => {
    await store.write("k", { n: 0 }, null);
    let n = 0;
    fake.state.beforeWrite = async () => {
      n += 1;
      await fake.rpc("ngc_write_document", { p_environment: "live", p_key: "k", p_doc: { n }, p_expected_revision: n });
    };
    await assert.rejects(
      withWriteRetry(async () => {
        await getBlobText("k");
        await putBlob("k", JSON.stringify({ n: -1 }));
      }),
      WriteConflictError,
    );
    assert.equal(n, WRITE_ATTEMPTS);
    assert.deepEqual(storedDoc(await store.read("k")), { n });
  });
});

describe("history and soft delete", () => {
  it("records every change and hides soft-deleted documents", async () => {
    await store.write("k", { a: 1 }, null, "import");
    await store.write("k", { a: 2 }, 1);
    assert.equal((await store.softDelete("k", 1)).status, "conflict");
    await store.softDelete("k", 2);
    assert.deepEqual(await store.read("k"), { status: "missing", revision: 3 });
    assert.deepEqual(await getBlob("k"), { status: "missing" });
    const deleted = (await store.snapshot()).documents[0];
    assert.ok(deleted.deleted_at);
    assert.deepEqual(deleted.doc, { a: 2 });
    await assert.rejects(store.softDelete("k", 3));

    await putBlob("k", JSON.stringify({ a: 3 }));
    const { documents, history } = await store.snapshot();
    assert.equal(documents[0].deleted_at, null);
    assert.deepEqual(history.map((row) => [row.revision, row.operation]), [[1, "create"], [2, "update"], [3, "delete"], [4, "restore"]]);
    assert.equal(history[0].source, "import");
    assert.equal(history[2].deleted_at, deleted.deleted_at);
    assert.equal(history[3].updated_at, documents[0].updated_at);
  });

  it("rolls back the document change when the history row fails", async () => {
    await store.write("k", { a: 1 }, null);
    await fake.db.exec(`
      create function public.fail_history() returns trigger language plpgsql as $$ begin raise exception 'history down'; end $$;
      create trigger fail_history before insert on public.ngc_document_history for each row execute function public.fail_history();
    `);
    try {
      await assert.rejects(store.write("k", { a: 2 }, 1), /history down/);
      await assert.rejects(store.softDelete("k", 1), /history down/);
      await assert.rejects(store.write("new", { a: 1 }, null), /history down/);
    } finally {
      await fake.db.exec("drop trigger fail_history on public.ngc_document_history; drop function public.fail_history();");
    }
    const { documents, history } = await store.snapshot();
    assert.equal(documents.length, 1);
    assert.deepEqual([documents[0].doc, documents[0].revision, documents[0].deleted_at], [{ a: 1 }, 1, null]);
    assert.equal(history.length, 1);
  });

  it("caps history per document", async () => {
    await fake.db.exec(`select public.ngc_write_document('live', 'k', '{}', case when i = 1 then null else i - 1 end) from generate_series(1, 205) i`);
    const { rows } = await fake.db.query<{ n: number; low: number }>("select count(*)::int as n, min(revision)::int as low from public.ngc_document_history");
    assert.deepEqual(rows[0], { n: 200, low: 6 });
    await fake.db.exec("update public.ngc_document_history set doc_bytes = 20000000");
    await store.write("k", {}, 205);
    assert.equal((await store.snapshot()).history.length, 5);
  });
});

describe("parts and inventory API on Supabase", () => {
  beforeEach(async () => {
    await store.write(PARTS, partsDoc(), null, "import");
    fake.calls.length = 0;
  });

  it("continues the revision counter at 33", async () => {
    const before = await partsApi.GET();
    assert.equal(before.headers.get("cache-control"), "no-store");
    const body = await before.json();
    assert.deepEqual([body.ok, body.empty, body.configured, body.revision, body.parts.length], [true, false, true, 32, 14]);
    const saved = await patchPart("next", "32");
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).revision, 33);
    assert.equal((await store.read(PARTS)).revision, 33);
    assert.deepEqual((await store.snapshot()).documents.map((row) => row.key), [PARTS]);
    assert.deepEqual(blob.calls, []);
  });

  it("keeps the token check and the If-Match 409", async () => {
    const denied = await partsApi.POST(request("/api/parts", { method: "POST", body: { id: "x" }, headers: { authorization: "Bearer wrong" } }));
    assert.equal(denied.status, 401);
    const stale = await patchPart("stale", "31");
    assert.equal(stale.status, 409);
    assert.deepEqual(await stale.json(), { ok: false, error: "Revision conflict", revision: 32, updatedAt: partsDoc().updatedAt });
    const staleInventory = await inventoryApi.PUT(request("/api/inventory", { method: "PUT", body: { inventory: [] }, headers: { "if-match": "31" } }));
    assert.equal(staleInventory.status, 409);
    assert.equal(fake.writes().length, 0);
  });

  it("answers 409 when another instance wins the race", async () => {
    raceOnce(fake, (doc) => ({ ...doc, revision: 33, updatedAt: 42 }));
    const response = await patchPart("mine", "32");
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { ok: false, error: "Revision conflict", revision: 33, updatedAt: 42 });
    assert.equal((await readSharedParts())!.revision, 33);
  });

  it("reapplies an unconditional write on top of the winner", async () => {
    raceOnce(fake, (doc) => ({ ...doc, revision: 33, parts: partsDoc().parts.slice(0, 13) }));
    const response = await patchPart("mine");
    const body = await response.json();
    assert.deepEqual([response.status, body.revision, body.parts.length], [200, 34, 13]);
  });

  it("checks If-Match against storage even with a stale cache", async () => {
    await readSharedParts();
    await store.write(PARTS, { ...partsDoc(), revision: 40 }, 32);
    assert.equal((await patchPart("fresh", "40")).status, 200);
  });

  it("serves the new copy right after a write", async () => {
    assert.equal((await readSharedParts())!.revision, 32);
    await readSharedParts();
    assert.equal(fake.reads().length, 1);
    const removed = await inventoryApi.DELETE(request("/api/inventory?id=fake-inv-50", { method: "DELETE" }));
    assert.equal(removed.status, 200);
    const body = await (await inventoryApi.GET()).json();
    assert.equal(body.revision, 33);
    assert.ok(body.inventory.find((row: { id: string }) => row.id === "fake-inv-50").deletedAt);
  });

  it("returns the same 502 when storage fails", async () => {
    fake.state.failing = true;
    const read = await partsApi.GET();
    assert.equal(read.status, 502);
    assert.deepEqual(await read.json(), { ok: false, empty: false, configured: true, error: "Shared parts store could not be read" });
    assert.equal((await patchPart("x")).status, 502);
  });
});

describe("job board API on Supabase", () => {
  it("saves, skips unchanged saves, and migrates only once", async () => {
    assert.deepEqual(await (await boardApi.GET()).json(), { ok: true, empty: true, configured: true });
    const put = (body: unknown) => boardApi.PUT(request("/api/board", { method: "PUT", body }));
    assert.equal((await (await put({ ...boardDoc(), migrate: true })).json()).migrated, true);
    assert.equal((await (await put({ ...boardDoc(), migrate: true })).json()).migrated, false);
    resetSharedBoardDocumentCacheForTests();
    assert.equal((await (await boardApi.GET()).json()).jobs.length, 25);
    await put(boardDoc());
    assert.equal(fake.writes().length, 1);
    await put({ ...boardDoc(), prefs: { hideClosed: false, timeframe: "" } });
    assert.equal((await readSharedBoard())!.prefs.hideClosed, false);
  });

  it("returns the winner when two migrations race", async () => {
    raceOnce(fake, () => ({ ...boardDoc(), jobs: [] }));
    const result = await writeSharedBoardIfEmpty(parseSharedBoardDocument(boardDoc())!);
    assert.equal(result.wrote, false);
    assert.equal(result.current.jobs.length, 0);
  });
});

describe("stock and chat caching on Supabase", () => {
  const ctx = { params: Promise.resolve({ id: "sample-fuse-10a" }) };
  const receive = (key = "k1") => receiveApi.POST(request("/api/stock/items/sample-fuse-10a/receive", { method: "POST", body: { qty: 1 }, headers: { "idempotency-key": key } }), ctx);
  const poll = (etag?: string) => stockApi.GET(request("/api/stock?poll=1", { headers: etag ? { "if-none-match": etag } : {} }));

  it("starts live empty", async () => {
    assert.equal((await readStockDocument()).items.length, 0);
    assert.equal((await readThreadDocument()).threads.length, 0);
    assert.deepEqual(await listTechJobRecords(), []);
    assert.deepEqual((await readTraining("nobody")).signOffs, []);
    assert.equal(fake.writes().length, 0);
  });

  it("keeps ETag and 304 and shows a write at once", async () => {
    await store.write(DOC_KEYS.stock, { ...sampleStockDocument(), revision: 10 }, null);
    fake.calls.length = 0;
    const first = await poll();
    const etag = first.headers.get("etag")!;
    assert.equal(etag, '"stock-10"');
    assert.equal((await poll(etag)).status, 304);
    assert.equal(fake.reads().filter((call) => call.args.p_key === DOC_KEYS.stock).length, 1);
    assert.equal((await receive()).status, 200);
    const next = await poll(etag);
    assert.equal(next.status, 200);
    assert.equal(next.headers.get("etag"), '"stock-11"');
    assert.equal((await receive()).status, 200);
    assert.equal((await store.read(DOC_KEYS.stock)).revision, 11);
  });

  it("revalidates after the TTL without downloading an unchanged copy", async () => {
    let now = 1_800_000_000_000;
    mock.method(Date, "now", () => now);
    await store.write(DOC_KEYS.stock, { ...sampleStockDocument(), revision: 10 }, null);
    fake.calls.length = 0;
    await readCachedStockDocument();
    now += STOCK_CACHE_TTL_MS;
    await readCachedStockDocument();
    assert.equal(fake.reads()[1].args.p_known_revision, 10);
  });

  it("drops the cached copy after a failed write", async () => {
    await store.write(DOC_KEYS.stock, { ...sampleStockDocument(), revision: 10 }, null);
    await readCachedStockDocument();
    fake.state.beforeWrite = async () => {
      fake.state.beforeWrite = null;
      await fake.rpc("ngc_write_document", { p_environment: "live", p_key: DOC_KEYS.stock, p_doc: { ...sampleStockDocument(), revision: 11 }, p_expected_revision: 10 });
      throw new Error("connection lost");
    };
    assert.equal((await receive()).status, 502);
    assert.equal((await readCachedStockDocument()).revision, 11);
  });

  it("retries a stock write that lost a race", async () => {
    await store.write(DOC_KEYS.stock, { ...sampleStockDocument(), revision: 10 }, null);
    raceOnce(fake, (doc) => ({ ...doc, revision: 11 }));
    assert.equal((await (await receive()).json()).revision, 12);
  });

  it("keeps chat ETags and refreshes the cache after a write", async () => {
    const doc = { ...sampleThreadDocument(), revision: 3 };
    await store.write(DOC_KEYS.threads, doc, null);
    const threadId = doc.threads[0].id;
    const url = `/api/manager/threads/${threadId}`;
    const params = { params: Promise.resolve({ threadId }) };
    const first = await threadApi.GET(request(`${url}?poll=1`), params);
    const etag = first.headers.get("etag")!;
    assert.equal(etag, '"thread-3"');
    assert.equal((await threadApi.GET(request(`${url}?poll=1`, { headers: { "if-none-match": etag } }), params)).status, 304);
    await threadApi.PATCH(request(url, { method: "PATCH", body: { status: "resolved" } }), params);
    assert.equal((await readCachedThreadDocument()).revision, 4);
    assert.equal((await threadApi.GET(request(`${url}?poll=1`, { headers: { "if-none-match": etag } }), params)).status, 200);
  });

  it("stores photos in the private bucket", async () => {
    const meta = { id: "abc123", contentType: "image/png", createdAt: 1 };
    await saveManagerPhoto(meta, Buffer.from([1, 2, 3]));
    await saveTechPhoto({ ...meta, kind: "qc", itemId: "", personName: "Test" }, Buffer.from([4]));
    assert.deepEqual([...(await readManagerPhoto("abc123"))!], [1, 2, 3]);
    assert.deepEqual([...(await readTechPhoto("abc123"))!], [4]);
    assert.equal(await readTechPhoto("missing"), null);
    assert.equal(await readTechPhoto("../x"), null);
    assert.ok(fake.objects.has("ngc-photos/ngc-tech-photos/abc123"));
    assert.equal((await store.listPhotos()).length, 2);
    fake.state.failing = true;
    await assert.rejects(readTechPhoto("abc123"));
  });
});

describe("backend choice and preview guard", () => {
  it("defaults to Blob", async () => {
    assert.equal(storageBackend({}), "blob");
    assert.equal(storageBackend({ STORAGE_BACKEND: "blob" }), "blob");
    assert.equal(storageBackend({ STORAGE_BACKEND: "Supabase" }), "supabase");
    use({ ...liveEnv, STORAGE_BACKEND: "", BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_Live_x" });
    await putBlob("k", "{}");
    assert.equal(blob.writes().length, 1);
    assert.equal(fake.calls.length, 0);
  });

  it("fails loudly on production when settings are wrong", async () => {
    for (const env of [
      { ...liveEnv, SUPABASE_SERVICE_ROLE_KEY: "" },
      { ...liveEnv, SUPABASE_URL: previewEnv.SUPABASE_URL },
      { ...liveEnv, STORAGE_BACKEND: "supabse" },
    ]) {
      use({ ...env, BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_Live_x" });
      assert.equal(usesBlob(), true);
      assert.equal((await partsApi.GET()).status, 502);
      await assert.rejects(putBlob("k", "{}"));
    }
    assert.deepEqual([fake.calls.length, blob.calls.length], [0, 0]);
  });

  it("refuses the live project outside production", async () => {
    const liveJwt = fakeJwt({ role: "service_role", ref: LIVE_REF });
    const refused: Record<string, string>[] = [
      { ...liveEnv, VERCEL_ENV: "preview" },
      { ...liveEnv, VERCEL_ENV: "development" },
      { ...liveEnv, VERCEL_ENV: "" },
      { ...liveEnv, VERCEL: "", VERCEL_ENV: "" },
      { ...liveEnv, VERCEL_ENV: "preview", SUPABASE_URL: `https://${LIVE_REF.toUpperCase()}.supabase.co/` },
      { ...previewEnv, SUPABASE_SERVICE_ROLE_KEY: liveJwt },
      { ...previewEnv, SUPABASE_PROJECT_REF_LIVE: "" },
      { ...previewEnv, SUPABASE_PROJECT_REF_LIVE: liveEnv.SUPABASE_URL },
      { ...previewEnv, SUPABASE_URL: "https://db.example.com" },
      { ...previewEnv, SUPABASE_URL: `http://${TEST_REF}.supabase.co` },
      { ...previewEnv, SUPABASE_SERVICE_ROLE_KEY: "sb_publishable_x" },
      { ...previewEnv, SUPABASE_SERVICE_ROLE_KEY: fakeJwt({ role: "anon", ref: TEST_REF }) },
      { ...previewEnv, STORAGE_BACKEND: "nope" },
    ];
    for (const env of refused) {
      const mode = resolveStorageMode(env);
      assert.equal(mode.kind, "readonly", JSON.stringify(env));
      assert.ok(!JSON.stringify(mode).includes(env.SUPABASE_SERVICE_ROLE_KEY));
    }
    use({ ...liveEnv, VERCEL_ENV: "preview" });
    assert.equal((await partsApi.PUT(request("/api/parts", { method: "PUT", body: partsDoc() }))).status, 403);
    await readTechJobRecord("1");
    assert.equal(fake.calls.length, 0);
  });

  it("sends preview traffic to the test project", async () => {
    use(previewEnv);
    await readStockDocument();
    await updateTechJobRecord("1", (record) => record);
    assert.ok(fake.calls.length > 0);
    for (const call of fake.calls) {
      assert.equal(call.host, `${TEST_REF}.supabase.co`);
      assert.equal(call.args.p_environment, "test");
    }
    assert.ok(fake.calls.some((call) => call.args.p_key === DOC_KEYS.testStock));
  });

  it("is refused by a database marked live even if the ref setting is wrong", async () => {
    await store.write(PARTS, partsDoc(), null);
    use({ ...liveEnv, VERCEL_ENV: "preview", SUPABASE_PROJECT_REF_LIVE: "wrongrefwrongref" });
    assert.equal((await partsApi.GET()).status, 502);
    await assert.rejects(putBlob(PARTS, "{}"), /marked live/);
    await assert.rejects(saveManagerPhoto({ id: "p", contentType: "image/png", createdAt: 1 }, Buffer.from("x")), /marked live/);
    assert.equal(fake.objects.size, 0);
  });

  it("sends the right auth headers and keeps the key on the server", async () => {
    const seen: Headers[] = [];
    setSupabaseFetchForTests(async (_url, init) => {
      seen.push(new Headers(init.headers));
      return Response.json(null);
    });
    const jwt = fakeJwt({ role: "service_role", ref: LIVE_REF });
    for (const key of [FAKE_KEY, jwt]) await createSupabaseStore({ url: liveEnv.SUPABASE_URL, key, ref: LIVE_REF, environment: "live" }).checkEnvironment();
    assert.deepEqual([seen[0].get("apikey"), seen[0].get("authorization")], [FAKE_KEY, null]);
    assert.deepEqual([seen[1].get("apikey"), seen[1].get("authorization")], [jwt, `Bearer ${jwt}`]);

    for (const dir of ["app", "components", "lib"]) {
      for (const file of readdirSync(dir, { recursive: true }) as string[]) {
        if (!/\.tsx?$/.test(file) || file.endsWith(".test.ts")) continue;
        const text = readFileSync(path.join(dir, file), "utf8");
        assert.doesNotMatch(text, /NEXT_PUBLIC_SUPABASE/);
        if (/^["']use client["']/.test(text)) assert.doesNotMatch(text, /SUPABASE_|lib\/supabase|lib\/blob-store|lib\/storage-mode/, file);
      }
    }
  });
});

describe("admin sign-in with empty invites", () => {
  const bootstrap = () =>
    bootstrapApi.POST(new Request("http://localhost/api/tech/bootstrap", {
      method: "POST",
      headers: { authorization: "Bearer test-bootstrap", "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@example.test" }),
    }));
  const signIn = (invite: string) =>
    sessionApi.POST(new Request("http://localhost/api/tech/session", { method: "POST", body: JSON.stringify({ invite }) }));

  const cases: [string, unknown][] = [
    ["no document", null],
    ["an empty object", {}],
    ["empty lists", { invites: [], signedInAdminIds: [] }],
    ["malformed lists", { invites: "x", signedInAdminIds: null }],
    ["unusable rows", { invites: [null, { personId: "ryan-white", usedAt: 1 }], signedInAdminIds: [] }],
    ["an admin marker with no invites", { invites: [], signedInAdminIds: ["ryan-white"] }],
  ];
  for (const [name, doc] of cases) {
    it(`lets an admin bootstrap with ${name}`, async () => {
      if (doc) await store.write(DOC_KEYS.invites, doc, null);
      const created = await bootstrap();
      assert.equal(created.status, 200);
      const token = new URL((await created.json()).link).searchParams.get("token")!;
      const session = await signIn(token);
      assert.equal(session.status, 200);
      assert.ok(session.headers.get("set-cookie")?.startsWith(`${TECH_SESSION_COOKIE}=`));
      assert.equal((await signIn(token)).status, 401);
      assert.equal((await bootstrap()).status, 409);
    });
  }

  it("keeps existing admin sessions working", async () => {
    const me = await (await sessionApi.GET(request("/api/tech/session"))).json();
    assert.equal(me.person.id, "ryan-white");
    const issued = await invitesApi.POST(request("/api/tech/invites", { method: "POST", body: { personId: "marlon-gray" } }));
    assert.equal(issued.status, 200);
    assert.equal((await bootstrap()).status, 200);
  });

  it("accepts an invite only once under a race", async () => {
    const invite = await issueInvite("marlon-gray");
    const results = await Promise.all([consumeInvite(invite.token), consumeInvite(invite.token)]);
    assert.equal(results.filter(Boolean).length, 1);
  });

  it("closes bootstrap when another admin signs in first", async () => {
    raceOnce(fake, () => ({ invites: [{ token: "t", personId: "christine-white", createdAt: 1, expiresAt: 2, usedAt: 2 }], signedInAdminIds: ["christine-white"] }));
    assert.deepEqual(await issueFirstAdminInvite("ryan-white"), { ok: false, reason: "admin-exists" });
  });
});
