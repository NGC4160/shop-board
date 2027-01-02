import { getBlob, inWriteScope } from "@/lib/blob-store";

export const ERROR_BACKOFF_MS = 15_000;
export const ERROR_BACKOFF_MAX_MS = 5 * 60_000;

type Entry<T> = { doc: T; etag: string; at: number };

/**
 * Per-instance cache for one JSON document in Blob.
 *
 * Reads inside the TTL never leave memory. After the TTL the copy is refreshed
 * through the Blob CDN cache. Origin storage is read only by `readFresh`
 * (writes) and when a caller already knows a newer version than the cache has.
 */
export function createDocCache<T>(options: {
  pathname: () => string;
  ttlMs: number;
  parse: (raw: unknown) => T | null;
  version: (doc: T) => number;
  /** Called when origin storage has no document. */
  missing: () => Promise<T>;
  now?: () => number;
}) {
  const now = options.now ?? (() => Date.now());
  let entry: Entry<T> | null = null;
  let inflight: Promise<T> | null = null;
  let inflightFresh: Promise<T> | null = null;
  let failures = 0;
  let blockedUntil = 0;
  let lastError: unknown = null;
  /** When origin storage last lacked a requested version. Asking again soon would waste reads. */
  let unreachable: number | null = null;

  function store(doc: T, etag: string): T {
    entry = { doc, etag, at: now() };
    failures = 0;
    blockedUntil = 0;
    lastError = null;
    return doc;
  }

  async function load(fresh: boolean): Promise<T> {
    const before = entry;
    const result = await getBlob(options.pathname(), {
      fresh,
      ifNoneMatch: !fresh && before?.etag ? before.etag : undefined,
    });
    if (result.status === "unchanged" && before) {
      return store(entry && options.version(entry.doc) > options.version(before.doc) ? entry.doc : before.doc, entry?.etag ?? before.etag);
    }
    let doc: T | null = null;
    let etag = "";
    if (result.status === "ok") {
      const text = await new Response(result.stream).text();
      doc = text.trim() ? options.parse(JSON.parse(text)) : null;
      etag = result.etag;
    }
    // Inside a compare-and-set write, use exactly what was read.
    if (inWriteScope()) return doc ? store(doc, etag) : store(await options.missing(), "");
    // A write that finished while this read was in flight wins.
    if (entry && entry !== before && (!doc || options.version(entry.doc) >= options.version(doc))) return entry.doc;
    if (!doc) {
      // Never trust a CDN miss before deciding the document is empty.
      if (!fresh) return load(true);
      return store(await options.missing(), "");
    }
    if (!fresh && entry && options.version(doc) < options.version(entry.doc)) {
      // The CDN is behind this instance. Keep the newer copy.
      return store(entry.doc, entry.etag);
    }
    return store(doc, etag);
  }

  function guarded(fresh: boolean): Promise<T> {
    if (now() < blockedUntil) return Promise.reject(lastError);
    return load(fresh).catch((error: unknown) => {
      failures += 1;
      lastError = error;
      blockedUntil = now() + Math.min(ERROR_BACKOFF_MAX_MS, ERROR_BACKOFF_MS * 2 ** (failures - 1));
      throw error;
    });
  }

  function shared(fresh: boolean): Promise<T> {
    if (inflightFresh) return inflightFresh;
    if (fresh) {
      inflightFresh = guarded(true).finally(() => {
        inflightFresh = null;
      });
      return inflightFresh;
    }
    if (!inflight) {
      inflight = guarded(false).finally(() => {
        inflight = null;
      });
    }
    return inflight;
  }

  return {
    /** Cached read. `minVersion` is a version the caller has already seen. */
    async read(minVersion = 0): Promise<T> {
      const doc = entry && now() - entry.at < options.ttlMs ? entry.doc : await shared(false);
      if (options.version(doc) >= minVersion) return doc;
      if (unreachable != null && now() - unreachable < options.ttlMs) return doc;
      const latest = await shared(true);
      if (options.version(latest) < minVersion) unreachable = now();
      return latest;
    },
    /** Uncached origin read for read-modify-write. */
    readFresh(): Promise<T> {
      return load(true);
    },
    /** Record a document this instance just wrote. */
    written(doc: T) {
      store(doc, "");
      unreachable = null;
    },
    /** Drop the copy so the next read goes to storage. */
    invalidate() {
      entry = null;
      unreachable = null;
    },
    retryAfterSeconds(): number {
      return Math.max(1, Math.ceil((blockedUntil - now()) / 1000));
    },
    reset() {
      entry = null;
      inflight = null;
      inflightFresh = null;
      failures = 0;
      blockedUntil = 0;
      lastError = null;
      unreachable = null;
    },
  };
}

/** Compares an If-None-Match header with an ETag, ignoring weak markers. */
export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const clean = (value: string) => value.trim().replace(/^W\//, "");
  return header.split(",").some((part) => clean(part) === clean(etag));
}
