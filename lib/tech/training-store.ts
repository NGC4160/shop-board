import { getBlobText, putBlob, usesBlob, withWriteRetry } from "@/lib/blob-store";
import { assertWritableStorage, isReadOnlyStorage } from "@/lib/storage-mode";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { emptyTraining, MOCK_TRAINING, type SignOff, type TrainingRecord } from "@/lib/tech/training";

type TrainingDocument = { people: Record<string, TrainingRecord> };

const BLOB_PATH = "ngc-tech-training.json";

function filePath() {
  return path.join(process.cwd(), ".data", BLOB_PATH);
}

async function readDoc(): Promise<TrainingDocument> {
  if (isReadOnlyStorage()) return { people: {} };
  if (usesBlob()) {
    const text = await getBlobText(BLOB_PATH);
    if (text == null) return { people: {} };
    const parsed = JSON.parse(text) as TrainingDocument;
    return { people: parsed.people && typeof parsed.people === "object" ? parsed.people : {} };
  }
  try {
    return JSON.parse(await readFile(filePath(), "utf8")) as TrainingDocument;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { people: {} };
    throw error;
  }
}

async function writeDoc(doc: TrainingDocument): Promise<void> {
  assertWritableStorage();
  const body = JSON.stringify(doc);
  if (usesBlob()) {
    await putBlob(BLOB_PATH, body);
    return;
  }
  await mkdir(path.dirname(filePath()), { recursive: true });
  await writeFile(filePath(), body, "utf8");
}

export async function readTraining(personId: string): Promise<TrainingRecord> {
  const doc = await readDoc();
  return doc.people[personId] ?? MOCK_TRAINING[personId] ?? emptyTraining(personId);
}

/** One read for several people. */
export async function readTrainingFor(personIds: string[]): Promise<TrainingRecord[]> {
  const doc = await readDoc();
  return personIds.map((id) => doc.people[id] ?? MOCK_TRAINING[id] ?? emptyTraining(id));
}

export function addSignOff(signOff: SignOff): Promise<TrainingRecord> {
  return withWriteRetry(() => addSignOffOnce(signOff));
}

async function addSignOffOnce(signOff: SignOff): Promise<TrainingRecord> {
  assertWritableStorage();
  const doc = await readDoc();
  const current = doc.people[signOff.personId] ?? MOCK_TRAINING[signOff.personId] ?? emptyTraining(signOff.personId);
  const signOffs = current.signOffs.filter((row) => row.certification !== signOff.certification);
  signOffs.push(signOff);
  const next = { ...current, signOffs };
  doc.people[signOff.personId] = next;
  await writeDoc(doc);
  return next;
}
