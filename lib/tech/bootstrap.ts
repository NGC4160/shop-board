import { timingSafeEqual } from "node:crypto";
import { findPersonByEmail, isAdmin, type TechPerson } from "@/lib/tech/roster";

const BOOTSTRAP_ADMIN_IDS = new Set(["ryan-white", "christine-white"]);

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function readBearer(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  if (header.length >= 7 && header.slice(0, 7).toLowerCase() === "bearer ") {
    return header.slice(7).trim();
  }
  return "";
}

export function bootstrapSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  return [env.CRON_SECRET, env.PARTS_WRITE_TOKEN]
    .map((value) => value?.trim() ?? "")
    .filter(Boolean);
}

/** True when the caller presents CRON_SECRET or PARTS_WRITE_TOKEN as a Bearer token. */
export function authorizeTechBootstrap(request: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  const presented = readBearer(request);
  if (!presented) return false;
  return bootstrapSecrets(env).some((secret) => safeEqual(presented, secret));
}

/**
 * Bootstrap is limited to the two admin emails already stored in env.
 * Tech emails and unknown addresses are rejected.
 */
export function bootstrapAdminForEmail(
  email: string,
  env: NodeJS.ProcessEnv = process.env,
): TechPerson | null {
  const person = findPersonByEmail(email, env);
  if (!person || !isAdmin(person) || !BOOTSTRAP_ADMIN_IDS.has(person.id)) return null;
  return person;
}
