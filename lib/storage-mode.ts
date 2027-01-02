/**
 * Decides which storage a deployment may touch. Only VERCEL_ENV=production
 * may use the live Blob store. Every other Vercel environment uses a separate
 * preview store, or read-only sample data when none is configured.
 */

type Env = Record<string, string | undefined>;

export type BlobAuth = { token: string; storeId: string } | { storeId: string };

export type SupabaseEnvironment = "live" | "test";

export type SupabaseTarget = { url: string; key: string; ref: string; environment: SupabaseEnvironment };

export type StorageMode =
  | { kind: "live"; supabase?: SupabaseTarget; error?: string }
  | { kind: "local" }
  | { kind: "preview"; auth: BlobAuth; storeId: string; supabase?: SupabaseTarget }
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

export function storageBackend(env: Env = process.env): "blob" | "supabase" | "invalid" {
  const value = read(env, "STORAGE_BACKEND").toLowerCase();
  if (value === "" || value === "blob") return "blob";
  return value === "supabase" ? "supabase" : "invalid";
}

/** Project ref from https://<ref>.supabase.co. Other hosts hide the ref and are refused. */
export function supabaseRefFromUrl(url: string): string {
  const match = /^https:\/\/([a-z0-9]{8,40})\.supabase\.co\/?$/i.exec(url.trim());
  return match ? match[1].toLowerCase() : "";
}

function jwtClaims(key: string): { ref?: unknown; role?: unknown } | null {
  const parts = key.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as unknown;
    return claims && typeof claims === "object" ? (claims as { ref?: unknown; role?: unknown }) : null;
  } catch {
    return null;
  }
}

/**
 * Checks the Supabase settings for one environment. Messages never include the key.
 * `live` needs the project named by SUPABASE_PROJECT_REF_LIVE when that is set.
 * `test` needs that setting and refuses the project it names.
 */
export function resolveSupabaseTarget(
  env: Env,
  environment: SupabaseEnvironment,
  options: { requireLiveRef?: boolean } = {},
): { ok: true; target: SupabaseTarget } | { ok: false; reason: string } {
  const fail = (reason: string) => ({ ok: false as const, reason });
  const url = read(env, "SUPABASE_URL");
  const key = read(env, "SUPABASE_SERVICE_ROLE_KEY");
  const liveRef = read(env, "SUPABASE_PROJECT_REF_LIVE").toLowerCase();
  if (!url || !key) return fail("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be set");
  const ref = supabaseRefFromUrl(url);
  if (!ref) return fail("SUPABASE_URL must look like https://<project-ref>.supabase.co");
  if (liveRef && !/^[a-z0-9]{8,40}$/.test(liveRef)) return fail("SUPABASE_PROJECT_REF_LIVE must be a project ref, not a URL");

  let keyRef = "";
  if (!key.startsWith("sb_secret_")) {
    const claims = jwtClaims(key);
    if (!claims || claims.role !== "service_role") {
      return fail("SUPABASE_SERVICE_ROLE_KEY must be a secret key (sb_secret_...) or a service_role key");
    }
    keyRef = typeof claims.ref === "string" ? claims.ref.toLowerCase() : "";
    if (keyRef && keyRef !== ref) return fail("SUPABASE_SERVICE_ROLE_KEY belongs to a different project than SUPABASE_URL");
  }

  if (environment === "test") {
    if (!liveRef) return fail("SUPABASE_PROJECT_REF_LIVE must be set outside production");
    if (ref === liveRef || keyRef === liveRef) return fail("The Supabase settings point at the live project");
  } else {
    if (!liveRef && options.requireLiveRef) return fail("SUPABASE_PROJECT_REF_LIVE must be set");
    if (liveRef && ref !== liveRef) return fail("SUPABASE_URL is not the project named by SUPABASE_PROJECT_REF_LIVE");
  }
  return { ok: true, target: { url: `https://${ref}.supabase.co`, key, ref, environment } };
}

function resolveSupabaseMode(env: Env): StorageMode {
  if (read(env, "VERCEL_ENV") === "production") {
    const live = resolveSupabaseTarget(env, "live");
    // Stay on Supabase and fail loudly. Never fall back to Blob or local files.
    return live.ok ? { kind: "live", supabase: live.target } : { kind: "live", error: live.reason };
  }
  const test = resolveSupabaseTarget(env, "test");
  if (!test.ok) return { kind: "readonly", reason: test.reason };
  return { kind: "preview", auth: { storeId: test.target.ref }, storeId: test.target.ref, supabase: test.target };
}

export function resolveStorageMode(env: Env = process.env): StorageMode {
  const vercelEnv = read(env, "VERCEL_ENV");
  const backend = storageBackend(env);
  if (backend === "supabase") return resolveSupabaseMode(env);
  if (backend === "invalid") {
    const reason = "STORAGE_BACKEND must be supabase or blob";
    return vercelEnv === "production" ? { kind: "live", error: reason } : { kind: "readonly", reason };
  }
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
