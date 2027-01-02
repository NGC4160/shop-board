import { assertWritableStorage, resolveStorageMode } from "@/lib/storage-mode";

/**
 * The only module that talks to @vercel/blob. It picks credentials from the
 * storage mode, so a preview can never fall through to the live store.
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
  if (mode.kind === "live") return {};
  // Explicit credentials stop the SDK from reading BLOB_STORE_ID or BLOB_READ_WRITE_TOKEN.
  if (mode.kind === "preview") return { ...mode.auth };
  throw new Error("Blob storage is not available on this deployment");
}

/** Whether this deployment reads and writes Blob at all. */
export function usesBlob(): boolean {
  const mode = resolveStorageMode();
  if (mode.kind === "live") return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
  return mode.kind === "preview";
}

export type BlobRead = { status: "ok"; stream: ReadableStream<Uint8Array>; etag: string } | { status: "unchanged" } | { status: "missing" };

/**
 * `fresh` reads origin storage, which costs a Blob operation. Otherwise the
 * read goes through the Blob CDN cache, which can lag a write by up to 60s.
 */
export async function getBlob(pathname: string, options: { fresh?: boolean; ifNoneMatch?: string } = {}): Promise<BlobRead> {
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
  const result = await getBlob(pathname);
  if (result.status !== "ok") return null;
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

export async function putBlob(pathname: string, body: string | Buffer, contentType = "application/json"): Promise<void> {
  assertWritableStorage();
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
