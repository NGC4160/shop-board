import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { Fetcher } from "@/lib/supabase/client";

export const LIVE_REF = "liveprojectaaaaaaaaa";
export const TEST_REF = "testprojectbbbbbbbbb";
export const FAKE_KEY = "sb_secret_fake_for_tests";

export const liveEnv = {
  STORAGE_BACKEND: "supabase",
  VERCEL: "1",
  VERCEL_ENV: "production",
  SUPABASE_URL: `https://${LIVE_REF}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY,
  SUPABASE_PROJECT_REF_LIVE: LIVE_REF,
};

export const previewEnv = { ...liveEnv, VERCEL_ENV: "preview", SUPABASE_URL: `https://${TEST_REF}.supabase.co` };

const MIGRATIONS = path.join(process.cwd(), "supabase/migrations");

export function migrationFiles(direction: "up" | "down" = "up"): string[] {
  const dir = direction === "up" ? MIGRATIONS : path.join(MIGRATIONS, "rollback");
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
    .map((file) => path.join(dir, file));
  return direction === "up" ? files : files.reverse();
}

/** The roles, default grants, and storage table a Supabase project starts with. */
const SUPABASE_BASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
`;

export async function migratedDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_BASE);
  for (const file of migrationFiles()) await db.exec(readFileSync(file, "utf8"));
  return db;
}

export type RpcCall = { name: string; args: Record<string, unknown>; host: string };

/**
 * Real Postgres (PGlite) running the migrations, behind a stand-in for the
 * Supabase REST and Storage endpoints. Calls run as service_role.
 */
export async function fakeSupabase() {
  const db = await migratedDb();
  const objects = new Map<string, { bytes: Uint8Array; type: string }>();
  const calls: RpcCall[] = [];
  const state: { beforeWrite: ((args: Record<string, unknown>) => Promise<void>) | null; failing: boolean } = {
    beforeWrite: null,
    failing: false,
  };

  async function rpc(name: string, args: Record<string, unknown>, role = "service_role"): Promise<unknown> {
    const names = Object.keys(args);
    if (![name, ...names].every((id) => /^[a-z0-9_]+$/.test(id))) throw new Error("bad rpc name");
    const params = names.map((id, index) => `${id} => $${index + 1}`).join(", ");
    const values = names.map((id) => (args[id] !== null && typeof args[id] === "object" ? JSON.stringify(args[id]) : args[id]));
    return db.transaction(async (tx) => {
      await tx.exec(`set local role ${role}`);
      const result = await tx.query<{ out: unknown }>(`select public.${name}(${params}) as out`, values);
      return result.rows[0].out;
    });
  }

  const fetcher: Fetcher = async (input, init) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    if (headers.get("apikey") !== FAKE_KEY) return Response.json({ message: "Invalid API key" }, { status: 401 });
    if (state.failing) return Response.json({ message: "unavailable" }, { status: 503 });
    const fn = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname)?.[1];
    if (fn) {
      const args = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push({ name: fn, args, host: url.host });
      if (fn === "ngc_write_document" && state.beforeWrite) await state.beforeWrite(args);
      try {
        return Response.json(await rpc(fn, args));
      } catch (error) {
        const { message, code } = error as { message: string; code?: string };
        return Response.json({ message, code }, { status: code === "42501" ? 403 : 400 });
      }
    }
    const object = /^\/storage\/v1\/object\/(.+)$/.exec(url.pathname)?.[1];
    if (object && init.method === "POST") {
      objects.set(object, { bytes: new Uint8Array(init.body as Uint8Array), type: headers.get("content-type") ?? "" });
      return Response.json({ Key: object });
    }
    if (object) {
      const found = objects.get(object);
      if (!found) return Response.json({ statusCode: "404", error: "not_found", message: "Object not found" }, { status: 400 });
      return new Response(new Uint8Array(found.bytes), { headers: { "content-type": found.type } });
    }
    return new Response("not found", { status: 404 });
  };

  return {
    db,
    fetcher,
    rpc,
    calls,
    objects,
    state,
    reads: () => calls.filter((call) => call.name === "ngc_read_document"),
    writes: () => calls.filter((call) => call.name === "ngc_write_document"),
    async reset() {
      await db.exec("truncate public.ngc_environment, public.ngc_document_history, public.ngc_documents, public.ngc_photos");
      objects.clear();
      calls.length = 0;
      state.beforeWrite = null;
      state.failing = false;
    },
    close: () => db.close(),
  };
}

export type FakeSupabase = Awaited<ReturnType<typeof fakeSupabase>>;

/** Makes another writer land just before the next app write. */
export function raceOnce(fake: FakeSupabase, change: (doc: Record<string, unknown> | null) => unknown) {
  fake.state.beforeWrite = async (args) => {
    fake.state.beforeWrite = null;
    const base = { p_environment: args.p_environment, p_key: args.p_key };
    const current = (await fake.rpc("ngc_read_document", base)) as { revision: number | null; doc?: Record<string, unknown> };
    await fake.rpc("ngc_write_document", { ...base, p_doc: change(current.doc ?? null), p_expected_revision: current.revision, p_source: "other" });
  };
}

/** A made-up unsigned JWT with the claims the guard inspects. */
export function fakeJwt(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "none" })}.${part(claims)}.sig`;
}
