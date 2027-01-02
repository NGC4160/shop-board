import type { ManagerThread, ThreadDocument, ThreadMessage } from "@/lib/manager/threads";
import { DOC_KEYS, isDoc, storedDoc, type Doc, type Log } from "@/lib/supabase/cli";
import { isPhotoKey, type SupabaseStore } from "@/lib/supabase/client";
import { docChecksum, jsonbSafe } from "@/lib/supabase/json";
import { bootstrapClosed, isUsableInvite, normalizeInviteDocument, type InviteDocument, type TechInvite } from "@/lib/tech/invites";
import { emptyJobRecord, type ChecklistAnswer, type ClockSession, type TechJobRecord } from "@/lib/tech/phase2";
import { emptyTraining, type TrainingRecord } from "@/lib/tech/training";

/**
 * Merges old Blob records into the documents that started empty in Supabase.
 * Whatever is already stored wins. Old data only fills gaps.
 */

export type MergeReport = { added: number; merged: number; kept: number; notes: string[] };
export type Merged<T> = { doc: T; report: MergeReport; changed: boolean };

const newReport = (): MergeReport => ({ added: 0, merged: 0, kept: 0, notes: [] });
const arr = <T>(value: T[] | undefined | null): T[] => (Array.isArray(value) ? value : []);
const same = (a: unknown, b: unknown) => docChecksum(a) === docChecksum(b);

function missing<T>(current: T[], old: T[], id: (row: T) => string): T[] {
  const seen = new Set(current.map(id));
  return old.filter((row) => {
    const key = id(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function tally<T>(report: MergeReport, before: T, after: T): T {
  if (same(before, after)) {
    report.kept += 1;
    return before;
  }
  report.merged += 1;
  return after;
}

const finish = <T>(doc: T, report: MergeReport): Merged<T> => ({ doc, report, changed: report.added + report.merged > 0 });

function cleanThread(thread: ManagerThread): ManagerThread {
  return {
    ...thread,
    messages: arr(thread.messages).map((message) => ({ ...message, photos: arr(message.photos) })),
    lastReadAt: isDoc(thread.lastReadAt) ? thread.lastReadAt : {},
    frontDeskTypingUntil: thread.frontDeskTypingUntil ?? null,
  };
}

export function mergeThreads(current: ThreadDocument | null, old: ThreadDocument): Merged<ThreadDocument> {
  const report = newReport();
  const oldById = new Map(arr(old.threads).map((thread) => [thread.id, cleanThread(thread)]));
  const threads = arr(current?.threads).map((thread) => {
    const before = oldById.get(thread.id);
    if (!before) return thread;
    oldById.delete(thread.id);
    const extra = missing<ThreadMessage>(arr(thread.messages), before.messages, (message) => message.id);
    const lastReadAt = { ...thread.lastReadAt };
    for (const [person, at] of Object.entries(before.lastReadAt)) {
      if (!(lastReadAt[person] >= at)) lastReadAt[person] = at;
    }
    const messages = extra.length ? [...extra, ...thread.messages].sort((a, b) => a.createdAt - b.createdAt) : thread.messages;
    return tally(report, thread, { ...thread, messages, lastReadAt });
  });
  for (const thread of oldById.values()) {
    threads.push({ ...thread, frontDeskTypingUntil: null });
    report.added += 1;
  }
  // Bump the counter so cached copies and ETags notice the merge.
  const revision = Math.max(current?.revision ?? 0, old.revision ?? 0) + 1;
  return finish({ ...current, version: 1, revision, threads }, report);
}

export type JobsDoc = { jobs: Record<string, TechJobRecord> };

function cleanJob(jobNumber: string, job: TechJobRecord): TechJobRecord {
  const answers = (rows: ChecklistAnswer[] | undefined, fallback: ChecklistAnswer[]) =>
    Array.isArray(rows) ? rows.map((row) => ({ ...row, photoIds: arr(row.photoIds) })) : fallback;
  const blank = emptyJobRecord(jobNumber, 0);
  return {
    ...blank,
    ...job,
    clock: arr(job.clock),
    photos: arr(job.photos),
    inspection: answers(job.inspection, blank.inspection),
    qc: answers(job.qc, blank.qc),
  };
}

function mergeAnswers(current: ChecklistAnswer[], old: ChecklistAnswer[]): ChecklistAnswer[] {
  const oldById = new Map(old.map((row) => [row.id, row]));
  const rows = current.map((row) => {
    const before = oldById.get(row.id);
    if (!before) return row;
    const photoIds = [...arr(row.photoIds), ...missing(arr(row.photoIds), before.photoIds, (id) => id)];
    const untouched = !row.result && !row.note;
    return { ...row, ...(untouched ? { result: before.result, note: before.note } : {}), photoIds };
  });
  return [...rows, ...missing(current, old, (row) => row.id)];
}

export function mergeJobs(current: JobsDoc | null, old: JobsDoc): Merged<JobsDoc> {
  const report = newReport();
  const jobs: Record<string, TechJobRecord> = { ...current?.jobs };
  const sessionId = (session: ClockSession) => `${session.personId}@${session.startedAt}`;
  for (const [jobNumber, raw] of Object.entries(old.jobs ?? {})) {
    const before = cleanJob(jobNumber, raw);
    const stored = Object.prototype.hasOwnProperty.call(jobs, jobNumber) ? jobs[jobNumber] : undefined;
    const extraClock = missing(arr(stored?.clock), before.clock, sessionId).map((session) => {
      if (session.endedAt != null) return session;
      // A clock left running in the old store would block this person now.
      const endedAt = Math.max(session.startedAt, before.updatedAt || 0);
      report.notes.push(`job ${jobNumber}: closed an open clock for ${session.personId} at the job's last update`);
      return { ...session, endedAt };
    });
    if (!stored) {
      jobs[jobNumber] = { ...before, clock: extraClock };
      report.added += 1;
      continue;
    }
    const now = cleanJob(jobNumber, stored);
    const merged: TechJobRecord = {
      ...now,
      curtisEquipped: now.curtisEquipped ?? before.curtisEquipped,
      clock: extraClock.length ? [...extraClock, ...now.clock].sort((a, b) => a.startedAt - b.startedAt) : now.clock,
      photos: [...missing(now.photos, before.photos, (photo) => photo.id), ...now.photos],
      inspection: mergeAnswers(now.inspection, before.inspection),
      qc: mergeAnswers(now.qc, before.qc),
    };
    jobs[jobNumber] = same(now, merged) ? tally(report, stored, stored) : tally(report, stored, merged);
  }
  return finish({ ...current, jobs }, report);
}

export type TrainingDoc = { people: Record<string, TrainingRecord> };

export function mergeTraining(current: TrainingDoc | null, old: TrainingDoc): Merged<TrainingDoc> {
  const report = newReport();
  const people: Record<string, TrainingRecord> = { ...current?.people };
  for (const [personId, raw] of Object.entries(old.people ?? {})) {
    const before = { ...emptyTraining(personId), ...raw };
    const stored = Object.prototype.hasOwnProperty.call(people, personId) ? people[personId] : undefined;
    if (!stored) {
      people[personId] = before;
      report.added += 1;
      continue;
    }
    const done = arr(stored.modulesDone);
    const signOffs = arr(stored.signOffs);
    people[personId] = tally(report, stored, {
      ...stored,
      modulesDone: [...missing(done, arr(before.modulesDone), (id) => id), ...done],
      signOffs: [...missing(signOffs, arr(before.signOffs), (row) => row.certification), ...signOffs],
    });
  }
  return finish({ ...current, people }, report);
}

/**
 * Old invites come back only after an admin has signed in on Supabase.
 * Importing them sooner would close bootstrap and could lock admins out.
 */
export function mergeInvites(current: Partial<InviteDocument> | null, old: Partial<InviteDocument>): Merged<InviteDocument> {
  const report = newReport();
  const now = normalizeInviteDocument(current);
  now.invites = now.invites.filter(isUsableInvite);
  const before = normalizeInviteDocument(old);
  if (!bootstrapClosed(now, true)) {
    report.kept = before.invites.length;
    report.notes.push("skipped: no admin has signed in on Supabase yet, and old invites would close bootstrap. Sign in, then run this again");
    return finish(now, report);
  }
  const pending = new Set(now.invites.filter((row) => row.usedAt == null).map((row) => row.personId));
  const fresh = missing<TechInvite>(now.invites, before.invites.filter(isUsableInvite), (row) => row.token).filter(
    (row) => row.usedAt != null || (!row.bootstrap && !pending.has(row.personId)),
  );
  report.added = fresh.length;
  report.kept = before.invites.length - fresh.length;
  const admins = missing(now.signedInAdminIds, before.signedInAdminIds, (id) => id);
  report.merged = admins.length;
  return finish({ invites: [...fresh, ...now.invites], signedInAdminIds: [...now.signedInAdminIds, ...admins] }, report);
}

export type BackfillSource = {
  threads?: unknown;
  jobs?: unknown;
  training?: unknown;
  invites?: unknown;
  /** Reads an old photo by its Blob path, such as ngc-tech-photos/<id>. */
  photo?: (key: string) => Promise<Uint8Array | null>;
};

type PhotoRef = { key: string; contentType: string };

const photoRefs = (folder: string, photos: { id: string; contentType: string }[]): PhotoRef[] =>
  photos.map((photo) => ({ key: `${folder}/${photo.id}`, contentType: photo.contentType || "image/jpeg" }));

const threadPhotos = (doc: ThreadDocument) =>
  photoRefs("ngc-manager-photos", arr(doc.threads).flatMap((thread) => arr(thread.messages).flatMap((message) => arr(message.photos))));
const jobPhotos = (doc: JobsDoc) => photoRefs("ngc-tech-photos", Object.values(doc.jobs ?? {}).flatMap((job) => arr(job.photos)));

type Step = {
  key: string;
  old: Doc;
  merge: (current: Doc | null, old: Doc) => Merged<object>;
  photos?: (doc: Doc) => PhotoRef[];
};

function step<T extends object>(
  key: string,
  field: string,
  shape: "list" | "map",
  old: unknown,
  merge: (current: T | null, old: T) => Merged<T>,
  photos?: (doc: T) => PhotoRef[],
): Step[] {
  if (old === undefined || old === null) return [];
  if (!isDoc(old) || !(shape === "list" ? Array.isArray(old[field]) : isDoc(old[field]))) {
    throw new Error(`${key}: the old data has no valid "${field}"`);
  }
  return [
    {
      key,
      old: jsonbSafe(old),
      merge: (current, source) => merge(current as T | null, source as unknown as T),
      photos: photos && ((doc) => photos(doc as unknown as T)),
    },
  ];
}

export type BackfillResult = { docs: Record<string, MergeReport>; photosCopied: number; photosMissing: string[] };

export async function runBackfill(
  store: SupabaseStore,
  source: BackfillSource,
  options: { dryRun?: boolean; allowMissingPhotos?: boolean; log?: Log } = {},
): Promise<BackfillResult> {
  const { dryRun = false, allowMissingPhotos = false, log = () => {} } = options;
  const steps = [
    ...step<ThreadDocument>(DOC_KEYS.threads, "threads", "list", source.threads, mergeThreads, threadPhotos),
    ...step<JobsDoc>(DOC_KEYS.jobs, "jobs", "map", source.jobs, mergeJobs, jobPhotos),
    ...step<TrainingDoc>(DOC_KEYS.training, "people", "map", source.training, mergeTraining),
    ...step<InviteDocument>(DOC_KEYS.invites, "invites", "list", source.invites, mergeInvites),
  ];
  if (!steps.length) throw new Error("No old data found to merge");

  const result: BackfillResult = { docs: {}, photosCopied: 0, photosMissing: [] };

  // Photos first, so no document points at a photo that is still on its way.
  const stored = new Set((await store.listPhotos()).filter((row) => !row.deleted_at).map((row) => row.key));
  const wanted = new Map<string, PhotoRef>();
  for (const ref of steps.flatMap((item) => item.photos?.(item.old) ?? [])) {
    if (!isPhotoKey(ref.key)) throw new Error(`Unsupported photo name: ${ref.key}`);
    if (!stored.has(ref.key)) wanted.set(ref.key, ref);
  }
  for (const ref of wanted.values()) {
    const bytes = source.photo ? await source.photo(ref.key) : null;
    if (!bytes) {
      result.photosMissing.push(ref.key);
      continue;
    }
    if (!dryRun) await store.putPhoto(ref.key, bytes, ref.contentType);
    result.photosCopied += 1;
  }
  if (result.photosMissing.length && !allowMissingPhotos) {
    const message = `${result.photosMissing.length} photo(s) not found in the old data, for example ${result.photosMissing[0]}. Pass --allow-missing-photos to merge without them`;
    if (!dryRun) throw new Error(`${message}. No documents were changed`);
    log(`warning: ${message}`);
  }
  log(`photos: ${result.photosCopied} ${dryRun ? "to copy" : "copied"}, ${result.photosMissing.length} missing`);

  for (const item of steps) {
    for (let attempt = 1; ; attempt += 1) {
      const read = await store.read(item.key);
      const { doc, report, changed } = item.merge(storedDoc(read), item.old);
      if (changed && !dryRun) {
        const written = await store.write(item.key, doc, read.revision, "backfill");
        if (written.status === "conflict") {
          if (attempt >= 5) throw new Error(`${item.key} kept changing. Run the backfill again; it is safe to repeat`);
          continue;
        }
      }
      result.docs[item.key] = report;
      log(`${item.key}: ${report.added} added, ${report.merged} merged, ${report.kept} already there${dryRun ? " (dry run)" : ""}`);
      for (const note of report.notes) log(`  ${note}`);
      break;
    }
  }
  return result;
}
