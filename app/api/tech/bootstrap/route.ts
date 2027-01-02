import { authorizeTechBootstrap, bootstrapAdminForEmail, bootstrapSecrets } from "@/lib/tech/bootstrap";
import { findActive } from "@/lib/people/people";
import { readPeople } from "@/lib/people/store";
import { readOnlyGuard } from "@/lib/storage-mode";
import { issueFirstAdminInvite } from "@/lib/tech/invites";
import { isTechSessionConfigured } from "@/lib/tech/session";

export const dynamic = "force-dynamic";

/**
 * One-time first-admin invite. No tech session yet, so the caller proves they
 * hold TECH_APP_BOOTSTRAP_SECRET when that is set, otherwise CRON_SECRET or
 * PARTS_WRITE_TOKEN. Closes after Ryan or Christine signs in.
 */
export async function POST(request: Request) {
  if (bootstrapSecrets().length === 0) {
    return Response.json({ ok: false, error: "Bootstrap secret is not configured" }, { status: 503 });
  }
  if (!authorizeTechBootstrap(request)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  if (!isTechSessionConfigured()) {
    return Response.json({ ok: false, error: "TECH_APP_SESSION_SECRET is not set" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email?.trim() ?? "";
  if (!email) return Response.json({ ok: false, error: "Admin email is required" }, { status: 400 });

  const person = bootstrapAdminForEmail(email);
  if (!person) {
    return Response.json(
      { ok: false, error: "Bootstrap is limited to an admin email" },
      { status: 403 },
    );
  }

  // Someone whose admin access was taken away cannot come back this way.
  if (findActive(await readPeople(), person.id)?.role !== "admin") {
    return Response.json({ ok: false, error: "Bootstrap is limited to an admin email" }, { status: 403 });
  }

  const issued = await issueFirstAdminInvite(person.id);
  if (!issued.ok) {
    const status = issued.reason === "admin-exists" ? 409 : 403;
    const error =
      issued.reason === "admin-exists"
        ? "An admin has already signed in"
        : "Bootstrap is limited to an admin email";
    return Response.json({ ok: false, error }, { status });
  }

  const origin = new URL(request.url).origin;
  return Response.json({
    ok: true,
    person: { id: person.id, name: person.name, role: person.role },
    expiresAt: issued.invite.expiresAt,
    link: `${origin}/tech/invite?token=${encodeURIComponent(issued.invite.token)}`,
  });
}
