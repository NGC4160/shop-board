import { getBlobBytes, getBlobText, putBlob, usesBlob, withWriteRetry } from "@/lib/blob-store";
import { assertWritableStorage, isReadOnlyStorage, READ_ONLY_MESSAGE } from "@/lib/storage-mode";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { emptyJobRecord, type TechJobRecord, type TechPhotoMeta } from "@/lib/tech/phase2";

type JobDocument = {
  jobs: Record<string, TechJobRecord>;
};

const BLOB_PATH = "ngc-tech-jobs.json";

function filePath() {
  return path.join(process.cwd(), ".data", BLOB_PATH);
}

function photoFile(id: string) {
  return path.join(process.cwd(), ".data", "ngc-tech-photos", id);
}

async function readDoc(): Promise<JobDocument> {
  if (isReadOnlyStorage()) return { jobs: {} };
  if (usesBlob()) {
    const text = await getBlobText(BLOB_PATH);
    if (text == null) return { jobs: {} };
    const parsed = JSON.parse(text) as JobDocument;
    return { jobs: parsed.jobs && typeof parsed.jobs === "object" ? parsed.jobs : {} };
  }
  try {
    const raw = await readFile(filePath(), "utf8");
    const parsed = JSON.parse(raw) as JobDocument;
    return { jobs: parsed.jobs && typeof parsed.jobs === "object" ? parsed.jobs : {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { jobs: {} };
    throw error;
  }
}

async function writeDoc(doc: JobDocument): Promise<void> {
  assertWritableStorage();
  const body = JSON.stringify(doc);
  if (usesBlob()) {
    await putBlob(BLOB_PATH, body);
    return;
  }
  await mkdir(path.dirname(filePath()), { recursive: true });
  await writeFile(filePath(), body, "utf8");
}

export async function readTechJobRecord(jobNumber: string): Promise<TechJobRecord> {
  const doc = await readDoc();
  return doc.jobs[jobNumber] ?? emptyJobRecord(jobNumber);
}

export async function listTechJobRecords(): Promise<TechJobRecord[]> {
  const doc = await readDoc();
  return Object.values(doc.jobs);
}

let jobWriteChain: Promise<unknown> = Promise.resolve();

function enqueueJobWrite<T>(task: () => Promise<T>): Promise<T> {
  const attempt = () => withWriteRetry(task);
  const run = jobWriteChain.then(attempt, attempt);
  jobWriteChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function updateTechJobRecord(
  jobNumber: string,
  mutate: (record: TechJobRecord) => TechJobRecord | string,
): Promise<{ ok: true; record: TechJobRecord } | { ok: false; error: string }> {
  if (isReadOnlyStorage()) return { ok: false, error: READ_ONLY_MESSAGE };
  return enqueueJobWrite(async () => {
    const doc = await readDoc();
    const current = doc.jobs[jobNumber] ?? emptyJobRecord(jobNumber);
    const next = mutate({
      ...current,
      clock: current.clock.map((session) => ({ ...session })),
      photos: [...current.photos],
      inspection: current.inspection.map((row) => ({ ...row, photoIds: [...row.photoIds] })),
      qc: current.qc.map((row) => ({ ...row, photoIds: [...row.photoIds] })),
    });
    if (typeof next === "string") return { ok: false, error: next };
    next.updatedAt = Date.now();
    doc.jobs[jobNumber] = next;
    await writeDoc(doc);
    return { ok: true, record: next };
  });
}

export async function saveTechPhoto(meta: TechPhotoMeta, bytes: Buffer): Promise<void> {
  assertWritableStorage();
  if (usesBlob()) {
    await putBlob(`ngc-tech-photos/${meta.id}`, bytes, meta.contentType);
    return;
  }
  await mkdir(path.dirname(photoFile(meta.id)), { recursive: true });
  await writeFile(photoFile(meta.id), bytes);
}

export async function readTechPhoto(id: string): Promise<Buffer | null> {
  if (isReadOnlyStorage()) return null;
  if (usesBlob()) {
    return getBlobBytes(`ngc-tech-photos/${id}`);
  }
  try {
    return await readFile(photoFile(id));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** One read for a job's record and this person's open clock. */
export async function readTechJobWithClock(jobNumber: string, personId: string) {
  const doc = await readDoc();
  return {
    record: doc.jobs[jobNumber] ?? emptyJobRecord(jobNumber),
    openClock: openClockIn(Object.values(doc.jobs), personId),
  };
}

export async function findOpenClock(
  personId: string,
): Promise<{ jobNumber: string; startedAt: number } | null> {
  return openClockIn(await listTechJobRecords(), personId);
}

function openClockIn(
  records: TechJobRecord[],
  personId: string,
): { jobNumber: string; startedAt: number } | null {
  for (const record of records) {
    const open = record.clock.find((session) => session.personId === personId && session.endedAt == null);
    if (open) return { jobNumber: record.jobNumber, startedAt: open.startedAt };
  }
  return null;
}
