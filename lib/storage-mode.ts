/**
 * Decides which storage a deployment may touch. Only VERCEL_ENV=production
 * may use the live Blob store. Every other Vercel environment uses a separate
 * preview store, or read-only sample data when none is configured.
 */

type Env = Record<string, string | undefined>;

export type BlobAuth = { token: string; storeId: string } | { storeId: string };

export type StorageMode =
  | { kind: "live" }
  | { kind: "local" }
  | { kind: "preview"; auth: BlobAuth; storeId: string }
  | { kind: "readonly"; reason: string };

/** The live ngc-shop-board store. Refused on previews even when BLOB_* is unset there. */
const KNOWN_LIVE_STORE_IDS = ["u960jgkd6m8rzkzn"];

export const READ_ONLY_MESSAGE =
  "This preview is read-only. It shows sample data and cannot save changes until a separate preview store is set up.";

export class ReadOnlyStorageError extends Error {
  constructor() {
    super(READ_ONLY_MESSAGE);
    this.name = "ReadOnlyStorageError";
  }
}

function read(env: Env, key: string): string {
  return env[key]?.trim() ?? "";
}

function normalizeStoreId(id: string): string {
  return id.trim().replace(/^store_/, "");
}

/** Read-write tokens look like vercel_blob_rw_<storeId>_<secret>. */
export function storeIdFromToken(token: string): string {
  const match = /^vercel_blob_rw_([A-Za-z0-9]+)_.+$/.exec(token.trim());
  return match ? match[1] : "";
}

export function resolveStorageMode(env: Env = process.env): StorageMode {
  const vercelEnv = read(env, "VERCEL_ENV");
  if (vercelEnv === "production") return { kind: "live" };

  const liveToken = read(env, "BLOB_READ_WRITE_TOKEN");
  const liveStoreId = read(env, "BLOB_STORE_ID");
  const onVercel = vercelEnv !== "" || read(env, "VERCEL") === "1";
  if (!onVercel && !liveToken && !liveStoreId) return { kind: "local" };

  const liveIds = new Set(KNOWN_LIVE_STORE_IDS);
  for (const id of [storeIdFromToken(liveToken), normalizeStoreId(liveStoreId), normalizeStoreId(read(env, "LIVE_BLOB_STORE_ID"))]) {
    if (id) liveIds.add(id.toLowerCase());
  }

  const token = read(env, "PREVIEW_BLOB_READ_WRITE_TOKEN");
  const configuredId = normalizeStoreId(read(env, "PREVIEW_BLOB_STORE_ID"));
  if (!token && !configuredId) return { kind: "readonly", reason: "No separate preview store is configured" };

  const storeId = token ? storeIdFromToken(token) : configuredId;
  if (!/^[A-Za-z0-9]+$/.test(storeId)) return { kind: "readonly", reason: "The preview store setting is not valid" };
  if (token && configuredId && configuredId.toLowerCase() !== storeId.toLowerCase()) {
    return { kind: "readonly", reason: "The preview store settings do not match" };
  }
  if ((token && token === liveToken) || liveIds.has(storeId.toLowerCase())) {
    return { kind: "readonly", reason: "The preview store setting points at the live store" };
  }
  return { kind: "preview", storeId, auth: token ? { token, storeId } : { storeId } };
}

export function isReadOnlyStorage(env: Env = process.env): boolean {
  return resolveStorageMode(env).kind === "readonly";
}

/** True for any deployment that must stay off the live store. */
export function isIsolatedStorage(env: Env = process.env): boolean {
  const { kind } = resolveStorageMode(env);
  return kind === "preview" || kind === "readonly";
}

export function assertWritableStorage(env: Env = process.env): void {
  if (isReadOnlyStorage(env)) throw new ReadOnlyStorageError();
}

export function readOnlyResponse(): Response {
  return Response.json(
    { ok: false, readOnly: true, error: READ_ONLY_MESSAGE },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

/** Returns a 403 for write handlers on a read-only preview, otherwise null. */
export function readOnlyGuard(): Response | null {
  return isReadOnlyStorage() ? readOnlyResponse() : null;
}
