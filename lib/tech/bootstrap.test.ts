import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { POST } from "../../app/api/tech/bootstrap/route.ts";
import { authorizeTechBootstrap, bootstrapAdminForEmail } from "./bootstrap.ts";
import { BOOTSTRAP_INVITE_TTL_MS, consumeInvite, issueFirstAdminInvite } from "./invites.ts";

const ENV_KEYS = [
  "CRON_SECRET",
  "TECH_APP_BOOTSTRAP_SECRET",
  "TECH_APP_SESSION_SECRET",
  "TECH_APP_EMAIL_RYAN_WHITE",
  "TECH_APP_EMAIL_CHRISTINE_WHITE",
  "TECH_APP_EMAIL_MARLON_GRAY",
  "BLOB_READ_WRITE_TOKEN",
  "TECH_INVITE_DATA_DIR",
] as const;

describe("first admin bootstrap", () => {
  const previous = new Map<string, string | undefined>();
  let tempDir = "";

  before(async () => {
    for (const key of ENV_KEYS) previous.set(key, process.env[key]);
    tempDir = await mkdtemp(path.join(tmpdir(), "ngc-bootstrap-"));
    process.env.TECH_INVITE_DATA_DIR = tempDir;
    process.env.CRON_SECRET = "cron-bootstrap-secret";
    delete process.env.TECH_APP_BOOTSTRAP_SECRET;
    process.env.TECH_APP_SESSION_SECRET = "session-bootstrap-secret";
    process.env.TECH_APP_EMAIL_RYAN_WHITE = "ryan@example.test";
    process.env.TECH_APP_EMAIL_CHRISTINE_WHITE = "christine@example.test";
    process.env.TECH_APP_EMAIL_MARLON_GRAY = "marlon@example.test";
    delete process.env.BLOB_READ_WRITE_TOKEN;
  });

  after(async () => {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it("accepts CRON_SECRET or PARTS_WRITE_TOKEN and rejects other callers", () => {
    const env = { CRON_SECRET: "cron-bootstrap-secret", PARTS_WRITE_TOKEN: "parts-bootstrap-secret" };
    const cron = new Request("http://localhost/api/tech/bootstrap", {
      headers: { authorization: "Bearer cron-bootstrap-secret" },
    });
    const parts = new Request("http://localhost/api/tech/bootstrap", {
      headers: { authorization: "Bearer parts-bootstrap-secret" },
    });
    const missing = new Request("http://localhost/api/tech/bootstrap");
    const wrong = new Request("http://localhost/api/tech/bootstrap", {
      headers: { authorization: "Bearer nope" },
    });
    assert.equal(authorizeTechBootstrap(cron, env), true);
    assert.equal(authorizeTechBootstrap(parts, env), true);
    assert.equal(authorizeTechBootstrap(missing, env), false);
    assert.equal(authorizeTechBootstrap(wrong, env), false);
  });

  it("prefers TECH_APP_BOOTSTRAP_SECRET when it is set", () => {
    const env = {
      TECH_APP_BOOTSTRAP_SECRET: "dedicated-bootstrap-secret",
      CRON_SECRET: "cron-bootstrap-secret",
      PARTS_WRITE_TOKEN: "parts-bootstrap-secret",
    };
    const dedicated = new Request("http://localhost/api/tech/bootstrap", {
      headers: { authorization: "Bearer dedicated-bootstrap-secret" },
    });
    const cron = new Request("http://localhost/api/tech/bootstrap", {
      headers: { authorization: "Bearer cron-bootstrap-secret" },
    });
    const parts = new Request("http://localhost/api/tech/bootstrap", {
      headers: { authorization: "Bearer parts-bootstrap-secret" },
    });
    assert.equal(authorizeTechBootstrap(dedicated, env), true);
    assert.equal(authorizeTechBootstrap(cron, env), false);
    assert.equal(authorizeTechBootstrap(parts, env), false);
  });

  it("allows only the configured Ryan or Christine email", () => {
    assert.equal(bootstrapAdminForEmail("Ryan@Example.Test")?.id, "ryan-white");
    assert.equal(bootstrapAdminForEmail("christine@example.test")?.id, "christine-white");
    assert.equal(bootstrapAdminForEmail("marlon@example.test"), null);
    assert.equal(bootstrapAdminForEmail("other@example.test"), null);
  });

  it("issues a short-lived single-use link and closes after the admin signs in", async () => {
    const denied = await POST(
      new Request("http://localhost/api/tech/bootstrap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "ryan@example.test" }),
      }),
    );
    assert.equal(denied.status, 401);

    const tech = await POST(
      new Request("http://localhost/api/tech/bootstrap", {
        method: "POST",
        headers: {
          authorization: "Bearer cron-bootstrap-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "marlon@example.test" }),
      }),
    );
    assert.equal(tech.status, 403);

    const created = await POST(
      new Request("http://localhost/api/tech/bootstrap", {
        method: "POST",
        headers: {
          authorization: "Bearer cron-bootstrap-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "ryan@example.test" }),
      }),
    );
    assert.equal(created.status, 200);
    const body = (await created.json()) as { link: string; expiresAt: number };
    assert.match(body.link, /\/tech\/invite\?token=/);
    assert.ok(body.expiresAt - Date.now() <= BOOTSTRAP_INVITE_TTL_MS + 1000);
    assert.ok(body.expiresAt > Date.now());

    const leftover = await issueFirstAdminInvite("christine-white");
    assert.equal(leftover.ok, true);

    const token = new URL(body.link).searchParams.get("token") ?? "";
    const consumed = await consumeInvite(token);
    assert.equal(consumed?.personId, "ryan-white");
    assert.equal(await consumeInvite(token), null);
    if (leftover.ok) assert.equal(await consumeInvite(leftover.invite.token), null);

    const closed = await POST(
      new Request("http://localhost/api/tech/bootstrap", {
        method: "POST",
        headers: {
          authorization: "Bearer cron-bootstrap-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "christine@example.test" }),
      }),
    );
    assert.equal(closed.status, 409);
    const again = await issueFirstAdminInvite("ryan-white");
    assert.equal(again.ok, false);
  });
});
