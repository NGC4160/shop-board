import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

export type TechInvite = {
  token: string;
  personId: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  /** First-admin bootstrap link. Stops working once any admin has signed in. */
  bootstrap?: boolean;
};

type InviteDocument = {
  invites: TechInvite[];
  /** Admin ids that have already accepted an invite. Bootstrap stays closed after this. */
  signedInAdminIds: string[];
};

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const BOOTSTRAP_INVITE_TTL_MS = 30 * 60 * 1000;
const ADMIN_IDS = new Set(["ryan-white", "christine-white"]);
const BLOB_PATH = "ngc-tech-invites.json";

function filePath() {
  const root = process.env.TECH_INVITE_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
  return path.join(root, BLOB_PATH);
}

function hasBlobToken() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function normalizeDoc(parsed: Partial<InviteDocument> | null | undefined): InviteDocument {
  return {
    invites: Array.isArray(parsed?.invites) ? parsed.invites : [],
    signedInAdminIds: Array.isArray(parsed?.signedInAdminIds)
      ? parsed.signedInAdminIds.filter((id) => typeof id === "string")
      : [],
  };
}

async function readInvites(): Promise<InviteDocument> {
  if (hasBlobToken()) {
    const { get } = await import("@vercel/blob");
    const result = await get(BLOB_PATH, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return normalizeDoc(null);
    const text = await new Response(result.stream).text();
    if (!text.trim()) return normalizeDoc(null);
    return normalizeDoc(JSON.parse(text) as Partial<InviteDocument>);
  }
  try {
    const raw = await readFile(filePath(), "utf8");
    return normalizeDoc(JSON.parse(raw) as Partial<InviteDocument>);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return normalizeDoc(null);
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

export function adminHasSignedIn(doc: Pick<InviteDocument, "invites" | "signedInAdminIds">): boolean {
  if (doc.signedInAdminIds.some((id) => ADMIN_IDS.has(id))) return true;
  return doc.invites.some((row) => ADMIN_IDS.has(row.personId) && row.usedAt != null);
}

function rememberAdminSignIn(doc: InviteDocument, personId: string) {
  if (!ADMIN_IDS.has(personId)) return;
  if (!doc.signedInAdminIds.includes(personId)) doc.signedInAdminIds.push(personId);
}

function newInvite(personId: string, now: number, ttlMs: number, bootstrap = false): TechInvite {
  return {
    token: randomBytes(24).toString("base64url"),
    personId,
    createdAt: now,
    expiresAt: now + ttlMs,
    usedAt: null,
    ...(bootstrap ? { bootstrap: true } : {}),
  };
}

export async function issueInvite(personId: string, now = Date.now()): Promise<TechInvite> {
  const doc = await readInvites();
  const invite = newInvite(personId, now, INVITE_TTL_MS);
  doc.invites = doc.invites.filter((row) => row.personId !== personId || row.usedAt != null);
  doc.invites.push(invite);
  await writeInvites(doc);
  return invite;
}

/**
 * First-admin bootstrap invite. Refuses once Ryan or Christine has accepted any invite.
 * A later call before that replaces the unused bootstrap link for the same admin.
 */
export async function issueFirstAdminInvite(
  personId: string,
  now = Date.now(),
): Promise<{ ok: true; invite: TechInvite } | { ok: false; reason: "admin-exists" | "not-admin" }> {
  if (!ADMIN_IDS.has(personId)) return { ok: false, reason: "not-admin" };
  const doc = await readInvites();
  if (adminHasSignedIn(doc)) return { ok: false, reason: "admin-exists" };
  const invite = newInvite(personId, now, BOOTSTRAP_INVITE_TTL_MS, true);
  doc.invites = doc.invites.filter((row) => row.personId !== personId || row.usedAt != null);
  doc.invites.push(invite);
  await writeInvites(doc);
  return { ok: true, invite };
}

export async function consumeInvite(token: string, now = Date.now()): Promise<TechInvite | null> {
  const doc = await readInvites();
  const invite = doc.invites.find((row) => row.token === token) ?? null;
  if (!invite || invite.usedAt != null || invite.expiresAt < now) return null;
  if (invite.bootstrap && adminHasSignedIn(doc)) return null;
  invite.usedAt = now;
  rememberAdminSignIn(doc, invite.personId);
  if (ADMIN_IDS.has(invite.personId)) {
    for (const row of doc.invites) {
      if (row.bootstrap && row.usedAt == null) row.usedAt = now;
    }
  }
  await writeInvites(doc);
  return invite;
}
