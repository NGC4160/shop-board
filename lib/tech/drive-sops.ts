import { googleAccessToken } from "@/lib/tech/google-auth";
import {
  cleanSopBody,
  isBlockedSopName,
  matchApprovedSop,
  MOCK_SOPS,
  type SopDoc,
} from "@/lib/tech/sops";

const DEFAULT_SOP_FOLDER = "1-NjzSQxTsbXqlOhbK7ptZzg1H5G2ntdh";
const DEFAULT_BATTERY_HANDOUT = "1XZa1qLAVZC1ypJc1aLOy-unEsBAfTOe_nI1zUD2Ghgo";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const DOC_MIME = "application/vnd.google-apps.document";
const CACHE_MS = 5 * 60 * 1000;

type DriveFile = { id: string; name: string; mimeType: string };

let cache: { at: number; docs: SopDoc[] } | null = null;

async function driveGet(token: string, url: string): Promise<Response> {
  return fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
}

function driveUrl(path: string, params: Record<string, string>): string {
  const url = new URL(`https://www.googleapis.com/drive/v3/${path}`);
  url.searchParams.set("supportsAllDrives", "true");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

async function listFolder(token: string, folderId: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken = "";
  do {
    const listed = await driveGet(
      token,
      driveUrl("files", {
        q: `'${folderId}' in parents and trashed = false`,
        fields: "nextPageToken,files(id,name,mimeType)",
        pageSize: "100",
        includeItemsFromAllDrives: "true",
        ...(pageToken ? { pageToken } : {}),
      }),
    );
    if (!listed.ok) throw new Error(`Drive list ${listed.status}`);
    const body = (await listed.json()) as { files?: DriveFile[]; nextPageToken?: string };
    files.push(...(body.files ?? []));
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);
  return files;
}

async function listApprovedFiles(token: string, folderId: string, depth = 0): Promise<DriveFile[]> {
  if (depth > 3) return [];
  const children = await listFolder(token, folderId);
  const files: DriveFile[] = [];
  for (const child of children) {
    if (isBlockedSopName(child.name)) continue;
    if (child.mimeType === FOLDER_MIME) {
      files.push(...(await listApprovedFiles(token, child.id, depth + 1)));
      continue;
    }
    files.push(child);
  }
  return files;
}

async function exportDoc(token: string, file: DriveFile): Promise<string> {
  if (file.mimeType === DOC_MIME) {
    const response = await driveGet(
      token,
      driveUrl(`files/${file.id}/export`, { mimeType: "text/plain" }),
    );
    if (!response.ok) return "";
    return response.text();
  }
  return `${file.name}. Open this approved file from the shop Drive Procedures folder.`;
}

function preferDoc(current: DriveFile | undefined, next: DriveFile): DriveFile {
  if (!current) return next;
  if (current.mimeType !== DOC_MIME && next.mimeType === DOC_MIME) return next;
  return current;
}

async function fileMeta(token: string, fileId: string): Promise<DriveFile | null> {
  const response = await driveGet(
    token,
    driveUrl(`files/${fileId}`, { fields: "id,name,mimeType" }),
  );
  if (!response.ok) return null;
  return (await response.json()) as DriveFile;
}

export async function loadTechSops(): Promise<{ mock: boolean; docs: SopDoc[] }> {
  if (process.env.TECH_APP_MOCK === "1") return { mock: true, docs: MOCK_SOPS };
  const serviceJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!serviceJson) return { mock: true, docs: MOCK_SOPS };
  if (cache && Date.now() - cache.at < CACHE_MS) return { mock: false, docs: cache.docs };

  try {
    const token = await googleAccessToken(serviceJson, "https://www.googleapis.com/auth/drive.readonly");
    const folderId = process.env.TECH_SOP_FOLDER_ID?.trim() || DEFAULT_SOP_FOLDER;
    const files = await listApprovedFiles(token, folderId);
    const chosen = new Map<string, DriveFile>();
    for (const file of files) {
      const match = matchApprovedSop(file.name);
      if (!match) continue;
      chosen.set(match.id, preferDoc(chosen.get(match.id), file));
    }

    if (!chosen.has("battery-handout")) {
      const handoutId = process.env.TECH_BATTERY_HANDOUT_ID?.trim() || DEFAULT_BATTERY_HANDOUT;
      const handout = await fileMeta(token, handoutId);
      if (handout && !isBlockedSopName(handout.name)) chosen.set("battery-handout", handout);
    }

    const docs: SopDoc[] = [];
    for (const matcher of [
      "tech-sop",
      "battery-handout",
      "seven-point",
      "qc",
      "motor",
      "gas",
      "diagnose",
      "wash",
    ]) {
      const file = chosen.get(matcher);
      const mock = MOCK_SOPS.find((row) => row.id === matcher);
      if (!file) {
        if (mock) docs.push(mock);
        continue;
      }
      const match = matchApprovedSop(file.name) ?? mock;
      if (!match) continue;
      const text = cleanSopBody(await exportDoc(token, file));
      docs.push({
        id: matcher,
        title: file.name,
        section: "section" in match ? match.section : mock?.section || matcher,
        body: text || mock?.body || matcher,
        driveFileId: file.id,
        checklistKeys: "checklistKeys" in match ? match.checklistKeys : mock?.checklistKeys || [],
      });
    }

    const liveCount = docs.filter((doc) => doc.driveFileId).length;
    if (!liveCount) return { mock: true, docs: MOCK_SOPS };
    cache = { at: Date.now(), docs };
    return { mock: false, docs };
  } catch {
    return { mock: true, docs: MOCK_SOPS };
  }
}
