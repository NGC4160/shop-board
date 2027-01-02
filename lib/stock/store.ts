import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createBlobIfAbsent, getBlobText, putBlob, usesBlob, usesSupabase, withWriteRetry } from "@/lib/blob-store";
import { createDocCache } from "@/lib/doc-cache";
import { assertWritableStorage, resolveStorageMode } from "@/lib/storage-mode";
import { migrateStockDocument } from "@/lib/stock/migrations";
import { emptyStockDocument, type StockDocument } from "@/lib/stock/schema";
import { sampleStockDocument } from "@/lib/stock/sample";

export const STOCK_BLOB_PRODUCTION = "ngc-stock-catalog.json";
export const STOCK_BLOB_PREVIEW = "ngc-stock-catalog.preview.json";
export const STOCK_BLOB_PRIOR_SUFFIX = ".prior.json";

/** Parts board objects this store must never read or write. */
export const FORBIDDEN_PARTS_PATHS = ["ngc-parts-board.json", "ngc-parts-board.prior.json"];

/** How long one server instance reuses its copy of the catalog for reads. */
export const STOCK_CACHE_TTL_MS = 60_000;

function dataRoot() {
  return process.env.STOCK_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
}

/**
 * Tests set STOCK_DATA_DIR so they never touch Blob, even if a token is present.
 * Local `next dev` without Blob uses `.data/`.
 */
export function shouldUseStockFileStore() {
  const { kind } = resolveStorageMode();
  if (kind === "preview" || kind === "readonly") return false;
  if (process.env.STOCK_DATA_DIR?.trim()) return true;
  return !usesBlob() && process.env.VERCEL !== "1";
}

export function isStockStoreConfigured() {
  return shouldUseStockFileStore() || usesBlob() || process.env.VERCEL === "1" || resolveStorageMode().kind !== "live";
}

export function stockBlobPath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.STOCK_BLOB_PATH?.trim();
  if (override) {
    if (FORBIDDEN_PARTS_PATHS.includes(override) || override.includes("parts-board")) {
      throw new Error("STOCK_BLOB_PATH cannot point at the parts board store");
    }
    return override;
  }
  const { kind } = resolveStorageMode(env);
  if (kind === "preview" || kind === "readonly") return STOCK_BLOB_PREVIEW;
  return STOCK_BLOB_PRODUCTION;
}

export function shouldSeedSampleStock(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.STOCK_SEED_SAMPLE === "0") return false;
  if (env.STOCK_SEED_SAMPLE === "1") return true;
  if (env.VERCEL_ENV === "production") return false;
  return resolveStorageMode(env).kind !== "live";
}

function filePath() {
  return path.join(dataRoot(), stockBlobPath());
}

function priorFilePath() {
  return path.join(dataRoot(), stockBlobPath().replace(/\.json$/, STOCK_BLOB_PRIOR_SUFFIX));
}

function parseDoc(raw: unknown): StockDocument | null {
  const migrated = migrateStockDocument(raw);
  if (!migrated.ok) return null;
  return migrated.doc;
}

async function readFileStore(): Promise<StockDocument | null> {
  try {
    const raw = await readFile(filePath(), "utf8");
    return parseDoc(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeFileStore(doc: StockDocument): Promise<void> {
  const dest = filePath();
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, JSON.stringify(doc), "utf8");
}

function checkedBlobPath(): string {
  const blobPath = stockBlobPath();
  if (FORBIDDEN_PARTS_PATHS.includes(blobPath)) {
    throw new Error("Refusing to touch the parts board from the stock store");
  }
  return blobPath;
}

async function writeBlobStore(doc: StockDocument): Promise<void> {
  await putBlob(checkedBlobPath(), JSON.stringify(doc));
}

async function backupPrior(current: StockDocument | null): Promise<void> {
  if (!current) return;
  const body = JSON.stringify(current);
  if (shouldUseStockFileStore()) {
    await mkdir(path.dirname(priorFilePath()), { recursive: true });
    await writeFile(priorFilePath(), body, "utf8");
    return;
  }
  // Supabase keeps earlier versions in its history table.
  if (usesSupabase()) return;
  await putBlob(checkedBlobPath().replace(/\.json$/, STOCK_BLOB_PRIOR_SUFFIX), body);
}

const cache = createDocCache<StockDocument>({
  pathname: checkedBlobPath,
  ttlMs: STOCK_CACHE_TTL_MS,
  parse: parseDoc,
  version: (doc) => doc.revision,
  missing: async () => {
    if (!shouldSeedSampleStock()) return emptyStockDocument();
    const seeded = sampleStockDocument();
    if (await createBlobIfAbsent(checkedBlobPath(), JSON.stringify(seeded))) return seeded;
    const winner = await getBlobText(checkedBlobPath());
    return (winner && parseDoc(JSON.parse(winner))) || seeded;
  },
});

let readOnlySample: StockDocument | null = null;

function sampleInMemory(): StockDocument {
  readOnlySample ??= shouldSeedSampleStock() ? sampleStockDocument() : emptyStockDocument();
  return readOnlySample;
}

let mutationTail: Promise<void> = Promise.resolve();

export function enqueueStockMutation<T>(task: () => Promise<T>): Promise<T> {
  const attempt = () => withWriteRetry(task);
  const run = mutationTail.then(attempt, attempt);
  mutationTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function readFileDocument(): Promise<StockDocument> {
  const existing = await readFileStore();
  if (existing) return existing;
  if (shouldSeedSampleStock()) {
    const seeded = sampleStockDocument();
    await writeStockDocument(seeded, null);
    return seeded;
  }
  return emptyStockDocument();
}

/** Latest catalog, read from origin storage. Use before a write. */
export async function readStockDocument(): Promise<StockDocument> {
  if (resolveStorageMode().kind === "readonly") return sampleInMemory();
  if (shouldUseStockFileStore()) return readFileDocument();
  return cache.readFresh();
}

/** Cached catalog for screens and polls. Callers must not mutate the result. */
export async function readCachedStockDocument(minRevision = 0): Promise<StockDocument> {
  if (resolveStorageMode().kind === "readonly") return sampleInMemory();
  if (shouldUseStockFileStore()) return readFileDocument();
  return cache.read(minRevision);
}

export function stockRetryAfterSeconds(): number {
  return cache.retryAfterSeconds();
}

export async function writeStockDocument(doc: StockDocument, prior: StockDocument | null): Promise<void> {
  assertWritableStorage();
  await backupPrior(prior);
  if (shouldUseStockFileStore()) {
    await writeFileStore(doc);
    return;
  }
  try {
    await writeBlobStore(doc);
  } catch (error) {
    if (usesSupabase()) cache.invalidate();
    throw error;
  }
  cache.written(doc);
}

export function resetStockStoreForTests() {
  mutationTail = Promise.resolve();
  readOnlySample = null;
  cache.reset();
}
