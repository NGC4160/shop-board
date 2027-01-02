import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import * as threadsApi from "../../app/api/manager/threads/route.ts";
import * as peopleApi from "../../app/api/people/route.ts";
import * as stockApi from "../../app/api/stock/route.ts";
import * as bootstrapApi from "../../app/api/tech/bootstrap/route.ts";
import * as invitesApi from "../../app/api/tech/invites/route.ts";
import * as sessionApi from "../../app/api/tech/session/route.ts";
import { addPerson, readPeopleDocument, removalProblem, setAccess, setPermission, updatePerson, type PeopleDocument } from "../people/people.ts";
import { can, defaultPermissions, flipPermission, PERMISSION_KEYS, type Permission } from "../people/permissions.ts";
import { resetPeopleStoreForTests } from "../people/store.ts";
import { startMonthlyCount } from "../stock/monthly.ts";
import { SAMPLE_IMPORT_CSV, sampleStockDocument } from "../stock/sample.ts";
import { resetStockStoreForTests } from "../stock/store.ts";
import { buildExport, shareableExport } from "../supabase/backup.ts";
import { DOC_KEYS, openTarget, storedDoc } from "../supabase/cli.ts";
import { setSupabaseFetchForTests, type SupabaseStore } from "../supabase/client.ts";
import { fakeSupabase, liveEnv, raceOnce, type FakeSupabase } from "../testing/fake-supabase.ts";
import { useEnv } from "../testing/fakes.ts";
import { issueInvite } from "./invites.ts";
import { canSeeJob } from "./request-auth.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "./session.ts";

const env = { NODE_ENV: "test", TECH_APP_EMAIL_RYAN_WHITE: "one@example.test" } as NodeJS.ProcessEnv;
const seed = readPeopleDocument(null, env);
const [admin, admin2, tech] = seed.people;
const newbie = { name: "Pat Example", email: "Pat@Example.test", role: "tech", hcpName: "Pat E" };

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  assert.ok(result.ok, JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}
function refused(result: { ok: boolean; error?: string }, pattern: RegExp) {
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", pattern);
}

describe("permissions", () => {
  it("default to how the app worked before", () => {
    const on = (role: string) => PERMISSION_KEYS.filter((key) => can(role, key));
    assert.deepEqual(on("admin"), PERMISSION_KEYS);
    assert.deepEqual(on("tech"), ["editVendors"]);
    assert.deepEqual(on("office"), ["seeCosts", "editVendors"]);
    assert.deepEqual(on("service_manager"), ["seeCosts", "editVendors"]);
    assert.deepEqual(on(""), []);
  });

  it("carry linked permissions along", () => {
    const on = flipPermission(defaultPermissions("tech"), "importStock", true);
    assert.ok(on.importStock && on.seeCosts);
    assert.equal(flipPermission(on, "seeCosts", false).importStock, false);
    assert.ok(flipPermission(defaultPermissions("tech"), "runCounts", true).seeExpected);
  });

  it("keep managing people with admins only", () => {
    refused(setPermission(seed, "admin", "managePeople", false, admin), /cannot be changed/);
    refused(setPermission(seed, "tech", "managePeople", true, admin), /cannot be changed/);
    const tampered = readPeopleDocument({ ...seed, permissions: { admin: { managePeople: false }, tech: { managePeople: true, importStock: true } } }, env);
    assert.equal(tampered.permissions.admin.managePeople, true);
    assert.equal(tampered.permissions.tech.managePeople, false);
    assert.equal(tampered.permissions.tech.importStock, false);
  });

  it("log who changed what and when", () => {
    const { doc } = ok(setPermission(seed, "tech", "seeCosts", true, admin, 77));
    assert.deepEqual({ ...doc.history[0], id: "" }, { id: "", at: 77, actorId: admin.id, actorName: admin.name, what: 'Turned on "See costs and inventory value" for Tech' });
    refused(setPermission(doc, "tech", "seeCosts", true, admin), /Nothing changed/);
    refused(setPermission(doc, "tech", "editItems", true, tech), /Only an admin/);
  });
});

describe("people", () => {
  it("start from the six known people with emails from settings", () => {
    assert.equal(seed.people.length, 6);
    assert.equal(admin.email, "one@example.test");
    const stored = { ...seed, people: seed.people.map((p) => ({ ...p, email: "" })) };
    assert.equal(readPeopleDocument(stored, env).people[0].email, "one@example.test");
  });

  it("never lock admins out over an empty or damaged list", () => {
    for (const raw of [null, {}, { people: [] }, { people: "x" }, { people: [null, { id: "a" }] }]) assert.deepEqual(readPeopleDocument(raw, env).people, seed.people);
    const none = readPeopleDocument({ people: seed.people.map((p) => ({ ...p, active: p.role !== "admin" })) }, env);
    assert.equal(none.people.filter((p) => p.active && p.role === "admin").length, 2);
  });

  it("adds, edits, and validates", () => {
    const { doc, value } = ok(addPerson(seed, newbie, admin, 5));
    assert.deepEqual([value.email, value.role, value.hcpName, value.active], ["pat@example.test", "tech", "Pat E", true]);
    assert.equal(doc.history[0].what, "Added Pat Example as Tech");
    refused(addPerson(doc, newbie, admin), /already uses that email/);
    refused(addPerson(doc, { ...newbie, name: "" }, admin), /Enter a name/);
    refused(addPerson(doc, { ...newbie, email: "nope" }, admin), /work email like/);
    refused(addPerson(doc, { ...newbie, email: "b@example.test", role: "boss" }, admin), /Choose a role/);
    refused(addPerson(doc, newbie, tech), /Only an admin/);
    const edited = ok(updatePerson(doc, value.id, { role: "office", email: "new@example.test" }, admin, 6));
    assert.equal(edited.value.role, "office");
    assert.doesNotMatch(edited.doc.history[1].what, /@/);
    refused(updatePerson(doc, value.id, { role: "tech" }, admin), /Nothing changed/);
    assert.equal(canSeeJob({ ...value, hcpName: "" }, [""]), false);
  });

  it("always keeps one active admin", () => {
    const one = ok(setAccess(seed, admin2.id, false, admin)).doc;
    refused(setAccess(one, admin.id, false, admin), /At least one admin/);
    refused(updatePerson(one, admin.id, { role: "tech" }, admin), /At least one admin/);
    assert.match(removalProblem(one, admin, admin2), /At least one admin/);
    refused(setAccess(one, admin.id, false, admin2), /Only an admin/);
  });

  it("stops admins locking themselves out", () => {
    refused(setAccess(seed, admin.id, false, admin), /your own access/);
    refused(updatePerson(seed, admin.id, { role: "office" }, admin), /your own access/);
  });

  it("turns access off without deleting, and back on", () => {
    const off = ok(setAccess(seed, tech.id, false, admin, 9));
    assert.equal(off.doc.people.length, 6);
    assert.deepEqual([off.value.active, off.value.deactivatedAt, off.value.sessionVersion], [false, 9, 1]);
    const on = ok(setAccess(off.doc, tech.id, true, admin, 10));
    assert.deepEqual([on.value.active, on.value.sessionVersion], [true, 1]);
    assert.deepEqual(on.doc.history.map((row) => row.what), [`Turned off access for ${tech.name}`, `Turned on access for ${tech.name}`]);
  });
});

type Handler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const FUSE = "sample-fuse-10a";
const cookieFor = (id: string) => `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(id))}`;
const req = (cookie: string, body?: unknown, method = body ? "POST" : "GET", url = "/x") =>
  new Request(`http://localhost${url}`, { method, headers: { cookie, "idempotency-key": Math.random().toString(36) }, body: body ? JSON.stringify(body) : undefined });
const ctx = (id = FUSE) => ({ params: Promise.resolve({ id }) });

/** Every stock write. `null` means anyone signed in. */
const WRITES: { route: string; method: string; needs: Permission | null; body: object; count?: boolean }[] = [
  { route: "", method: "POST", needs: "editItems", body: { name: "New" } },
  { route: "items/[id]", method: "PATCH", needs: "editItems", body: { name: "Renamed" } },
  { route: "items/[id]", method: "DELETE", needs: "editItems", body: {} },
  { route: "categories", method: "POST", needs: "editItems", body: { action: "add", kind: "part", name: "Brakes" } },
  { route: "items/[id]/cross-refs", method: "POST", needs: "editVendors", body: { action: "add", partNumber: "Z-1" } },
  { route: "items/[id]/receive", method: "POST", needs: "editVendors", body: { qty: 1, newVendor: { vendor: "Acme" } } },
  { route: "items/[id]/count", method: "POST", needs: "editVendors", body: { counted: 1, newVendor: { vendor: "Acme" } } },
  { route: "items/[id]/receive", method: "POST", needs: null, body: { qty: 1 } },
  { route: "items/[id]/use", method: "POST", needs: null, body: { qty: 1 } },
  { route: "items/[id]/count", method: "POST", needs: null, body: { counted: 1 } },
  { route: "undo", method: "POST", needs: null, body: { movementId: "nope" } },
  { route: "import/preview", method: "POST", needs: "importStock", body: { csv: SAMPLE_IMPORT_CSV } },
  { route: "import/commit", method: "POST", needs: "importStock", body: { csv: SAMPLE_IMPORT_CSV, confirm: true } },
  { route: "settings", method: "PATCH", needs: "changeSettings", body: { blindCount: false } },
  { route: "count", method: "POST", needs: "runCounts", body: {} },
  { route: "count/[id]", method: "POST", needs: null, body: { action: "count", itemId: FUSE, counted: 3 }, count: true },
  { route: "count/[id]", method: "POST", needs: "runCounts", body: { action: "skip-supplies" }, count: true },
  { route: "count/[id]/finish", method: "POST", needs: "runCounts", body: { confirm: true }, count: true },
];

describe("people over the API", () => {
  let fake: FakeSupabase;
  let store: SupabaseStore;
  let restore = () => {};
  const boss = () => cookieFor(admin.id);
  const worker = () => cookieFor(tech.id);
  const manage = (body: object, cookie = boss()) => peopleApi.POST(req(cookie, body));
  const handler = async (route: string, method: string) => ((await import(path.resolve("app/api/stock", route, "route.ts"))) as Record<string, Handler>)[method];
  const signIn = async (invite: string) => {
    const response = await sessionApi.POST(req("", { invite }));
    return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "" };
  };
  const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;

  before(async () => {
    fake = await fakeSupabase();
    setSupabaseFetchForTests(fake.fetcher);
    restore = useEnv({ ...liveEnv, TECH_APP_SESSION_SECRET: "s", TECH_APP_BOOTSTRAP_SECRET: "boot", TECH_APP_EMAIL_RYAN_WHITE: "one@example.test", TECH_APP_EMAIL_CHRISTINE_WHITE: "two@example.test" });
  });
  after(async () => {
    restore();
    setSupabaseFetchForTests(null);
    await fake.close();
  });
  beforeEach(async () => {
    await fake.reset();
    resetStockStoreForTests();
    resetPeopleStoreForTests();
    store = await openTarget("live", liveEnv);
  });

  it("covers every stock write route", () => {
    const found = (readdirSync("app/api/stock", { recursive: true }) as string[])
      .filter((file) => file.endsWith("route.ts"))
      .flatMap((file) => [...readFileSync(path.join("app/api/stock", file), "utf8").matchAll(/export async function (POST|PATCH|PUT|DELETE)/g)].map((m) => `${m[1]} ${path.dirname(file).replace(/^\.$/, "")}`));
    assert.deepEqual([...new Set(WRITES.map((w) => `${w.method} ${w.route}`))].sort(), found.sort());
  });

  for (const write of WRITES) {
    it(`${write.method} /api/stock/${write.route} needs ${write.needs ?? "only a sign-in"}`, async () => {
      const call = await handler(write.route, write.method);
      let doc = sampleStockDocument(1);
      let id = FUSE;
      if (write.count) {
        const started = ok(startMonthlyCount(doc, admin, {}, 5));
        doc = started.doc;
        id = started.value.id;
      }
      await store.write(DOC_KEYS.stock, doc, null);
      const send = (cookie: string) => call(req(cookie, write.body, write.method), ctx(id));
      assert.equal((await send("")).status, 401);
      if (write.needs) {
        if (defaultPermissions("tech")[write.needs]) assert.equal((await manage({ action: "permission", role: "tech", permission: write.needs, on: false })).status, 200);
        assert.equal((await send(worker())).status, 403);
        assert.equal((await manage({ action: "permission", role: "tech", permission: write.needs, on: true })).status, 200);
      }
      const allowed = await send(worker());
      assert.ok(![401, 403].includes(allowed.status) && allowed.status < 500, `${allowed.status} ${await allowed.text()}`);
      await manage({ action: "deactivate", id: tech.id });
      assert.equal((await send(worker())).status, 401);
    });
  }

  it("applies role and permission changes on the next request", async () => {
    await store.write(DOC_KEYS.stock, sampleStockDocument(1), null);
    const cookie = worker();
    const list = async () => (await stockApi.GET(req(cookie))).json();
    assert.equal((await list()).items[0].unitCostCents, null);
    await manage({ action: "permission", role: "tech", permission: "seeCosts", on: true });
    assert.equal(typeof (await list()).items[0].unitCostCents, "number");
    assert.equal((await threadsApi.GET(req(cookie))).status, 403);
    await manage({ action: "update", id: tech.id, role: "office" });
    assert.equal((await threadsApi.GET(req(cookie))).status, 200);
    await manage({ action: "permission", role: "office", permission: "seeCosts", on: false });
    await manage({ action: "permission", role: "office", permission: "editItems", on: true });
    const edit = await handler("items/[id]", "PATCH");
    await edit(req(cookie, { name: "X", unitCostCents: 1 }, "PATCH"), ctx());
    const stored = storedDoc(await store.read(DOC_KEYS.stock)) as unknown as ReturnType<typeof sampleStockDocument>;
    assert.deepEqual([stored.items[0].name, stored.items[0].unitCostCents], ["X", 85]);
  });

  it("shows expected numbers only with permission", async () => {
    const started = ok(startMonthlyCount(sampleStockDocument(1), admin, {}, 5));
    await store.write(DOC_KEYS.stock, started.doc, null);
    const get = await handler("count/[id]", "GET");
    const post = await handler("count/[id]", "POST");
    const peek = async () => (await get(req(worker(), undefined, "GET", "/x?reveal=1"), ctx(started.value.id))).json();
    const save = async () => (await post(req(worker(), { action: "pause", reveal: true }), ctx(started.value.id))).json();
    assert.equal((await peek()).session.lines[0].expectedQty, null);
    assert.equal((await save()).session.lines[0].expectedQty, null);
    await manage({ action: "permission", role: "tech", permission: "seeExpected", on: true });
    const seen = await peek();
    assert.equal(typeof seen.session.lines[0].expectedQty, "number");
    assert.equal(seen.review, undefined);
    assert.equal(typeof (await save()).session.lines[0].expectedQty, "number");
  });

  it("is for admins only and writes nothing on read", async () => {
    assert.equal((await peopleApi.GET(req(""))).status, 401);
    assert.equal((await peopleApi.GET(req(worker()))).status, 403);
    assert.equal((await manage({ action: "add", ...newbie }, worker())).status, 403);
    const view = await (await peopleApi.GET(req(boss()))).json();
    assert.equal(view.people.length, 6);
    assert.equal(fake.writes().length, 0);
    const me = await (await sessionApi.GET(req(boss()))).json();
    assert.equal(me.person.permissions.managePeople, true);
  });

  it("adds a person, signs them in once, and ends their sessions", async () => {
    const { added } = await (await manage({ action: "add", ...newbie })).json();
    const first = tokenOf((await (await manage({ action: "invite", id: added })).json()).invite.link);
    const second = tokenOf((await (await manage({ action: "invite", id: added })).json()).invite.link);
    assert.equal((await signIn(first)).status, 401);
    const session = await signIn(second);
    assert.equal(session.status, 200);
    assert.equal((await signIn(second)).status, 401);
    assert.equal((await stockApi.GET(req(session.cookie))).status, 200);

    const spare = tokenOf((await (await manage({ action: "invite", id: added })).json()).invite.link);
    const off = await (await manage({ action: "deactivate", id: added })).json();
    assert.equal(off.people.find((p: { id: string }) => p.id === added).active, false);
    assert.equal((await stockApi.GET(req(session.cookie))).status, 401);
    assert.equal((await (await sessionApi.GET(req(session.cookie))).json()).person, null);
    assert.equal((await signIn(spare)).status, 401);
    assert.equal((await signIn((await issueInvite(added)).token)).status, 401);
    assert.equal((await manage({ action: "invite", id: added })).status, 400);
    assert.equal((await invitesApi.POST(req(boss(), { personId: added }))).status, 400);

    await manage({ action: "reactivate", id: added });
    assert.equal((await stockApi.GET(req(session.cookie))).status, 401);
    const again = await signIn(tokenOf((await (await manage({ action: "invite", id: added })).json()).invite.link));
    assert.equal((await stockApi.GET(req(again.cookie))).status, 200);

    const stored = storedDoc(await store.read(DOC_KEYS.people)) as unknown as PeopleDocument;
    assert.equal(stored.history.length, 7);
    assert.ok(stored.history.every((row) => row.actorId === admin.id && row.at > 0));
    const shared = JSON.stringify(shareableExport(buildExport(await store.snapshot(), store.ref)));
    assert.doesNotMatch(shared, /example\.test/);
  });

  it("keeps an admin when two admins remove each other at once", async () => {
    await store.write(DOC_KEYS.people, readPeopleDocument(null), null);
    raceOnce(fake, (doc) => ok(setAccess(readPeopleDocument(doc), admin.id, false, admin2)).doc);
    const quiet = console.error;
    console.error = () => undefined;
    try {
      assert.equal((await manage({ action: "deactivate", id: admin2.id })).status, 403);
    } finally {
      console.error = quiet;
    }
    const last = await manage({ action: "update", id: admin2.id, role: "tech" }, cookieFor(admin2.id));
    assert.equal(last.status, 409);
    assert.match((await last.json()).error, /At least one admin/);
  });

  it("still lets the first admin in with an empty people list", async () => {
    await store.write(DOC_KEYS.people, { people: [] }, null);
    const boot = (email: string) => bootstrapApi.POST(new Request("http://localhost/x", { method: "POST", headers: { authorization: "Bearer boot" }, body: JSON.stringify({ email }) }));
    const session = await signIn(tokenOf((await (await boot("one@example.test")).json()).link));
    assert.equal(session.status, 200);
    await manage({ action: "deactivate", id: admin2.id }, session.cookie);
    assert.equal((await boot("two@example.test")).status, 403);
  });
});
