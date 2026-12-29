import { createHmac, timingSafeEqual } from "node:crypto";
import { findPersonById, type TechPerson } from "@/lib/tech/roster";

export const TECH_SESSION_COOKIE = "ngc_tech_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type TechSession = {
  personId: string;
  issuedAt: number;
  expiresAt: number;
};

function sessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.TECH_APP_SESSION_SECRET?.trim() ?? "";
  if (configured) return configured;
  if (env.VERCEL === "1") return "";
  return "local-dev-tech-session-secret";
}

export function isTechSessionConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(sessionSecret(env));
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function encodeTechSession(personId: string, now = Date.now(), env: NodeJS.ProcessEnv = process.env): string {
  const secret = sessionSecret(env);
  if (!secret) throw new Error("TECH_APP_SESSION_SECRET is not set");
  const session: TechSession = {
    personId,
    issuedAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function decodeTechSession(
  token: string | undefined,
  now = Date.now(),
  env: NodeJS.ProcessEnv = process.env,
): TechSession | null {
  const secret = sessionSecret(env);
  if (!secret || !token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  if (!safeEqual(signature, sign(payload, secret))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TechSession;
    if (!parsed?.personId || typeof parsed.expiresAt !== "number") return null;
    if (parsed.expiresAt < now) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function personFromSessionToken(
  token: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): TechPerson | null {
  const session = decodeTechSession(token, Date.now(), env);
  if (!session) return null;
  return findPersonById(session.personId, env);
}

export function readCookie(header: string | null, name: string): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function sessionCookieHeader(token: string, secure: boolean): string {
  const parts = [
    `${TECH_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookieHeader(secure: boolean): string {
  const parts = [`${TECH_SESSION_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
