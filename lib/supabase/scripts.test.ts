import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import * as partsApi from "../../app/api/parts/route.ts";
import { createThreadRecord, type ManagerThread } from "../manager/threads.ts";
import { resetSharedPartsDocumentCacheForTests } from "../parts-board-backend.ts";
import { sampleStockDocument } from "../stock/sample.ts";
import { readStockDocument, resetStockStoreForTests } from "../stock/store.ts";
import { issueFirstAdminInvite, type InviteDocument, type TechInvite } from "../tech/invites.ts";
import { emptyJobRecord, type TechJobRecord } from "../tech/phase2.ts";
import { emptyTraining } from "../tech/training.ts";
import { fakeBoardResponse, fakePartsResponse } from "../testing/fake-snapshots.ts";
import { fakeJwt, fakeSupabase, LIVE_REF, liveEnv, previewEnv, raceOnce, type FakeSupabase } from "../testing/fake-supabase.ts";
import { fakeBlob, useEnv } from "../testing/fakes.ts";
import { readLegacyBlob, setBlobClientForTests } from "../blob-store.ts";
import { mergeInvites, mergeJobs, mergeThreads, mergeTraining, runBackfill } from "./backfill.ts";
import { buildExport, downloadPhotos, parseExport, runRestore, shareableExport } from "./backup.ts";
import { DOC_KEYS, openTarget, storedDoc } from "./cli.ts";
import { setSupabaseFetchForTests, type SupabaseStore } from "./client.ts";
import { prepareImport, runImport } from "./import.ts";
import { canonicalJson, docChecksum, jsonbSafe, sha256 } from "./json.ts";
import { seedTestStock, testStockDocument } from "./seed.ts";

const scriptEnv = (env: Record<string, string>) => ({ ...env, VERCEL: "", VERCEL_ENV: "" });
const LIVE = scriptEnv(liveEnv);
const TEST = scriptEnv(previewEnv);

let fake: FakeSupabase;
const live = () => openTarget("live", LIVE);
const test = () => openTarget("test", TEST);
const read = async <T>(store: SupabaseStore, key: string) => storedDoc(await store.read(key)) as T;

before(async () => {
  fake = await fakeSupabase();
});
after(async () => {
  await fake.close();
});
beforeEach(async () => {
  await fake.reset();
  setSupabaseFetchForTests(fake.fetcher);
});
afterEach(() => setSupabaseFetchForTests(null));

const thread = (id: string, at: number): ManagerThread => {
  const made = createThreadRecord({ kind: "general", hcpNumber: null, title: id, body: "hello" }, { kind: "service_manager", name: "T", personId: "p" }, at);
  return { ...made, id, messages: [{ ...made.messages[0], id: `${id}-m` }] };
};
const invite = (token: string, personId: string, usedAt: number | null = null, extra: Partial<TechInvite> = {}): TechInvite => ({
  token,
  personId,
  createdAt: 1,
  expiresAt: 9_000_000_000_000,
  usedAt,
  ...extra,
});
const oldInvites: InviteDocument = {
  invites: [invite("old-admin-token", "ryan-white", 5), invite("old-tech-token", "marlon-gray"), invite("old-boot", "christine-white", null, { bootstrap: true })],
  signedInAdminIds: ["ryan-white"],
};
const newInvites: InviteDocument = { invites: [invite("new-admin-token", "christine-white", 50)], signedInAdminIds: ["christine-white"] };

describe("checksums", () => {
  it("ignores key order", () => {
    assert.equal(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } }), '{"a":{"c":null,"d":[2,{"y":2,"z":1}]},"b":1}');
    assert.equal(docChecksum({ a: 1, b: 2 }), docChecksum({ b: 2, a: 1 }));
    assert.notEqual(docChecksum([1, 2]), docChecksum([2, 1]));
    assert.deepEqual(jsonbSafe({ a: "x\u0000y\uD800😀" }), { a: "xy\uFFFD😀" });
  });
});

describe("import", () => {
  const items = () => [prepareImport("parts.json", fakePartsResponse(), { expectApproved: true }), prepareImport("board.json", fakeBoardResponse(), { expectApproved: true })];

  it("strips response fields, writes, and verifies", async () => {
    const store = await live();
    const [parts, board] = items();
    assert.deepEqual(parts.stripped, ["ok", "empty", "configured"]);
    assert.deepEqual(parts.counts, { revision: 32, parts: 14, inventory: 57, inventoryDeleted: 40 });
    assert.deepEqual(board.counts, { jobs: 25, prefs: 2, dismissed: 27 });

    assert.deepEqual((await runImport(store, items(), { mode: "dry-run" })).map((r) => r.action), ["dry-run", "dry-run"]);
    assert.equal(fake.writes().length, 0);
    await assert.rejects(runImport(store, items(), { mode: "verify" }), /nothing is stored/);

    assert.deepEqual((await runImport(store, items())).map((r) => r.action), ["created", "created"]);
    const stored = await store.read(DOC_KEYS.parts);
    assert.equal(stored.revision, 32);
    for (const field of ["ok", "empty", "configured"]) assert.ok(!(field in storedDoc(stored)!));
    assert.deepEqual((await runImport(store, items())).map((r) => r.action), ["unchanged", "unchanged"]);
    assert.deepEqual((await runImport(store, items(), { mode: "verify" })).map((r) => r.action), ["verified", "verified"]);

    const restore = useEnv({ ...liveEnv, PARTS_WRITE_TOKEN: "t" });
    resetSharedPartsDocumentCacheForTests();
    try {
      const response = await partsApi.PATCH(
        new Request("http://localhost/api/parts", { method: "PATCH", headers: { authorization: "Bearer t", "if-match": "32" }, body: JSON.stringify({ id: "fake-part-1", note: "n" }) }),
      );
      assert.equal((await response.json()).revision, 33);
    } finally {
      restore();
    }
    await assert.rejects(runImport(store, items(), { mode: "verify" }), /revision is 33, expected 32/);
    await assert.rejects(runImport(store, items()), /--replace/);
    assert.equal((await runImport(store, items(), { replace: true }))[0].action, "replaced");
  });

  it("writes nothing when a later file is blocked", async () => {
    const store = await live();
    await store.write(DOC_KEYS.board, { jobs: [] }, null);
    await assert.rejects(runImport(store, items()), /--replace/);
    assert.equal((await store.read(DOC_KEYS.parts)).status, "missing");
  });

  it("rejects the wrong files", () => {
    const parts = fakePartsResponse();
    assert.throws(() => prepareImport("f", { ...parts, revision: 31 }, { expectApproved: true }), /revision is 31, expected 32/);
    assert.throws(() => prepareImport("f", { ...fakeBoardResponse(), dismissedJobNumbers: [] }, { expectApproved: true }), /dismissed is 0/);
    assert.throws(() => prepareImport("f", { ok: false, error: "x" }), /error response/);
    assert.throws(() => prepareImport("f", { ok: true, configured: false, parts: [] }), /no storage/);
    assert.throws(() => prepareImport("f", { hello: 1 }), /cannot tell/);
    assert.throws(() => prepareImport("f", parts, { kind: "board" }), /missing the "jobs"/);
    assert.throws(() => prepareImport("f", { jobs: [{ nope: true }] }), /ignore some rows/);
    assert.equal(prepareImport("f", { ...parts, revision: 31 }).counts.revision, 31);
  });

  it("needs an explicit, matching target", async () => {
    await assert.rejects(openTarget(undefined, LIVE), /--target/);
    await assert.rejects(openTarget("live", TEST), /Refusing/);
    await assert.rejects(openTarget("test", LIVE), /live project/);
    await assert.rejects(openTarget("live", { ...LIVE, SUPABASE_PROJECT_REF_LIVE: "" }), /SUPABASE_PROJECT_REF_LIVE/);
  });
});

describe("seed test stock", () => {
  it("refuses the live project before any request", async () => {
    await assert.rejects(seedTestStock(LIVE), /live project/);
    await assert.rejects(seedTestStock(LIVE, { target: "live" }), /only be seeded into the test project/);
    await assert.rejects(seedTestStock(liveEnv), /production/);
    await assert.rejects(seedTestStock({ ...TEST, SUPABASE_SERVICE_ROLE_KEY: fakeJwt({ role: "service_role", ref: LIVE_REF }) }), /Refusing/);
    await assert.rejects(seedTestStock({ ...TEST, SUPABASE_PROJECT_REF_LIVE: "" }), /Refusing/);
    assert.equal(fake.calls.length, 0);
  });

  it("refuses a database marked live", async () => {
    await (await live()).checkEnvironment(true);
    await assert.rejects(seedTestStock({ ...LIVE, SUPABASE_PROJECT_REF_LIVE: "someotherref" }), /marked live/);
    assert.equal(fake.writes().length, 0);
  });

  it("exits with an error from the command line", () => {
    const run = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/seed-test-stock.ts"], { env: { PATH: process.env.PATH, ...LIVE } as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /live project/);
    assert.ok(!run.stderr.includes(LIVE.SUPABASE_SERVICE_ROLE_KEY));
  });

  it("seeds 15 labeled TEST items that previews can read", async () => {
    const store = await test();
    await store.write(DOC_KEYS.testStock, sampleStockDocument(), null);
    await seedTestStock(TEST, { dryRun: true });
    assert.equal(fake.writes().length, 1);
    await seedTestStock(TEST);
    await seedTestStock(TEST);

    const restore = useEnv(previewEnv);
    resetStockStoreForTests();
    try {
      const doc = await readStockDocument();
      assert.equal(doc.revision, 3);
      assert.equal(doc.items.length, 15);
      assert.equal(new Set(doc.items.map((item) => item.id)).size, 15);
      assert.deepEqual(new Set(doc.items.map((item) => item.kind)), new Set(["part", "supply"]));
      for (const item of doc.items) {
        assert.match(item.name, /^TEST /);
        assert.match(item.partNumber, /^TEST-/);
        assert.ok(item.location && item.minOnHand! > 0);
      }
      assert.ok(doc.movements.every((move) => doc.items.some((item) => item.id === move.itemId)));
    } finally {
      restore();
    }
  });

  it("leaves other test items alone unless reset", async () => {
    const store = await test();
    const doc = testStockDocument();
    await store.write(DOC_KEYS.testStock, { ...doc, items: [{ ...doc.items[0], id: "mine" }] }, null);
    await assert.rejects(seedTestStock(TEST), /--reset/);
    await seedTestStock(TEST, { reset: true });
  });
});

describe("backfill", () => {
  it("adds old threads and messages without changing newer ones", () => {
    const old = { ...thread("a", 10), status: "open" as const, lastReadAt: { p: 10, q: 10 } };
    const current = { ...thread("a", 100), status: "resolved" as const, messages: [{ ...old.messages[0], id: "new-m", createdAt: 100 }], lastReadAt: { p: 100 } };
    const result = mergeThreads({ version: 1, revision: 7, threads: [current] }, { version: 1, revision: 90, threads: [old, { ...thread("b", 5), frontDeskTypingUntil: 99 }] });
    const [a, b] = result.doc.threads;
    assert.equal(result.doc.revision, 91);
    assert.deepEqual([a.status, a.updatedAt, a.lastReadAt], ["resolved", 100, { p: 100, q: 10 }]);
    assert.deepEqual(a.messages.map((m) => m.id), ["a-m", "new-m"]);
    assert.equal(b.frontDeskTypingUntil, null);
    assert.equal(mergeThreads(result.doc, { version: 1, threads: [old] }).changed, false);
  });

  it("fills gaps in tech jobs and closes stale clocks", () => {
    const old: TechJobRecord = { ...emptyJobRecord("1", 50), status: "Ready for QC", curtisEquipped: true };
    old.clock = [{ personId: "t", personName: "T", startedAt: 20, endedAt: null }];
    old.inspection[0] = { ...old.inspection[0], result: "fail", note: "old" };
    old.inspection[1] = { ...old.inspection[1], result: "pass" };
    const current: TechJobRecord = { ...emptyJobRecord("1", 100), status: "Waiting on Parts" };
    current.inspection[0] = { ...current.inspection[0], result: "pass" };
    const source = { jobs: { "1": old, "2": emptyJobRecord("2", 5) } };
    const result = mergeJobs({ jobs: { "1": current } }, source);
    const job = result.doc.jobs["1"];
    assert.deepEqual([job.status, job.updatedAt, job.curtisEquipped], ["Waiting on Parts", 100, true]);
    assert.deepEqual(job.inspection.slice(0, 2).map((row) => row.result), ["pass", "pass"]);
    assert.equal(job.clock[0].endedAt, 50);
    assert.ok(result.doc.jobs["2"]);
    assert.equal(mergeJobs(result.doc, source).changed, false);
  });

  it("keeps newer training sign-offs", () => {
    const sign = (certification: string, signedAt: number) => ({ personId: "t", certification, signedBy: "A", signedAt });
    const source = { people: { t: { ...emptyTraining("t"), modulesDone: ["SP-00"], signOffs: [sign("x", 1), sign("y", 1)] } } };
    const result = mergeTraining({ people: { t: { ...emptyTraining("t"), safetyHold: true, signOffs: [sign("x", 9)] } } }, source);
    const t = result.doc.people.t;
    assert.equal(t.safetyHold, true);
    assert.deepEqual(t.modulesDone, ["SP-00"]);
    assert.deepEqual(t.signOffs.map((s) => s.signedAt), [1, 9]);
    assert.equal(mergeTraining(result.doc, source).changed, false);
  });

  it("never lets old invites close bootstrap", async () => {
    const store = await live();
    const result = await runBackfill(store, { invites: oldInvites });
    assert.match(result.docs[DOC_KEYS.invites].notes[0], /skipped/);
    assert.equal((await store.read(DOC_KEYS.invites)).status, "missing");
    const restore = useEnv(liveEnv);
    try {
      assert.equal((await issueFirstAdminInvite("ryan-white")).ok, true);
    } finally {
      restore();
    }
    const merged = mergeInvites(newInvites, oldInvites);
    assert.deepEqual(merged.doc.invites.map((i) => i.token), ["old-admin-token", "old-tech-token", "new-admin-token"]);
    assert.deepEqual(merged.doc.signedInAdminIds, ["christine-white", "ryan-white"]);
    assert.equal(mergeInvites(merged.doc, oldInvites).changed, false);
  });

  it("copies photos, survives a concurrent write, and repeats safely", async () => {
    const store = await live();
    const job = { ...emptyJobRecord("1", 5), photos: [{ id: "ph1", kind: "qc" as const, itemId: "", contentType: "image/png", createdAt: 5, personName: "T" }] };
    const source = { threads: { version: 1, threads: [thread("a", 1)] }, jobs: { jobs: { "1": job } }, training: { people: { t: emptyTraining("t") } } };
    await assert.rejects(runBackfill(store, source), /photo\(s\) not found/);
    assert.equal(fake.writes().length, 0);

    const full = { ...source, photo: async (key: string) => (key === "ngc-tech-photos/ph1" ? Buffer.from("img") : null) };
    assert.equal((await runBackfill(store, full, { dryRun: true })).photosCopied, 1);
    assert.equal(fake.writes().length + fake.objects.size, 0);

    raceOnce(fake, () => ({ version: 1, revision: 1, threads: [thread("live", 100)] }));
    assert.equal((await runBackfill(store, full)).photosCopied, 1);
    const threads = await read<{ threads: ManagerThread[] }>(store, DOC_KEYS.threads);
    assert.deepEqual(threads.threads.map((t) => t.id), ["live", "a"]);
    assert.equal(String(await store.getPhoto("ngc-tech-photos/ph1")), "img");

    fake.calls.length = 0;
    const again = await runBackfill(store, full);
    assert.equal(again.photosCopied + fake.writes().length, 0);
  });

  it("only reads from the old Blob store", async () => {
    const blob = fakeBlob();
    blob.seed("x.json", { a: 1 });
    setBlobClientForTests(blob.client);
    try {
      assert.equal(String(await readLegacyBlob("x.json", "tok")), '{"a":1}');
      assert.equal(await readLegacyBlob("y.json", "tok"), null);
      assert.equal(blob.writes().length, 0);
    } finally {
      setBlobClientForTests(null);
    }
  });
});

describe("export and restore", () => {
  async function populate() {
    const store = await live();
    const parts = prepareImport("p", fakePartsResponse());
    await runImport(store, [parts]);
    await store.write(DOC_KEYS.parts, { ...parts.doc, revision: 33 }, 32);
    await store.write(DOC_KEYS.invites, oldInvites, null);
    await store.write(DOC_KEYS.invites, newInvites, 1);
    await store.write("gone", { a: 1 }, null);
    await store.softDelete("gone", 1);
    await store.putPhoto("ngc-tech-photos/ph1", Buffer.from("img"), "image/png");
    return { store, backup: parseExport(JSON.parse(JSON.stringify(buildExport(await store.snapshot(), store.ref)))) };
  }

  it("exports documents, history, soft deletes, and photo checksums", async () => {
    const { backup } = await populate();
    assert.equal(backup.environment, "live");
    assert.equal(backup.documents.length, 3);
    assert.equal(backup.history.length, 6);
    assert.deepEqual(backup.softDeleted.documents.map((d) => d.key), ["gone"]);
    assert.equal(backup.softDeleted.records.length, 40);
    assert.equal(backup.photos.files[0].sha256, sha256("img"));
    const damaged = structuredClone(backup);
    damaged.documents[0].revision = 99;
    assert.throws(() => parseExport(damaged), /damaged/);
  });

  it("leaves invite tokens out of the shareable copy", async () => {
    const { backup } = await populate();
    const shared = parseExport(JSON.parse(JSON.stringify(shareableExport(backup))));
    const text = JSON.stringify(shared);
    assert.match(JSON.stringify(backup), /old-admin-token/);
    for (const token of ["old-admin-token", "old-tech-token", "old-boot", "new-admin-token"]) assert.ok(!text.includes(token));
    assert.match(text, /christine-white/);
    assert.equal(shared.history.length, 6);
  });

  it("restores into an empty database", async () => {
    const { store, backup } = await populate();
    const files = new Map<string, Uint8Array>();
    assert.deepEqual(await downloadPhotos(store, backup.photos.files, async (key, bytes) => void files.set(key, bytes)), []);
    await fake.reset();
    const fresh = await live();
    const photos = async (key: string) => files.get(key) ?? null;
    await runRestore(fresh, backup, { dryRun: true, photos });
    assert.equal(fake.writes().length + fake.objects.size, 0);
    await assert.rejects(runRestore(fresh, backup, { photos: async () => Buffer.from("bad") }), /checksum/);
    assert.deepEqual(await runRestore(fresh, backup, { photos }), [DOC_KEYS.parts]);
    assert.equal((await fresh.read(DOC_KEYS.parts)).revision, 33);
    assert.equal((await fresh.read(DOC_KEYS.invites)).status, "missing");
    assert.equal(String(await fresh.getPhoto("ngc-tech-photos/ph1")), "img");
    assert.deepEqual(await runRestore(fresh, backup), []);
    await fresh.write(DOC_KEYS.invites, { invites: [invite("after-restore", "ryan-white", 70)], signedInAdminIds: ["ryan-white"] }, null);
    assert.deepEqual(await runRestore(fresh, backup), [DOC_KEYS.invites]);
    assert.equal((await read<InviteDocument>(fresh, DOC_KEYS.invites)).invites.length, 2);
  });

  it("restores one earlier revision and moves the counter forward", async () => {
    const { store, backup } = await populate();
    await assert.rejects(runRestore(store, backup, { key: DOC_KEYS.parts, revision: 32 }), /--overwrite/);
    await runRestore(store, backup, { key: DOC_KEYS.parts, revision: 32, overwrite: true });
    assert.equal((await read<{ revision: number }>(store, DOC_KEYS.parts)).revision, 34);
    await assert.rejects(runRestore(store, backup, { key: DOC_KEYS.parts, revision: 5 }), /no ngc-parts-board/);
  });

  it("refuses to cross environments", async () => {
    const { backup } = await populate();
    await fake.reset();
    await assert.rejects(runRestore(await test(), backup), /Refusing/);
  });
});
