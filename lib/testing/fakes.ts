import type { BlobClient } from "@/lib/blob-store";
import type { PollEnv, PollEvent } from "@/lib/poller";

/** Manual clock, visibility, and network state for poller tests. */
export function fakePollEnv(start: { visible?: boolean; online?: boolean } = {}) {
  let now = 1_000_000;
  let visible = start.visible ?? true;
  let online = start.online ?? true;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const listeners = new Set<(event: PollEvent) => void>();
  const settle = async () => {
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const emit = async (event: PollEvent) => {
    listeners.forEach((listener) => listener(event));
    await settle();
  };
  const env: PollEnv = {
    now: () => now,
    setTimer(run, ms) {
      const id = nextId++;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimer: (id) => void timers.delete(id as number),
    isVisible: () => visible,
    isOnline: () => online,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return {
    env,
    settle,
    pending: () => timers.size,
    listeners: () => listeners.size,
    async advance(ms: number) {
      const end = now + ms;
      await settle();
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].run();
        await settle();
      }
      now = end;
    },
    async setVisible(value: boolean) {
      visible = value;
      await emit("visibility");
    },
    async setOnline(value: boolean) {
      online = value;
      await emit(value ? "online" : "offline");
    },
  };
}

export type BlobCall = { op: "get" | "put"; path: string; token?: string; storeId?: string; useCache?: boolean; ifNoneMatch?: string };

/** In-memory stand-in for @vercel/blob that records every call. */
export function fakeBlob() {
  const objects = new Map<string, { body: string | Buffer; etag: string }>();
  const stale = new Map<string, { body: string | Buffer; etag: string }>();
  const calls: BlobCall[] = [];
  let counter = 0;
  let failing = false;
  const save = (path: string, body: string | Buffer) => {
    counter += 1;
    objects.set(path, { body, etag: `"e${counter}"` });
  };
  const client: BlobClient = {
    async get(path, options) {
      calls.push({ op: "get", path, token: options.token, storeId: options.storeId, useCache: options.useCache, ifNoneMatch: options.ifNoneMatch });
      if (failing) throw new Error("Vercel Blob: Failed to fetch blob: 403 Forbidden");
      const found = (options.useCache ? stale.get(path) : undefined) ?? objects.get(path);
      if (!found) return null;
      if (options.ifNoneMatch === found.etag) return { statusCode: 304, stream: null, blob: { etag: found.etag } };
      const stream = new Response(typeof found.body === "string" ? found.body : new Uint8Array(found.body)).body;
      return { statusCode: 200, stream, blob: { etag: found.etag } };
    },
    async put(path, body, options) {
      calls.push({ op: "put", path, token: options.token, storeId: options.storeId });
      if (failing) throw new Error("Vercel Blob: store suspended");
      save(path, body);
      return {};
    },
  };
  return {
    client,
    calls,
    reads: () => calls.filter((call) => call.op === "get"),
    originReads: () => calls.filter((call) => call.op === "get" && call.useCache === false),
    writes: () => calls.filter((call) => call.op === "put"),
    seed: (path: string, doc: unknown) => save(path, JSON.stringify(doc)),
    json: (path: string) => JSON.parse(String(objects.get(path)?.body ?? "null")),
    /** Freeze what CDN reads return for this path. */
    freezeCdn: (path: string) => void stale.set(path, objects.get(path)!),
    thawCdn: () => stale.clear(),
    fail: (value: boolean) => void (failing = value),
  };
}

const ENV_KEYS = [
  "STORAGE_BACKEND",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_PROJECT_REF_LIVE",
  "TECH_APP_BOOTSTRAP_SECRET",
  "TECH_APP_EMAIL_RYAN_WHITE",
  "TECH_APP_EMAIL_CHRISTINE_WHITE",
  "CRON_SECRET",
  "VERCEL",
  "VERCEL_ENV",
  "BLOB_READ_WRITE_TOKEN",
  "BLOB_STORE_ID",
  "PREVIEW_BLOB_READ_WRITE_TOKEN",
  "PREVIEW_BLOB_STORE_ID",
  "LIVE_BLOB_STORE_ID",
  "STOCK_DATA_DIR",
  "STOCK_SEED_SAMPLE",
  "STOCK_BLOB_PATH",
  "MANAGER_DATA_DIR",
  "MANAGER_SAMPLE_THREADS",
  "TECH_INVITE_DATA_DIR",
  "TECH_APP_MOCK",
  "TECH_APP_SESSION_SECRET",
  "PARTS_WRITE_TOKEN",
  "HOUSECALL_PRO_API_KEY",
  "HCP_API_KEY",
];

/** Replaces the storage environment. Call the returned function to restore it. */
export function useEnv(values: Record<string, string>): () => void {
  const saved = ENV_KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, values);
  return () => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}
