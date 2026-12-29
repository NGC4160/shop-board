import type { SharedPartsDocument } from "@/lib/parts-board";

/** Missing revision on an older blob is treated as 0. The next write stores 1. */
export function partsDocumentRevision(doc: SharedPartsDocument | null | undefined): number {
  const value = doc?.revision;
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return 0;
}

export function nextPartsRevision(doc: SharedPartsDocument | null | undefined): number {
  return partsDocumentRevision(doc) + 1;
}

export function readIfMatchToken(request: Request): string | null {
  const header = request.headers.get("if-match");
  if (header == null) return null;
  const token = header.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
  if (!token || token === "*") return null;
  return token;
}

/**
 * Optional If-Match gate.
 *
 * Callers may send either the document `revision` or the legacy `updatedAt`
 * timestamp. Omitting the header keeps the existing write path so current
 * Parts-bot POSTs still succeed. A mismatch does not write.
 */
export function partsRevisionConflict(
  request: Request,
  current: SharedPartsDocument | null,
): { conflict: true; revision: number; updatedAt: number } | { conflict: false } {
  const token = readIfMatchToken(request);
  if (token == null) return { conflict: false };
  const revision = partsDocumentRevision(current);
  const updatedAt = current?.updatedAt ?? 0;
  if (token === String(revision) || token === String(updatedAt)) {
    return { conflict: false };
  }
  return { conflict: true, revision, updatedAt };
}
