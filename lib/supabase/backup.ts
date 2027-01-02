import { partIsSoftDeleted } from "@/lib/inventory";
import { mergeNgcCounters, ngcCounters } from "@/lib/stock/numbers";
import type { StockDocument } from "@/lib/stock/schema";
import type { SupabaseEnvironment } from "@/lib/storage-mode";
import { mergeInvites } from "@/lib/supabase/backfill";
import { DOC_KEYS, isDoc, storedDoc, writeOrFail, type Doc, type Log } from "@/lib/supabase/cli";
import { isPhotoKey, PHOTO_BUCKET, type HistoryRow, type PhotoRow, type Snapshot, type StoredDoc, type SupabaseStore } from "@/lib/supabase/client";
import { docChecksum, sha256 } from "@/lib/supabase/json";
import type { InviteDocument } from "@/lib/tech/invites";

export const EXPORT_FORMAT = "ngc-supabase-export/1";

type WithChecksum<T> = T & { sha256: string };
type SoftDeleted = { key: string; list: string; id: unknown; deletedAt: number };

export type ExportFile = {
  format: typeof EXPORT_FORMAT;
  /** "full" can be restored. "shareable" has no invite tokens. */
  copy: "full" | "shareable";
  projectRef: string;
  environment: SupabaseEnvironment | null;
  takenAt: string;
  documents: WithChecksum<StoredDoc>[];
  history: WithChecksum<HistoryRow>[];
  softDeleted: { documents: { key: string; revision: number; deletedAt: string }[]; records: SoftDeleted[] };
  photos: { bucket: string; files: PhotoRow[] };
  /** SHA-256 over everything above, with keys sorted. */
  sha256: string;
};

const withChecksum = <T extends StoredDoc>(row: T): WithChecksum<T> => ({ ...row, sha256: docChecksum(row.doc) });

function seal(body: Omit<ExportFile, "sha256">): ExportFile {
  return { ...body, sha256: docChecksum(body) };
}

export function buildExport(snapshot: Snapshot, projectRef: string): ExportFile {
  const records: SoftDeleted[] = [];
  for (const row of snapshot.documents) {
    for (const [list, value] of Object.entries(row.doc)) {
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (isDoc(item) && partIsSoftDeleted(item)) records.push({ key: row.key, list, id: item.id ?? null, deletedAt: item.deletedAt as number });
      }
    }
  }
  return seal({
    format: EXPORT_FORMAT,
    copy: "full",
    projectRef,
    environment: snapshot.environment,
    takenAt: snapshot.taken_at,
    documents: snapshot.documents.map(withChecksum),
    history: snapshot.history.map(withChecksum),
    softDeleted: {
      documents: snapshot.documents.filter((row) => row.deleted_at).map((row) => ({ key: row.key, revision: row.revision, deletedAt: row.deleted_at! })),
      records,
    },
    photos: { bucket: PHOTO_BUCKET, files: snapshot.photos },
  });
}

const isInviteDoc = (row: StoredDoc) => row.key === DOC_KEYS.invites || row.key.includes("invite");

function withoutTokens(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTokens);
  if (!isDoc(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([field]) => !/token|secret|link/i.test(field))
      .map(([field, item]) => [field, withoutTokens(item)]),
  );
}

const isPeopleDoc = (row: StoredDoc) => row.key === DOC_KEYS.people;

function withoutEmails(doc: Doc): Doc {
  if (!Array.isArray(doc.people)) return doc;
  return { ...doc, people: doc.people.map((person) => (isDoc(person) ? { ...person, email: "" } : person)) };
}

/** The same export with invite tokens and staff emails removed from documents and history. */
export function shareableExport(full: ExportFile): ExportFile {
  const clean = <T extends StoredDoc>(row: WithChecksum<T>): WithChecksum<T> =>
    isInviteDoc(row) ? withChecksum({ ...row, doc: withoutTokens(row.doc) as Doc })
    : isPeopleDoc(row) ? withChecksum({ ...row, doc: withoutEmails(row.doc) })
    : row;
  const { sha256: _ignored, ...body } = full;
  void _ignored;
  return seal({ ...body, copy: "shareable", documents: full.documents.map(clean), history: full.history.map(clean) });
}

export function parseExport(raw: unknown): ExportFile {
  if (!isDoc(raw) || raw.format !== EXPORT_FORMAT) throw new Error("This is not an export from scripts/export-supabase.ts");
  const { sha256: expected, ...body } = raw as ExportFile;
  if (docChecksum(body) !== expected) throw new Error("The export file is damaged: its checksum does not match");
  for (const row of [...body.documents, ...body.history]) {
    if (docChecksum(row.doc) !== row.sha256) throw new Error(`The export file is damaged: ${row.key} revision ${row.revision}`);
  }
  return raw as ExportFile;
}

export type ReadPhoto = (key: string) => Promise<Uint8Array | null>;
export type WritePhoto = (key: string, bytes: Uint8Array) => Promise<void>;

/** Downloads each listed photo and checks it against the recorded checksum. */
export async function downloadPhotos(store: SupabaseStore, files: PhotoRow[], save: WritePhoto): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    if (file.deleted_at) continue;
    const bytes = isPhotoKey(file.key) ? await store.getPhoto(file.key) : null;
    if (!bytes) problems.push(`${file.key} is missing from storage`);
    else if (sha256(bytes) !== file.sha256) problems.push(`${file.key} does not match its checksum`);
    else await save(file.key, bytes);
  }
  return problems;
}

const isCatalog = (doc: Doc): doc is Doc & StockDocument => Array.isArray(doc.items) && Array.isArray(doc.movements);

export type RestoreOptions = {
  /** Restore only this document. */
  key?: string;
  /** With `key`, restore this earlier revision from the export's history. */
  revision?: number;
  overwrite?: boolean;
  dryRun?: boolean;
  photos?: ReadPhoto;
  log?: Log;
};

export async function runRestore(store: SupabaseStore, backup: ExportFile, options: RestoreOptions = {}): Promise<string[]> {
  const { key, revision, overwrite = false, dryRun = false, photos, log = () => {} } = options;
  if (backup.environment !== store.environment) {
    throw new Error(`Refusing to restore a ${backup.environment ?? "unmarked"} export into the ${store.environment} project`);
  }
  if (revision !== undefined && !key) throw new Error("--revision needs --key");

  let rows: StoredDoc[] = backup.documents;
  if (key) rows = rows.filter((row) => row.key === key);
  if (revision !== undefined) rows = backup.history.filter((row) => row.key === key && row.revision === revision);
  if (key && !rows.length) throw new Error(`The export has no ${key}${revision !== undefined ? ` at revision ${revision}` : ""}`);

  const plan: { key: string; doc: Doc; expected: number | null; remove: boolean }[] = [];
  const blocked: string[] = [];
  for (const row of rows) {
    if (backup.copy !== "full" && isInviteDoc(row)) {
      log(`${row.key}: skipped, the shareable copy has no invite tokens`);
      continue;
    }
    if (backup.copy !== "full" && isPeopleDoc(row)) {
      log(`${row.key}: skipped, the shareable copy has no email addresses`);
      continue;
    }
    const current = await store.read(row.key);
    const stored = storedDoc(current);
    const remove = Boolean(row.deleted_at);
    if ((remove && !stored) || (!remove && stored && docChecksum(stored) === docChecksum(row.doc))) {
      log(`${row.key}: already matches`);
      continue;
    }
    // Invites are merged, so they never replace what is stored.
    if (stored && !overwrite && (remove || row.key !== DOC_KEYS.invites)) {
      blocked.push(row.key);
      continue;
    }
    let doc = row.doc;
    if (row.key === DOC_KEYS.invites && !remove) {
      // Old admin sign-ins must not close bootstrap on a fresh database.
      const merged = mergeInvites(stored as Partial<InviteDocument> | null, doc as Partial<InviteDocument>);
      if (!merged.changed) {
        log(`${row.key}: skipped${merged.report.notes.length ? `. ${merged.report.notes[0]}` : ""}`);
        continue;
      }
      doc = merged.doc;
    } else if (stored) {
      if (typeof stored.revision === "number" && typeof doc.revision === "number" && doc.revision <= stored.revision) {
        // Counters only move forward, so open screens and ETags see the change.
        doc = { ...doc, revision: Math.max(stored.revision, current.revision ?? 0) + 1 };
      }
      if (isCatalog(stored) && isCatalog(doc)) {
        // NGC numbers handed out after this backup are not handed out again.
        const counters = mergeNgcCounters(ngcCounters(stored), ngcCounters(doc));
        if (counters.part + counters.supply > 0) doc = { ...doc, ngcCounters: counters };
      }
    }
    plan.push({ key: row.key, doc, expected: current.revision, remove });
  }
  if (blocked.length) throw new Error(`Already holding different data: ${blocked.join(", ")}. Nothing was written. Pass --overwrite to replace`);

  if (photos) {
    const have = new Set((await store.listPhotos()).filter((row) => !row.deleted_at).map((row) => row.key));
    const wanted = backup.photos.files.filter((file) => !file.deleted_at && !have.has(file.key) && isPhotoKey(file.key));
    const load = async (file: PhotoRow) => {
      const bytes = await photos(file.key);
      if (!bytes) throw new Error(`${file.key} is missing from the photo folder`);
      if (sha256(bytes) !== file.sha256) throw new Error(`${file.key} does not match its checksum`);
      return bytes;
    };
    for (const file of wanted) await load(file);
    if (!dryRun) for (const file of wanted) await store.putPhoto(file.key, await load(file), file.content_type);
    log(`photos: ${wanted.length} ${dryRun ? "to restore" : "restored"}`);
  } else if (!key && backup.photos.files.length) {
    log(`photos: ${backup.photos.files.length} listed but not restored. Pass --photos <folder> to include them`);
  }

  for (const item of plan) {
    const verb = item.remove ? "soft-delete" : "restore";
    if (dryRun) {
      log(`${item.key}: would ${verb}`);
      continue;
    }
    if (item.remove) {
      const result = await store.softDelete(item.key, item.expected!, "restore");
      if (result.status === "conflict") throw new Error(`${item.key} changed during the restore. Run it again`);
    } else {
      await writeOrFail(store, item.key, item.doc, item.expected, "restore");
      const stored = storedDoc(await store.read(item.key));
      if (!stored || docChecksum(stored) !== docChecksum(item.doc)) throw new Error(`${item.key}: verification failed after restore`);
    }
    log(`${item.key}: ${verb}d`);
  }
  return plan.map((item) => item.key);
}
