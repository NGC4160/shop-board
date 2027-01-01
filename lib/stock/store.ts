import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { migrateStockDocument } from "@/lib/stock/migrations";
import { emptyStockDocument, type StockDocument } from "@/lib/stock/schema";
import { sampleStockDocument } from "@/lib/stock/sample";

export const STOCK_BLOB_PRODUCTION = "ngc-stock-catalog.json";
export const STOCK_BLOB_PREVIEW = "ngc-stock-catalog.preview.json";
export const STOCK_BLOB_PRIOR_SUFFIX = ".prior.json";

/** Parts board objects this store must never read or write. */
export const FORBIDDEN_PARTS_PATHS = ["ngc-parts-board.json", "ngc-parts-board.prior.json"];

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function dataRoot() {
  return process.env.STOCK_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
}

/**
 * Tests set STOCK_DATA_DIR so they never touch Blob, even if a token is present.
 * Local `next dev` without Blob uses `.data/`.
 */
export function shouldUseStockFileStore() {
  if (process.env.STOCK_DATA_DIR?.trim()) return true;
  return !hasBlobToken() && process.env.VERCEL !== "1";
}

export function isStockStoreConfigured() {
  return shouldUseStockFileStore() || hasBlobToken() || process.env.VERCEL === "1";
}

export function stockBlobPath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.STOCK_BLOB_PATH?.trim();
  if (override) {
    if (FORBIDDEN_PARTS_PATHS.includes(override) || override.includes("parts-board")) {
      throw new Error("STOCK_BLOB_PATH cannot point at the parts board store");
    }
    return override;
  }
  if (env.VERCEL_ENV === "preview") return STOCK_BLOB_PREVIEW;
  return STOCK_BLOB_PRODUCTION;
}

export function shouldSeedSampleStock(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.STOCK_SEED_SAMPLE === "0") return false;
  if (env.STOCK_SEED_SAMPLE === "1") return true;
  if (env.VERCEL_ENV === "production") return false;
  return env.VERCEL !== "1" || env.VERCEL_ENV === "preview";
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

async function readBlobStore(): Promise<StockDocument | null> {
  const blobPath = stockBlobPath();
  if (FORBIDDEN_PARTS_PATHS.includes(blobPath)) {
    throw new Error("Refusing to read the parts board from the stock store");
  }
  const { get } = await import("@vercel/blob");
  const result = await get(blobPath, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const text = await new Response(result.stream).text();
  if (!text.trim()) return null;
  return parseDoc(JSON.parse(text));
}

async function writeBlobStore(doc: StockDocument): Promise<void> {
  const blobPath = stockBlobPath();
  if (FORBIDDEN_PARTS_PATHS.includes(blobPath)) {
    throw new Error("Refusing to write the parts board from the stock store");
  }
  const { put } = await import("@vercel/blob");
  await put(blobPath, JSON.stringify(doc), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

async function backupPrior(current: StockDocument | null): Promise<void> {
  if (!current) return;
  const body = JSON.stringify(current);
  if (shouldUseStockFileStore()) {
    await mkdir(path.dirname(priorFilePath()), { recursive: true });
    await writeFile(priorFilePath(), body, "utf8");
    return;
  }
  const { put } = await import("@vercel/blob");
  const priorPath = stockBlobPath().replace(/\.json$/, STOCK_BLOB_PRIOR_SUFFIX);
  await put(priorPath, body, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
  });
}

let mutationTail: Promise<void> = Promise.resolve();

export function enqueueStockMutation<T>(task: () => Promise<T>): Promise<T> {
  const run = mutationTail.then(task, task);
  mutationTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function readStockDocument(): Promise<StockDocument> {
  const existing = shouldUseStockFileStore() ? await readFileStore() : await readBlobStore();
  if (existing) return existing;
  if (shouldSeedSampleStock()) {
    const seeded = sampleStockDocument();
    await writeStockDocument(seeded, null);
    return seeded;
  }
  return emptyStockDocument();
}

export async function writeStockDocument(doc: StockDocument, prior: StockDocument | null): Promise<void> {
  await backupPrior(prior);
  if (shouldUseStockFileStore()) {
    await writeFileStore(doc);
    return;
  }
  await writeBlobStore(doc);
}

export function resetStockStoreForTests() {
  mutationTail = Promise.resolve();
}
