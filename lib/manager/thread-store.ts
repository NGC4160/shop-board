import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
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

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function normalizeDoc(parsed: Partial<ThreadDocument> | null | undefined): ThreadDocument {
  const threads = Array.isArray(parsed?.threads) ? parsed.threads : [];
  return {
    version: 1,
    threads: threads.map((thread) => ({
      ...thread,
      lastReadAt: thread.lastReadAt && typeof thread.lastReadAt === "object" ? thread.lastReadAt : {},
      frontDeskTypingUntil:
        typeof thread.frontDeskTypingUntil === "number" ? thread.frontDeskTypingUntil : null,
    })),
  };
}

async function readRawDoc(): Promise<ThreadDocument | null> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(BLOB_PATH, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const text = await new Response(result.stream).text();
    if (!text.trim()) return null;
    return normalizeDoc(JSON.parse(text) as ThreadDocument);
  }
  try {
    const raw = await readFile(filePath(), "utf8");
    return normalizeDoc(JSON.parse(raw) as ThreadDocument);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeDoc(doc: ThreadDocument): Promise<void> {
  const body = JSON.stringify(doc);
  if (hasBlobToken()) {
    const { put } = await import("@vercel/blob");
    await put(BLOB_PATH, body, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }
  await mkdir(path.dirname(filePath()), { recursive: true });
  await writeFile(filePath(), body, "utf8");
}

let writeChain: Promise<unknown> = Promise.resolve();

export function enqueueThreadMutation<T>(work: () => Promise<T>): Promise<T> {
  const run = writeChain.then(work, work);
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function readThreadDocument(): Promise<ThreadDocument> {
  const existing = await readRawDoc();
  if (existing && existing.threads.length > 0) return existing;
  if (shouldSeedSampleThreads()) {
    const seeded = sampleThreadDocument();
    await writeDoc(seeded);
    return seeded;
  }
  return existing ?? emptyThreadDocument();
}

export async function writeThreadDocument(doc: ThreadDocument): Promise<void> {
  await writeDoc(doc);
}

export async function updateThreadDocument(
  mutate: (doc: ThreadDocument) => ThreadDocument | string,
): Promise<{ ok: true; doc: ThreadDocument } | { ok: false; error: string }> {
  return enqueueThreadMutation(async () => {
    const current = await readThreadDocument();
    const next = mutate({
      version: 1,
      threads: current.threads.map((thread) => ({
        ...thread,
        messages: thread.messages.map((message) => ({ ...message, photos: [...message.photos] })),
        lastReadAt: { ...thread.lastReadAt },
      })),
    });
    if (typeof next === "string") return { ok: false, error: next };
    await writeDoc(next);
    return { ok: true, doc: next };
  });
}

export async function saveManagerPhoto(meta: ThreadPhotoMeta, bytes: Buffer): Promise<void> {
  if (hasBlobToken()) {
    const { put } = await import("@vercel/blob");
    await put(`ngc-manager-photos/${meta.id}`, bytes, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: meta.contentType,
    });
    return;
  }
  await mkdir(path.dirname(photoFile(meta.id)), { recursive: true });
  await writeFile(photoFile(meta.id), bytes);
}

export async function readManagerPhoto(id: string): Promise<Buffer | null> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(`ngc-manager-photos/${id}`, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return Buffer.from(await new Response(result.stream).arrayBuffer());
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
