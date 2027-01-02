import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import * as boardApi from "../app/api/board/route.ts";
import * as inventoryApi from "../app/api/inventory/route.ts";
import * as threadApi from "../app/api/manager/threads/[threadId]/route.ts";
import * as threadsApi from "../app/api/manager/threads/route.ts";
import * as partsApi from "../app/api/parts/route.ts";
import * as receiveApi from "../app/api/stock/items/[id]/receive/route.ts";
import * as stockApi from "../app/api/stock/route.ts";
import * as invitesApi from "../app/api/tech/invites/route.ts";
import * as workApi from "../app/api/tech/jobs/[jobNumber]/work/route.ts";
import * as partsRequestApi from "../app/api/tech/parts-request/route.ts";
import * as trainingApi from "../app/api/tech/training/route.ts";
import { getBlob, putBlob, setBlobClientForTests } from "./blob-store.ts";
import { readCachedThreadDocument, readManagerPhoto, readThreadDocument, resetThreadStoreForTests, saveManagerPhoto, updateThreadDocument } from "./manager/thread-store.ts";
import { emptySharedPartsDocument } from "./parts-board.ts";
import { backupPriorDocument, readSharedParts, resetSharedPartsDocumentCacheForTests, writeSharedParts } from "./parts-board-backend.ts";
import { parseSharedBoardDocument } from "./shared-board.ts";
import { readSharedBoard, resetSharedBoardDocumentCacheForTests, writeSharedBoard } from "./shared-board-backend.ts";
import { sampleStockDocument } from "./stock/sample.ts";
import { readCachedStockDocument, readStockDocument, resetStockStoreForTests, writeStockDocument } from "./stock/store.ts";
import { ReadOnlyStorageError, resolveStorageMode } from "./storage-mode.ts";
import { consumeInvite, issueFirstAdminInvite, issueInvite } from "./tech/invites.ts";
import { listTechJobRecords, readTechJobRecord, readTechPhoto, saveTechPhoto, updateTechJobRecord } from "./tech/job-store.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "./tech/session.ts";
import { addSignOff, readTraining } from "./tech/training-store.ts";
import { fakeBlob, useEnv } from "./testing/fakes.ts";

const LIVE = { BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_LiveStore1_secret", BLOB_STORE_ID: "store_LiveStore1" };
const PREVIEW_TOKEN = "vercel_blob_rw_PreviewStore2_secret";
const PREVIEW = { VERCEL: "1", VERCEL_ENV: "preview", ...LIVE, TECH_APP_SESSION_SECRET: "test-session", TECH_APP_MOCK: "1" };

const board = parseSharedBoardDocument({ jobs: [], updatedAt: 1 })!;
const parts = emptySharedPartsDocument(1);
const photo = { id: "p1", contentType: "image/png", createdAt: 1 };
const techPhoto = { ...photo, kind: "qc" as never, itemId: "", personName: "Test" };
const signOff = { personId: "marlon-gray", certification: "Battery diagnostic", signedBy: "Ryan White", signedAt: 1 };

async function readEverything() {
  await readStockDocument();
  await readCachedStockDocument();
  await readSharedBoard();
  await readSharedParts();
  await readThreadDocument();
  await readCachedThreadDocument();
  await readManagerPhoto("p1");
  await readTechJobRecord("173901");
  await listTechJobRecords();
  await readTechPhoto("p1");
  await readTraining("marlon-gray");
  await consumeInvite("nope");
}

function request(url: string, method = "GET", body?: unknown, person = "ryan-white") {
  return new Request(`http://localhost${url}`, {
    method,
    headers: {
      cookie: `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(person))}`,
      "content-type": "application/json",
      "idempotency-key": "key-1",
      authorization: "Bearer parts-secret",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("storage mode", () => {
  it("allows the live store only for VERCEL_ENV=production", () => {
    assert.equal(resolveStorageMode({ VERCEL: "1", VERCEL_ENV: "production", ...LIVE }).kind, "live");
    for (const env of [
      { VERCEL: "1", VERCEL_ENV: "preview" },
      { VERCEL: "1", VERCEL_ENV: "development" },
      { VERCEL: "1", VERCEL_ENV: "staging" },
      { VERCEL: "1" },
      { VERCEL_ENV: "preview" },
      {},
    ]) {
      assert.equal(resolveStorageMode({ ...env, ...LIVE }).kind, "readonly", JSON.stringify(env));
    }
  });

  it("keeps local files when there is no Vercel and no Blob", () => {
    assert.equal(resolveStorageMode({}).kind, "local");
  });

  it("accepts a separate preview store", () => {
    const base = { VERCEL_ENV: "preview", ...LIVE };
    assert.deepEqual(resolveStorageMode({ ...base, PREVIEW_BLOB_READ_WRITE_TOKEN: PREVIEW_TOKEN }), {
      kind: "preview",
      storeId: "PreviewStore2",
      auth: { token: PREVIEW_TOKEN, storeId: "PreviewStore2" },
    });
    assert.deepEqual(resolveStorageMode({ ...base, PREVIEW_BLOB_STORE_ID: "store_PreviewStore2" }), {
      kind: "preview",
      storeId: "PreviewStore2",
      auth: { storeId: "PreviewStore2" },
    });
  });

  it("refuses a preview store that is really the live one", () => {
    const cases: Record<string, string>[] = [
      { ...LIVE, PREVIEW_BLOB_READ_WRITE_TOKEN: LIVE.BLOB_READ_WRITE_TOKEN },
      { BLOB_STORE_ID: "store_LiveStore1", PREVIEW_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_LiveStore1_other" },
      { BLOB_READ_WRITE_TOKEN: LIVE.BLOB_READ_WRITE_TOKEN, PREVIEW_BLOB_STORE_ID: "store_livestore1" },
      { LIVE_BLOB_STORE_ID: "store_LiveStore1", PREVIEW_BLOB_STORE_ID: "LiveStore1" },
      { PREVIEW_BLOB_STORE_ID: "store_u960JgkD6M8rZKzN" },
      { PREVIEW_BLOB_READ_WRITE_TOKEN: "not-a-token" },
      { PREVIEW_BLOB_READ_WRITE_TOKEN: PREVIEW_TOKEN, PREVIEW_BLOB_STORE_ID: "store_Other3" },
    ];
    for (const env of cases) assert.equal(resolveStorageMode({ VERCEL_ENV: "preview", ...env }).kind, "readonly", JSON.stringify(env));
  });

  it("has a single door to @vercel/blob", () => {
    const root = process.cwd();
    const users = ["app", "components", "lib"].flatMap((dir) =>
      (readdirSync(path.join(root, dir), { recursive: true }) as string[])
        .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts"))
        .map((file) => path.join(dir, file))
        .filter((file) => /["']@vercel\/blob/.test(readFileSync(path.join(root, file), "utf8"))),
    );
    assert.deepEqual(users, [path.join("lib", "blob-store.ts")]);
  });
});

describe("preview storage isolation", () => {
  let blob: ReturnType<typeof fakeBlob>;
  let restore = () => {};
  const use = (env: Record<string, string>) => {
    restore();
    restore = useEnv(env);
  };

  beforeEach(() => {
    blob = fakeBlob();
    setBlobClientForTests(blob.client);
    resetStockStoreForTests();
    resetThreadStoreForTests();
    resetSharedBoardDocumentCacheForTests();
    resetSharedPartsDocumentCacheForTests();
  });
  afterEach(() => {
    restore();
    restore = () => {};
    setBlobClientForTests(null);
  });

  it("serves sample data and never calls Blob without a separate store", async () => {
    use({ ...PREVIEW, STOCK_DATA_DIR: "/nonexistent/stock" });
    await readEverything();
    assert.ok((await readCachedStockDocument()).items.length > 0);
    assert.ok((await readThreadDocument()).threads.length > 0);
    assert.equal(await readSharedBoard(), null);
    assert.equal(await readSharedParts(), null);
    assert.deepEqual(blob.calls, []);
  });

  it("refuses every write without a separate store", async () => {
    use(PREVIEW);
    const refused = [
      () => writeStockDocument(sampleStockDocument(), null),
      () => writeSharedBoard(board),
      () => writeSharedParts(parts),
      () => backupPriorDocument(parts),
      () => saveManagerPhoto(photo, Buffer.from("x")),
      () => saveTechPhoto(techPhoto, Buffer.from("x")),
      () => addSignOff(signOff),
      () => issueInvite("marlon-gray"),
      () => issueFirstAdminInvite("ryan-white"),
      () => putBlob("anything.json", "{}"),
    ];
    for (const write of refused) await assert.rejects(write, ReadOnlyStorageError);
    await assert.rejects(() => getBlob("ngc-parts-board.json"));
    assert.equal((await updateThreadDocument((doc) => doc)).ok, false);
    assert.equal((await updateTechJobRecord("173901", (record) => record)).ok, false);
    assert.deepEqual(blob.calls, []);
  });

  it("answers API writes with a read-only error", async () => {
    use({ ...PREVIEW, PARTS_WRITE_TOKEN: "parts-secret" });
    const thread = { params: Promise.resolve({ threadId: "sample-thread-job-173901" }) };
    const reads = [
      await stockApi.GET(request("/api/stock")),
      await stockApi.GET(request("/api/stock?poll=1")),
      await boardApi.GET(),
      await partsApi.GET(),
      await inventoryApi.GET(),
      await threadsApi.GET(request("/api/manager/threads")),
      await threadApi.GET(request("/api/manager/threads/sample-thread-job-173901"), thread),
      await trainingApi.GET(request("/api/tech/training?matrix=1")),
    ];
    for (const response of reads) assert.equal(response.status, 200);

    const writes = [
      await receiveApi.POST(request("/api/stock/items/sample-fuse-10a/receive", "POST", { qty: 1 }), {
        params: Promise.resolve({ id: "sample-fuse-10a" }),
      }),
      await boardApi.PUT(request("/api/board", "PUT", board)),
      await partsApi.PUT(request("/api/parts", "PUT", parts)),
      await partsApi.POST(request("/api/parts", "POST", { id: "x" })),
      await partsApi.DELETE(request("/api/parts?id=x", "DELETE")),
      await inventoryApi.PUT(request("/api/inventory", "PUT", parts)),
      await threadApi.PATCH(request("/api/manager/threads/sample-thread-job-173901", "PATCH", { status: "resolved" }), thread),
      await invitesApi.POST(request("/api/tech/invites", "POST", { personId: "marlon-gray" })),
      await trainingApi.POST(request("/api/tech/training", "POST", signOff)),
      await workApi.POST(request("/api/tech/jobs/173901/work", "POST", { action: "clock-on" }), {
        params: Promise.resolve({ jobNumber: "173901" }),
      }),
      await partsRequestApi.POST(request("/api/tech/parts-request", "POST", { action: "pull", jobNumber: "173901", partDescription: "fuse" })),
    ];
    for (const [index, response] of writes.entries()) {
      assert.equal(response.status, 403, `write ${index}`);
      assert.equal((await response.json()).readOnly, true);
    }
    assert.deepEqual(blob.calls, []);
  });

  it("sends every call to the separate preview store when one is set", async () => {
    use({ ...PREVIEW, PREVIEW_BLOB_READ_WRITE_TOKEN: PREVIEW_TOKEN });
    await readEverything();
    await writeStockDocument(sampleStockDocument(), sampleStockDocument());
    await writeSharedBoard(board);
    await writeSharedParts(parts);
    await backupPriorDocument(parts);
    await updateThreadDocument((doc) => doc);
    await saveManagerPhoto(photo, Buffer.from("x"));
    await updateTechJobRecord("173901", (record) => record);
    await saveTechPhoto(techPhoto, Buffer.from("x"));
    await addSignOff(signOff);
    await issueInvite("marlon-gray");
    assert.ok(blob.reads().length >= 9);
    assert.ok(blob.writes().length >= 9);
    for (const call of blob.calls) {
      assert.equal(call.token, PREVIEW_TOKEN, call.path);
      assert.equal(call.storeId, "PreviewStore2", call.path);
    }
  });

  it("leaves production on the live store", async () => {
    use({ VERCEL: "1", VERCEL_ENV: "production", ...LIVE, PREVIEW_BLOB_READ_WRITE_TOKEN: PREVIEW_TOKEN });
    await readEverything();
    await writeSharedBoard(board);
    assert.ok(blob.calls.some((call) => call.path === "ngc-stock-catalog.json"));
    assert.ok(blob.writes().length > 0);
    for (const call of blob.calls) {
      assert.equal(call.token, undefined);
      assert.equal(call.storeId, undefined);
    }
  });
});
