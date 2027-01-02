import { createBlobIfAbsent, getBlobBytes, getBlobText, putBlob, usesBlob, usesSupabase, withWriteRetry } from "@/lib/blob-store";
import { assertWritableStorage, isReadOnlyStorage, READ_ONLY_MESSAGE } from "@/lib/storage-mode";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createDocCache } from "@/lib/doc-cache";
import { sampleThreadDocument, shouldSeedSampleThreads } from "@/lib/manager/sample-threads";
import {
  emptyThreadDocument,
  type ManagerThread,
  type ThreadDocument,
  type ThreadPhotoMeta,
} from "@/lib/manager/threads";

const BLOB_PATH = "ngc-manager-threads.json";

function dataRoot() {
  return process.env.MANAGER_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
}

function filePath() {
  return path.join(dataRoot(), BLOB_PATH);
}

function photoFile(id: string) {
  return path.join(dataRoot(), "ngc-manager-photos", id);
}

function normalizeDoc(parsed: Partial<ThreadDocument> | null | undefined): ThreadDocument {
  const threads = Array.isArray(parsed?.threads) ? parsed.threads : [];
  return {
    version: 1,
    ...(typeof parsed?.revision === "number" ? { revision: parsed.revision } : {}),
    threads: threads.map((thread) => ({
      ...thread,
      lastReadAt: thread.lastReadAt && typeof thread.lastReadAt === "object" ? thread.lastReadAt : {},
      frontDeskTypingUntil:
        typeof thread.frontDeskTypingUntil === "number" ? thread.frontDeskTypingUntil : null,
    })),
  };
}

/** How long one server instance reuses its copy of the threads for polls. */
export const THREAD_CACHE_TTL_MS = 30_000;

const cache = createDocCache<ThreadDocument>({
  pathname: () => BLOB_PATH,
  ttlMs: THREAD_CACHE_TTL_MS,
  parse: (raw) => normalizeDoc(raw as ThreadDocument),
  version: threadRevision,
  missing: async () => {
    if (!shouldSeedSampleThreads()) return emptyThreadDocument();
    const seeded = sampleThreadDocument();
    if (await createBlobIfAbsent(BLOB_PATH, JSON.stringify(seeded))) return seeded;
    const winner = await getBlobText(BLOB_PATH);
    return winner ? normalizeDoc(JSON.parse(winner) as ThreadDocument) : seeded;
  },
});

let readOnlySample: ThreadDocument | null = null;

export function threadRevision(doc: ThreadDocument): number {
  return doc.revision ?? 0;
}

async function readRawDoc(): Promise<ThreadDocument | null> {
  try {
    const raw = await readFile(filePath(), "utf8");
    return normalizeDoc(JSON.parse(raw) as ThreadDocument);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeDoc(doc: ThreadDocument): Promise<void> {
  assertWritableStorage();
  if (usesBlob()) {
    const next = { ...doc, revision: threadRevision(doc) + 1 };
    try {
      await putBlob(BLOB_PATH, JSON.stringify(next));
    } catch (error) {
      if (usesSupabase()) cache.invalidate();
      throw error;
    }
    cache.written(next);
    return;
  }
  await mkdir(path.dirname(filePath()), { recursive: true });
  await writeFile(filePath(), JSON.stringify(doc), "utf8");
}

let writeChain: Promise<unknown> = Promise.resolve();

export function enqueueThreadMutation<T>(work: () => Promise<T>): Promise<T> {
  const attempt = () => withWriteRetry(work);
  const run = writeChain.then(attempt, attempt);
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function readThreadDocument(): Promise<ThreadDocument> {
  if (isReadOnlyStorage()) {
    readOnlySample ??= shouldSeedSampleThreads() ? sampleThreadDocument() : emptyThreadDocument();
    return readOnlySample;
  }
  const existing = usesBlob() ? await cache.readFresh() : await readRawDoc();
  if (existing && existing.threads.length > 0) return existing;
  if (shouldSeedSampleThreads()) {
    const seeded = sampleThreadDocument();
    await writeDoc(seeded);
    return seeded;
  }
  return existing ?? emptyThreadDocument();
}

/** Cached threads for polls and photo lookups. Callers must not mutate the result. */
export async function readCachedThreadDocument(minRevision = 0): Promise<ThreadDocument> {
  if (!usesBlob()) return readThreadDocument();
  const doc = await cache.read(minRevision);
  return doc.threads.length === 0 && shouldSeedSampleThreads() ? readThreadDocument() : doc;
}

export function threadRetryAfterSeconds(): number {
  return cache.retryAfterSeconds();
}

/** Test helper. */
export function resetThreadStoreForTests() {
  cache.reset();
  readOnlySample = null;
}

export async function writeThreadDocument(doc: ThreadDocument): Promise<void> {
  await writeDoc(doc);
}

export async function updateThreadDocument(
  mutate: (doc: ThreadDocument) => ThreadDocument | string,
): Promise<{ ok: true; doc: ThreadDocument } | { ok: false; error: string }> {
  if (isReadOnlyStorage()) return { ok: false, error: READ_ONLY_MESSAGE };
  return enqueueThreadMutation(async () => {
    const current = await readThreadDocument();
    const next = mutate({
      version: 1,
      ...(current.revision != null ? { revision: current.revision } : {}),
      threads: current.threads.map((thread) => ({
        ...thread,
        messages: thread.messages.map((message) => ({ ...message, photos: [...message.photos] })),
        lastReadAt: { ...thread.lastReadAt },
      })),
    });
    if (typeof next === "string") return { ok: false, error: next };
    if (!usesBlob()) {
      await writeDoc(next);
      return { ok: true, doc: next };
    }
    await writeDoc({ ...next, revision: threadRevision(current) });
    return { ok: true, doc: { ...next, revision: threadRevision(current) + 1 } };
  });
}

export async function saveManagerPhoto(meta: ThreadPhotoMeta, bytes: Buffer): Promise<void> {
  assertWritableStorage();
  if (usesBlob()) {
    await putBlob(`ngc-manager-photos/${meta.id}`, bytes, meta.contentType);
    return;
  }
  await mkdir(path.dirname(photoFile(meta.id)), { recursive: true });
  await writeFile(photoFile(meta.id), bytes);
}

export async function readManagerPhoto(id: string): Promise<Buffer | null> {
  if (isReadOnlyStorage()) return null;
  if (usesBlob()) {
    return getBlobBytes(`ngc-manager-photos/${id}`);
  }
  try {
    return await readFile(photoFile(id));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function findPhotoMeta(thread: ManagerThread, photoId: string): ThreadPhotoMeta | null {
  for (const message of thread.messages) {
    const photo = message.photos.find((row) => row.id === photoId);
    if (photo) return photo;
  }
  return null;
}
