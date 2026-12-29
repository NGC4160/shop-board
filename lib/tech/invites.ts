import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

export type TechInvite = {
  token: string;
  personId: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
};

type InviteDocument = {
  invites: TechInvite[];
};

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BLOB_PATH = "ngc-tech-invites.json";

function filePath() {
  return path.join(process.cwd(), ".data", BLOB_PATH);
}

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

async function readInvites(): Promise<InviteDocument> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(BLOB_PATH, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return { invites: [] };
    const text = await new Response(result.stream).text();
    if (!text.trim()) return { invites: [] };
    const parsed = JSON.parse(text) as InviteDocument;
    return { invites: Array.isArray(parsed.invites) ? parsed.invites : [] };
  }
  try {
    const raw = await readFile(filePath(), "utf8");
    const parsed = JSON.parse(raw) as InviteDocument;
    return { invites: Array.isArray(parsed.invites) ? parsed.invites : [] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { invites: [] };
    throw error;
  }
}

async function writeInvites(doc: InviteDocument): Promise<void> {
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

export async function issueInvite(personId: string, now = Date.now()): Promise<TechInvite> {
  const doc = await readInvites();
  const invite: TechInvite = {
    token: randomBytes(24).toString("base64url"),
    personId,
    createdAt: now,
    expiresAt: now + INVITE_TTL_MS,
    usedAt: null,
  };
  const invites = doc.invites.filter((row) => row.personId !== personId || row.usedAt != null);
  invites.push(invite);
  await writeInvites({ invites });
  return invite;
}

export async function consumeInvite(token: string, now = Date.now()): Promise<TechInvite | null> {
  const doc = await readInvites();
  const invite = doc.invites.find((row) => row.token === token) ?? null;
  if (!invite || invite.usedAt != null || invite.expiresAt < now) return null;
  invite.usedAt = now;
  await writeInvites(doc);
  return invite;
}
