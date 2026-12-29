import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { emptyTraining, MOCK_TRAINING, type SignOff, type TrainingRecord } from "@/lib/tech/training";

type TrainingDocument = { people: Record<string, TrainingRecord> };

const BLOB_PATH = "ngc-tech-training.json";

function filePath() {
  return path.join(process.cwd(), ".data", BLOB_PATH);
}

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

async function readDoc(): Promise<TrainingDocument> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(BLOB_PATH, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return { people: {} };
    const text = await new Response(result.stream).text();
    if (!text.trim()) return { people: {} };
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

export async function readTraining(personId: string): Promise<TrainingRecord> {
  const doc = await readDoc();
  return doc.people[personId] ?? MOCK_TRAINING[personId] ?? emptyTraining(personId);
}

export async function addSignOff(signOff: SignOff): Promise<TrainingRecord> {
  const doc = await readDoc();
  const current = doc.people[signOff.personId] ?? MOCK_TRAINING[signOff.personId] ?? emptyTraining(signOff.personId);
  const signOffs = current.signOffs.filter((row) => row.certification !== signOff.certification);
  signOffs.push(signOff);
  const next = { ...current, signOffs };
  doc.people[signOff.personId] = next;
  await writeDoc(doc);
  return next;
}
