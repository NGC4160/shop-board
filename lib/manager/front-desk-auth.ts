import { timingSafeEqual } from "node:crypto";

export const FRONT_DESK_API_TOKEN_ENV = "FRONT_DESK_API_TOKEN";

export function frontDeskApiToken(env: NodeJS.ProcessEnv = process.env): string {
  return env.FRONT_DESK_API_TOKEN?.trim() ?? "";
}

export function isFrontDeskApiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(frontDeskApiToken(env));
}

function readPrefixedToken(header: string, prefix: string): string {
  if (header.length >= prefix.length && header.slice(0, prefix.length).toLowerCase() === prefix) {
    return header.slice(prefix.length).trim();
  }
  return "";
}

/**
 * Front Desk bot path: `Authorization: Bearer $FRONT_DESK_API_TOKEN`.
 * Also accepted, matching the parts board writers:
 * `Authorization: Token`, `X-Api-Key`.
 */
export function readFrontDeskBearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  return (
    readPrefixedToken(header, "bearer ") ||
    readPrefixedToken(header, "token ") ||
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

/** True only when FRONT_DESK_API_TOKEN is set and the request Bearer token matches. */
export function authorizeFrontDeskApi(request: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  const expected = frontDeskApiToken(env);
  if (!expected) return false;
  return safeEqual(readFrontDeskBearerToken(request), expected);
}
