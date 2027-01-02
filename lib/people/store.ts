import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { getBlob, getBlobText, putBlob, usesSupabase, withWriteRetry } from "@/lib/blob-store";
import { readPeopleDocument, type PeopleDocument, type PeopleResult } from "@/lib/people/people";
import { assertWritableStorage, isReadOnlyStorage, resolveStorageMode } from "@/lib/storage-mode";

export const PEOPLE_DOC = "ngc-people.json";

export const PEOPLE_UNAVAILABLE = "Managing people needs the new storage. Ask whoever set up the app to finish switching over.";

let cached: { etag: string; raw: unknown } | null = null;

/** People are stored in Supabase, or in local files for development. The older Blob storage keeps the fixed list. */
export function peopleEditable(): boolean {
  if (usesSupabase()) return true;
  return resolveStorageMode().kind === "local" && process.env.VERCEL !== "1";
}

function filePath() {
  const root = process.env.TECH_INVITE_DATA_DIR?.trim() || process.env.STOCK_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
  return path.join(root, PEOPLE_DOC);
}

const parse = (body: string | null): unknown => (body?.trim() ? JSON.parse(body) : null);

async function readRaw(): Promise<unknown> {
  if (usesSupabase()) return parse(await getBlobText(PEOPLE_DOC));
  try {
    return parse(await readFile(filePath(), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** The current staff list, checked on every call. Nothing is written until the first change. */
export async function readPeople(): Promise<PeopleDocument> {
  if (isReadOnlyStorage()) return readPeopleDocument(null);
  if (!usesSupabase()) {
    const mode = resolveStorageMode();
    // Misconfigured storage must not bring back people who were turned off.
    if (mode.kind === "live" && mode.error) throw new Error(mode.error);
    return readPeopleDocument(peopleEditable() ? await readRaw() : null);
  }
  const known = cached;
  const result = await getBlob(PEOPLE_DOC, { fresh: true, ifNoneMatch: known?.etag || undefined });
  if (result.status === "unchanged" && known) return readPeopleDocument(known.raw);
  if (result.status !== "ok") {
    cached = null;
    return readPeopleDocument(null);
  }
  const raw = parse(await new Response(result.stream).text());
  cached = { etag: result.etag, raw };
  return readPeopleDocument(raw);
}

let tail: Promise<unknown> = Promise.resolve();

/** Applies one change to the latest staff list and saves it. */
export function changePeople<T>(change: (doc: PeopleDocument) => PeopleResult<T>): Promise<PeopleResult<T>> {
  const attempt = () =>
    withWriteRetry(async (): Promise<PeopleResult<T>> => {
      assertWritableStorage();
      if (!peopleEditable()) return { ok: false, error: PEOPLE_UNAVAILABLE, status: 503 };
      const result = change(readPeopleDocument(await readRaw()));
      if (!result.ok) return result;
      const body = JSON.stringify(result.doc);
      if (usesSupabase()) {
        await putBlob(PEOPLE_DOC, body);
        cached = null;
      } else {
        const dest = filePath();
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(`${dest}.tmp`, body, "utf8");
        await rename(`${dest}.tmp`, dest);
      }
      return result;
    });
  const run = tail.then(attempt, attempt);
  tail = run.catch(() => undefined);
  return run;
}

export function resetPeopleStoreForTests() {
  cached = null;
  tail = Promise.resolve();
}
