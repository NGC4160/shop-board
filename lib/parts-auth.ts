import { timingSafeEqual } from "node:crypto";

export const PARTS_WRITE_TOKEN_ENV = "PARTS_WRITE_TOKEN";

export function partsWriteToken(): string {
  return process.env.PARTS_WRITE_TOKEN?.trim() ?? "";
}

export function isPartsWriteConfigured(): boolean {
  return Boolean(partsWriteToken());
}

function readPrefixedToken(header: string, prefix: string): string {
  if (header.length >= prefix.length && header.slice(0, prefix.length).toLowerCase() === prefix) {
    return header.slice(prefix.length).trim();
  }
  return "";
}

/**
 * Current Parts-bot path: `Authorization: Bearer $PARTS_WRITE_TOKEN`.
 * Also accepted so existing NGC bots keep working if they send a close variant:
 * `Authorization: Token $PARTS_WRITE_TOKEN`, `X-Parts-Write-Token`, or `X-Api-Key`.
 */
export function readBearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  return (
    readPrefixedToken(header, "bearer ") ||
    readPrefixedToken(header, "token ") ||
    request.headers.get("x-parts-write-token")?.trim() ||
    request.headers.get("x-api-key")?.trim() ||
    ""
  );
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** True only when PARTS_WRITE_TOKEN is set and the request Bearer token matches. */
export function authorizePartsWrite(request: Request): boolean {
  const expected = partsWriteToken();
  if (!expected) return false;
  return safeEqual(readBearerToken(request), expected);
}
