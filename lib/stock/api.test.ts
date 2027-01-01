import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { GET as listStock, POST as createStock } from "../../app/api/stock/route.ts";
import { GET as getItem } from "../../app/api/stock/items/[id]/route.ts";
import { POST as receive } from "../../app/api/stock/items/[id]/receive/route.ts";
import { POST as useItem } from "../../app/api/stock/items/[id]/use/route.ts";
import { POST as previewImport } from "../../app/api/stock/import/preview/route.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";
import { SAMPLE_IMPORT_CSV } from "./sample.ts";
import { stockBlobPath } from "./store.ts";

const ENV_KEYS = [
  "TECH_APP_SESSION_SECRET",
  "BLOB_READ_WRITE_TOKEN",
  "STOCK_DATA_DIR",
  "STOCK_SEED_SAMPLE",
  "VERCEL",
  "VERCEL_ENV",
] as const;

function cookie(personId: string): string {
  return `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(personId))}`;
}

describe("stock API", () => {
  const previous = new Map<string, string | undefined>();
  let tempDir = "";

  before(async () => {
    for (const key of ENV_KEYS) previous.set(key, process.env[key]);
    tempDir = await mkdtemp(path.join(tmpdir(), "ngc-stock-"));
    process.env.STOCK_DATA_DIR = tempDir;
    process.env.STOCK_SEED_SAMPLE = "1";
    process.env.TECH_APP_SESSION_SECRET = "stock-test-session";
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
  });

  after(async () => {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it("never points at the parts board blob", () => {
    assert.equal(stockBlobPath({ VERCEL_ENV: "preview" }), "ngc-stock-catalog.preview.json");
    assert.equal(stockBlobPath({ VERCEL_ENV: "production" }), "ngc-stock-catalog.json");
    assert.throws(() => stockBlobPath({ STOCK_BLOB_PATH: "ngc-parts-board.json" }));
  });

  it("requires sign-in and hides other people's access by id", async () => {
    const listed = await listStock(new Request("http://localhost/api/stock"));
    assert.equal(listed.status, 401);
    const missing = await getItem(new Request("http://localhost/api/stock/items/sample-fuse-10a"), {
      params: Promise.resolve({ id: "sample-fuse-10a" }),
    });
    assert.equal(missing.status, 401);
  });

  it("lets a signed-in tech receive and use, and blocks tech import", async () => {
    const headers = { cookie: cookie("marlon-gray"), "content-type": "application/json", "idempotency-key": "recv-1" };
    const received = await receive(
      new Request("http://localhost/api/stock/items/sample-fuse-10a/receive", {
        method: "POST",
        headers,
        body: JSON.stringify({ qty: 1 }),
      }),
      { params: Promise.resolve({ id: "sample-fuse-10a" }) },
    );
    assert.equal(received.status, 200);
    const used = await useItem(
      new Request("http://localhost/api/stock/items/sample-fuse-10a/use", {
        method: "POST",
        headers: { ...headers, "idempotency-key": "use-1" },
        body: JSON.stringify({ qty: 1, jobNumber: "173128" }),
      }),
      { params: Promise.resolve({ id: "sample-fuse-10a" }) },
    );
    assert.equal(used.status, 200);
    const replay = await receive(
      new Request("http://localhost/api/stock/items/sample-fuse-10a/receive", {
        method: "POST",
        headers,
        body: JSON.stringify({ qty: 1 }),
      }),
      { params: Promise.resolve({ id: "sample-fuse-10a" }) },
    );
    assert.equal(replay.status, 200);
    const preview = await previewImport(
      new Request("http://localhost/api/stock/import/preview", {
        method: "POST",
        headers: { cookie: cookie("marlon-gray"), "content-type": "application/json" },
        body: JSON.stringify({ csv: SAMPLE_IMPORT_CSV, kind: "part" }),
      }),
    );
    assert.equal(preview.status, 403);
    const created = await createStock(
      new Request("http://localhost/api/stock", {
        method: "POST",
        headers: { cookie: cookie("marlon-gray"), "content-type": "application/json", "idempotency-key": "new-1" },
        body: JSON.stringify({ name: "Nope", kind: "part" }),
      }),
    );
    assert.equal(created.status, 403);
  });

  it("lets an admin preview a SAMPLE import", async () => {
    const preview = await previewImport(
      new Request("http://localhost/api/stock/import/preview", {
        method: "POST",
        headers: { cookie: cookie("ryan-white"), "content-type": "application/json" },
        body: JSON.stringify({ csv: SAMPLE_IMPORT_CSV, kind: "part" }),
      }),
    );
    assert.equal(preview.status, 200);
    const body = (await preview.json()) as { preview: { action: string }[] };
    assert.ok(body.preview.length >= 1);
    const bad = await previewImport(
      new Request("http://localhost/api/stock/import/preview", {
        method: "POST",
        headers: { cookie: cookie("ryan-white"), "content-type": "application/json" },
        body: JSON.stringify({ csv: "name,part_number,qty,location\nQA washer,QA-1,abc,QA shelf\n", kind: "part" }),
      }),
    );
    assert.equal(bad.status, 200);
    const badBody = (await bad.json()) as { valid: boolean; preview: { action: string }[] };
    assert.equal(badBody.valid, false);
    assert.equal(badBody.preview[0]?.action, "invalid");
  });
});
