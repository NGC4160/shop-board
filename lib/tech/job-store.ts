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

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

async function readDoc(): Promise<JobDocument> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(BLOB_PATH, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return { jobs: {} };
    const text = await new Response(result.stream).text();
    if (!text.trim()) return { jobs: {} };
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
  const run = jobWriteChain.then(task, task);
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
  if (hasBlobToken()) {
    const { put } = await import("@vercel/blob");
    await put(`ngc-tech-photos/${meta.id}`, bytes, {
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

export async function readTechPhoto(id: string): Promise<Buffer | null> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(`ngc-tech-photos/${id}`, { access: "private", useCache: false });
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

export async function findOpenClock(
  personId: string,
): Promise<{ jobNumber: string; startedAt: number } | null> {
  const records = await listTechJobRecords();
  for (const record of records) {
    const open = record.clock.find((session) => session.personId === personId && session.endedAt == null);
    if (open) return { jobNumber: record.jobNumber, startedAt: open.startedAt };
  }
  return null;
}
