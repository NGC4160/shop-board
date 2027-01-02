import { getBlobText, putBlob, usesBlob, usesSupabase, withWriteRetry } from "@/lib/blob-store";
import { assertWritableStorage, isReadOnlyStorage } from "@/lib/storage-mode";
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

export type InviteDocument = {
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

export function normalizeInviteDocument(parsed: Partial<InviteDocument> | null | undefined): InviteDocument {
  return {
    invites: Array.isArray(parsed?.invites) ? parsed.invites : [],
    signedInAdminIds: Array.isArray(parsed?.signedInAdminIds)
      ? parsed.signedInAdminIds.filter((id) => typeof id === "string")
      : [],
  };
}

async function readInvites(): Promise<InviteDocument> {
  if (isReadOnlyStorage()) return normalizeInviteDocument(null);
  if (usesBlob()) {
    const text = await getBlobText(BLOB_PATH);
    if (text == null) return normalizeInviteDocument(null);
    const doc = normalizeInviteDocument(JSON.parse(text) as Partial<InviteDocument>);
    if (usesSupabase()) doc.invites = doc.invites.filter(isUsableInvite);
    return doc;
  }
  try {
    const raw = await readFile(filePath(), "utf8");
    return normalizeInviteDocument(JSON.parse(raw) as Partial<InviteDocument>);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return normalizeInviteDocument(null);
    throw error;
  }
}

async function writeInvites(doc: InviteDocument): Promise<void> {
  assertWritableStorage();
  const body = JSON.stringify(doc);
  if (usesBlob()) {
    await putBlob(BLOB_PATH, body);
    return;
  }
  await mkdir(path.dirname(filePath()), { recursive: true });
  await writeFile(filePath(), body, "utf8");
}

/** A stored invite that can be matched. Rows without a token are ignored. */
export function isUsableInvite(row: unknown): row is TechInvite {
  if (!row || typeof row !== "object") return false;
  const invite = row as Partial<TechInvite>;
  return typeof invite.token === "string" && invite.token !== "" && typeof invite.personId === "string";
}

export function isInviteAdmin(personId: string): boolean {
  return ADMIN_IDS.has(personId);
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

export function issueInvite(personId: string, now = Date.now()): Promise<TechInvite> {
  return withWriteRetry(() => issueInviteOnce(personId, now));
}

async function issueInviteOnce(personId: string, now: number): Promise<TechInvite> {
  assertWritableStorage();
  const doc = await readInvites();
  const invite = newInvite(personId, now, INVITE_TTL_MS);
  doc.invites = doc.invites.filter((row) => row.personId !== personId || row.usedAt != null);
  doc.invites.push(invite);
  await writeInvites(doc);
  return invite;
}

/** Withdraws any unused link for one person. */
export function revokeInvites(personId: string): Promise<void> {
  return withWriteRetry(async () => {
    assertWritableStorage();
    const doc = await readInvites();
    const kept = doc.invites.filter((row) => row.personId !== personId || row.usedAt != null);
    if (kept.length === doc.invites.length) return;
    await writeInvites({ ...doc, invites: kept });
  });
}

/** For each person, when they last signed in with a link and when an unused one expires. */
export async function inviteStatus(now = Date.now()): Promise<Map<string, { lastUsedAt: number | null; pendingUntil: number | null }>> {
  const doc = await readInvites();
  const status = new Map<string, { lastUsedAt: number | null; pendingUntil: number | null }>();
  for (const row of doc.invites.filter(isUsableInvite)) {
    const entry = status.get(row.personId) ?? { lastUsedAt: null, pendingUntil: null };
    if (row.usedAt != null) entry.lastUsedAt = Math.max(entry.lastUsedAt ?? 0, row.usedAt);
    else if (row.expiresAt >= now) entry.pendingUntil = Math.max(entry.pendingUntil ?? 0, row.expiresAt);
    status.set(row.personId, entry);
  }
  return status;
}

type FirstAdminResult = { ok: true; invite: TechInvite } | { ok: false; reason: "admin-exists" | "not-admin" };

/**
 * Whether bootstrap is closed. Signing in always leaves a used invite behind,
 * so on Supabase a document with no invites at all never blocks an admin.
 */
export function bootstrapClosed(doc: InviteDocument, supabase = usesSupabase()): boolean {
  if (supabase && doc.invites.length === 0) return false;
  return adminHasSignedIn(doc);
}

/**
 * First-admin bootstrap invite. Refuses once Ryan or Christine has accepted any invite.
 * A later call before that replaces the unused bootstrap link for the same admin.
 */

export function issueFirstAdminInvite(personId: string, now = Date.now()): Promise<FirstAdminResult> {
  return withWriteRetry(() => issueFirstAdminInviteOnce(personId, now));
}

async function issueFirstAdminInviteOnce(personId: string, now: number): Promise<FirstAdminResult> {
  if (!ADMIN_IDS.has(personId)) return { ok: false, reason: "not-admin" };
  assertWritableStorage();
  const doc = await readInvites();
  if (bootstrapClosed(doc)) return { ok: false, reason: "admin-exists" };
  // Drop stale markers so the link issued here can be used.
  if (usesSupabase()) doc.signedInAdminIds = doc.signedInAdminIds.filter((id) => !ADMIN_IDS.has(id));
  const invite = newInvite(personId, now, BOOTSTRAP_INVITE_TTL_MS, true);
  doc.invites = doc.invites.filter((row) => row.personId !== personId || row.usedAt != null);
  doc.invites.push(invite);
  await writeInvites(doc);
  return { ok: true, invite };
}

export function consumeInvite(token: string, now = Date.now()): Promise<TechInvite | null> {
  return withWriteRetry(() => consumeInviteOnce(token, now));
}

async function consumeInviteOnce(token: string, now: number): Promise<TechInvite | null> {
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
