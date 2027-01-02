import { AsyncLocalStorage } from "node:async_hooks";
import { assertWritableStorage, resolveStorageMode } from "@/lib/storage-mode";
import { createSupabaseStore, type SupabaseStore } from "@/lib/supabase/client";
import { jsonbSafe } from "@/lib/supabase/json";

/**
 * The only door to shared storage. STORAGE_BACKEND picks Vercel Blob (the
 * default, and the only use of @vercel/blob) or Supabase. Credentials come
 * from the storage mode, so a preview can never reach live storage.
 */

type Auth = { token?: string; storeId?: string };
type GetOptions = { access: "private"; useCache: boolean; ifNoneMatch?: string } & Auth;
type PutOptions = {
  access: "private";
  addRandomSuffix: false;
  allowOverwrite: true;
  contentType: string;
} & Auth;

export type BlobClient = {
  get(
    pathname: string,
    options: GetOptions,
  ): Promise<{ statusCode: number; stream: ReadableStream<Uint8Array> | null; blob?: { etag?: string } } | null>;
  put(pathname: string, body: string | Buffer, options: PutOptions): Promise<unknown>;
};

let testClient: BlobClient | null = null;

/** Test helper. */
export function setBlobClientForTests(client: BlobClient | null) {
  testClient = client;
}

async function client(): Promise<BlobClient> {
  if (testClient) return testClient;
  return (await import("@vercel/blob")) as unknown as BlobClient;
}

function authFor(): Auth {
  const mode = resolveStorageMode();
  if (mode.kind === "live") {
    if (mode.error) throw new Error(mode.error);
    return {};
  }
  // Explicit credentials stop the SDK from reading BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN.
  if (mode.kind === "preview") return { ...mode.auth };
  throw new Error("Blob storage is not available on this deployment");
}

/** Whether this deployment reads and writes shared storage at all. */
export function usesBlob(): boolean {
  const mode = resolveStorageMode();
  if (mode.kind === "live") return Boolean(mode.supabase || mode.error || process.env.BLOB_READ_WRITE_TOKEN?.trim());
  return mode.kind === "preview";
}

/** True when writes are compare-and-set and the database keeps history. */
export function usesSupabase(): boolean {
  const mode = resolveStorageMode();
  return (mode.kind === "live" || mode.kind === "preview") && Boolean(mode.supabase);
}

function supabaseStore(): SupabaseStore | null {
  const mode = resolveStorageMode();
  if ((mode.kind === "live" || mode.kind === "preview") && mode.supabase) return createSupabaseStore(mode.supabase);
  return null;
}

export const WRITE_ATTEMPTS = 5;

export class WriteConflictError extends Error {
  constructor(readonly key: string) {
    super(`${key} changed while saving`);
    this.name = "WriteConflictError";
  }
}

type Scope = { seen: Map<string, number | null>; conflict: WriteConflictError | null; open: boolean };
const scopes = new AsyncLocalStorage<Scope>();

function currentScope(): Scope | null {
  const scope = scopes.getStore();
  return scope?.open ? scope : null;
}

export function inWriteScope(): boolean {
  return currentScope() !== null;
}

/**
 * Runs a read-modify-write. Each write inside it succeeds only if the document
 * is still at the revision this task read. Otherwise the whole task runs again
 * on fresh data, so callers get the same results as serialized writes.
 * Tasks must be safe to repeat. On Blob the task runs once.
 */
export async function withWriteRetry<T>(task: () => Promise<T>): Promise<T> {
  if (!usesSupabase() || currentScope()) return task();
  for (let attempt = 1; ; attempt += 1) {
    const scope: Scope = { seen: new Map(), conflict: null, open: true };
    let outcome: { value: T } | { error: unknown };
    try {
      outcome = { value: await scopes.run(scope, task) };
    } catch (error) {
      outcome = { error };
    } finally {
      scope.open = false;
    }
    // Route handlers turn the conflict into an error response, so check the scope too.
    if (!scope.conflict || attempt >= WRITE_ATTEMPTS) {
      if ("error" in outcome) throw outcome.error;
      return outcome.value;
    }
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt));
  }
}

const etagFor = (revision: number) => `"r${revision}"`;

function revisionFromEtag(etag: string | undefined): number | null {
  const match = /^"r(\d+)"$/.exec(etag ?? "");
  return match ? Number(match[1]) : null;
}

export type BlobRead = { status: "ok"; stream: ReadableStream<Uint8Array>; etag: string } | { status: "unchanged" } | { status: "missing" };

/**
 * `fresh` reads origin storage, which costs a Blob operation. Otherwise the
 * read goes through the Blob CDN cache, which can lag a write by up to 60s.
 * Supabase reads are always current.
 */
export async function getBlob(pathname: string, options: { fresh?: boolean; ifNoneMatch?: string } = {}): Promise<BlobRead> {
  const store = supabaseStore();
  if (store) {
    const scope = currentScope();
    const result = await store.read(pathname, scope ? null : revisionFromEtag(options.ifNoneMatch));
    scope?.seen.set(pathname, result.revision);
    if (result.status === "missing") return { status: "missing" };
    if (result.status === "unchanged") return { status: "unchanged" };
    return { status: "ok", stream: new Response(JSON.stringify(result.doc)).body!, etag: etagFor(result.revision) };
  }
  const auth = authFor();
  const blob = await client();
  const result = await blob.get(pathname, {
    access: "private",
    useCache: options.fresh === false,
    ...(options.ifNoneMatch ? { ifNoneMatch: options.ifNoneMatch } : {}),
    ...auth,
  });
  if (result?.statusCode === 304) return { status: "unchanged" };
  if (!result || result.statusCode !== 200 || !result.stream) return { status: "missing" };
  return { status: "ok", stream: result.stream, etag: result.blob?.etag ?? "" };
}

export async function getBlobText(pathname: string): Promise<string | null> {
  const result = await getBlob(pathname);
  if (result.status !== "ok") return null;
  const text = await new Response(result.stream).text();
  return text.trim() ? text : null;
}

export async function getBlobBytes(pathname: string): Promise<Buffer | null> {
  const store = supabaseStore();
  if (store) return store.getPhoto(pathname);
  const result = await getBlob(pathname);
  if (result.status !== "ok") return null;
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

async function putDocument(store: SupabaseStore, key: string, body: string): Promise<void> {
  const doc = jsonbSafe(JSON.parse(body) as unknown);
  const scope = currentScope();
  if (scope?.seen.has(key)) {
    const result = await store.write(key, doc, scope.seen.get(key) ?? null);
    if (result.status === "conflict") {
      scope.conflict = new WriteConflictError(key);
      throw scope.conflict;
    }
    scope.seen.set(key, result.revision);
    return;
  }
  // Nothing was read first, so this write replaces the whole document.
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const current = await store.read(key);
    const result = await store.write(key, doc, current.revision);
    if (result.status === "ok") {
      scope?.seen.set(key, result.revision);
      return;
    }
  }
  throw new WriteConflictError(key);
}

export async function putBlob(pathname: string, body: string | Buffer, contentType = "application/json"): Promise<void> {
  assertWritableStorage();
  const store = supabaseStore();
  if (store) {
    if (typeof body === "string") await putDocument(store, pathname, body);
    else await store.putPhoto(pathname, body, contentType);
    return;
  }
  const auth = authFor();
  const blob = await client();
  await blob.put(pathname, body, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType,
    ...auth,
  });
}

/**
 * Creates a document unless another writer got there first. Returns false when
 * one already exists, or retries the task inside withWriteRetry. On Blob this
 * is a plain write.
 */
export async function createBlobIfAbsent(pathname: string, body: string): Promise<boolean> {
  assertWritableStorage();
  const store = supabaseStore();
  if (!store) {
    await putBlob(pathname, body);
    return true;
  }
  const scope = currentScope();
  let expected: number | null;
  if (scope?.seen.has(pathname)) {
    expected = scope.seen.get(pathname) ?? null;
  } else {
    const current = await store.read(pathname);
    if (current.status !== "missing") return false;
    expected = current.revision;
  }
  const result = await store.write(pathname, jsonbSafe(JSON.parse(body) as unknown), expected);
  if (result.status === "conflict") {
    if (scope) {
      scope.conflict = new WriteConflictError(pathname);
      throw scope.conflict;
    }
    return false;
  }
  scope?.seen.set(pathname, result.revision);
  return true;
}

/**
 * Read-only access to the old Blob store for scripts/merge-blob-backfill.ts.
 * The app never calls this.
 */
export async function readLegacyBlob(pathname: string, token: string): Promise<Buffer | null> {
  if (!token) throw new Error("A Blob token is required");
  const blob = await client();
  const result = await blob.get(pathname, { access: "private", useCache: false, token });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}
