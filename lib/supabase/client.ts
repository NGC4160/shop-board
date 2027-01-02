import type { SupabaseEnvironment, SupabaseTarget } from "@/lib/storage-mode";
import { sha256 } from "@/lib/supabase/json";

/** Server-only client for the Supabase REST and Storage APIs. */

export const PHOTO_BUCKET = "ngc-photos";
const TIMEOUT_MS = 15_000;
const EXPORT_TIMEOUT_MS = 120_000;

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

let testFetcher: Fetcher | null = null;

/** Test helper. */
export function setSupabaseFetchForTests(fetcher: Fetcher | null) {
  testFetcher = fetcher;
}

export type DocRead =
  | { status: "ok"; revision: number; updated_at: string; doc: Record<string, unknown> }
  | { status: "unchanged"; revision: number }
  | { status: "missing"; revision: number | null };

export type DocWrite =
  | { status: "ok"; revision: number; updated_at: string; operation: string }
  | { status: "conflict"; revision: number | null };

export type StoredDoc = { key: string; doc: Record<string, unknown>; revision: number; updated_at: string; deleted_at: string | null };
export type HistoryRow = StoredDoc & { id: number; doc_bytes: number; operation: string; source: string };
export type PhotoRow = {
  key: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};
export type Snapshot = {
  environment: SupabaseEnvironment | null;
  taken_at: string;
  documents: StoredDoc[];
  history: HistoryRow[];
  photos: PhotoRow[];
};

export class SupabaseError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = "",
  ) {
    super(message);
    this.name = "SupabaseError";
  }
}

export function isPhotoKey(key: string): boolean {
  return key.length <= 300 && key.split("/").every((part) => /^[A-Za-z0-9._-]+$/.test(part) && part !== "." && part !== "..");
}

function objectPath(key: string): string {
  if (!isPhotoKey(key)) throw new Error("Invalid photo key");
  return `${PHOTO_BUCKET}/${key}`;
}

export function createSupabaseStore(target: SupabaseTarget) {
  if (typeof window !== "undefined") throw new Error("Supabase storage is server-side only");

  // Secret keys go on `apikey` only. Legacy JWT keys also need the bearer header.
  const auth: Record<string, string> = target.key.startsWith("sb_secret_")
    ? { apikey: target.key }
    : { apikey: target.key, Authorization: `Bearer ${target.key}` };

  const send = (path: string, init: RequestInit & { headers?: Record<string, string> }, timeout = TIMEOUT_MS) =>
    (testFetcher ?? fetch)(`${target.url}${path}`, {
      ...init,
      headers: { ...auth, ...init.headers },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });

  async function failure(what: string, response: Response): Promise<SupabaseError> {
    const body = (await response.json().catch(() => null)) as { code?: unknown; message?: unknown; error?: unknown } | null;
    const code = typeof body?.code === "string" ? body.code : "";
    const detail = typeof body?.message === "string" ? body.message : typeof body?.error === "string" ? body.error : "";
    return new SupabaseError(`Supabase ${what} failed: ${response.status}${detail ? ` ${detail.slice(0, 200)}` : ""}`, response.status, code);
  }

  async function rpc<T>(name: string, args: Record<string, unknown> = {}, timeout = TIMEOUT_MS): Promise<T> {
    const response = await send(
      `/rest/v1/rpc/${name}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ p_environment: target.environment, ...args }),
      },
      timeout,
    );
    if (!response.ok) throw await failure(name, response);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  return {
    ref: target.ref,
    environment: target.environment,

    /** Fails when the database is marked for the other environment. */
    checkEnvironment: (claim = false) => rpc<SupabaseEnvironment | null>("ngc_check_environment", { p_claim: claim }),

    read: (key: string, knownRevision: number | null = null) =>
      rpc<DocRead>("ngc_read_document", { p_key: key, p_known_revision: knownRevision }),

    /** Compare-and-set. `expected` null creates the key only if it is new. */
    write: (key: string, doc: unknown, expected: number | null, source = "app") =>
      rpc<DocWrite>("ngc_write_document", { p_key: key, p_doc: doc, p_expected_revision: expected, p_delete: false, p_source: source }),

    softDelete: (key: string, expected: number, source = "app") =>
      rpc<DocWrite>("ngc_write_document", { p_key: key, p_doc: null, p_expected_revision: expected, p_delete: true, p_source: source }),

    listPhotos: () => rpc<PhotoRow[]>("ngc_list_photos"),

    snapshot: () => rpc<Snapshot>("ngc_export_snapshot", {}, EXPORT_TIMEOUT_MS),

    async putPhoto(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
      const path = objectPath(key);
      await rpc("ngc_check_environment", { p_claim: true });
      const response = await send(`/storage/v1/object/${path}`, {
        method: "POST",
        headers: { "Content-Type": contentType, "x-upsert": "true", "Cache-Control": "max-age=3600" },
        body: new Uint8Array(bytes),
      });
      if (!response.ok) throw await failure("photo upload", response);
      await rpc("ngc_record_photo", { p_key: key, p_content_type: contentType, p_size_bytes: bytes.byteLength, p_sha256: sha256(bytes) });
    },

    async getPhoto(key: string): Promise<Buffer | null> {
      if (!isPhotoKey(key)) return null;
      const response = await send(`/storage/v1/object/${objectPath(key)}`, { method: "GET" });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
      const body = (await response
        .clone()
        .json()
        .catch(() => null)) as { statusCode?: unknown; code?: unknown; message?: unknown; error?: unknown } | null;
      const text = `${body?.code ?? ""} ${body?.error ?? ""} ${body?.message ?? ""}`;
      // Storage reports a missing object as 400 with statusCode "404".
      const missing = response.status === 404 || String(body?.statusCode) === "404" || /NoSuchKey|not.?found/i.test(text);
      if (missing && !/bucket/i.test(text)) return null;
      throw await failure("photo download", response);
    },
  };
}

export type SupabaseStore = ReturnType<typeof createSupabaseStore>;
