import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { POST } from "../app/api/tech/session/route.ts";
import { plainSyncError, plainSyncSkip } from "./hcp-sync-status.ts";
import { roleName, TEST_SIGN_IN_NOTE } from "./plain-copy.ts";
import { READ_ONLY_MESSAGE } from "./storage-mode.ts";
import { useEnv } from "./testing/fakes.ts";

const WORDS = /\brevisions?\b|idempoten|\bcents?\b|\bdeployment\b|\bcommit\b|\bmock\b|\bblob\b|\bvercel\b|next dev|\btoken\b|\bAPI\b|\bJSON\b|\bpayload\b|\bsnapshot\b|\bdiff\b|credentials|\benv\b|\bupsert|\bendpoint\b|\bwebhook\b|not configured|stock store|scrubbing/i;
const ENV_NAME = /\b[A-Z]{2,}_[A-Z0-9_]{2,}\b/;
const PHASE = /\bphase ?\d/i;

const list = (dir: string) =>
  (readdirSync(dir, { recursive: true }) as string[]).map((file) => path.posix.join(dir, file)).filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts"));

/** Text a person could read. Logs, thrown errors, and code-like values are left out. */
function readableText(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText())) return;
    if (ts.isNewExpression(node) && /Error$/.test(node.expression.getText())) return;
    if (ts.isJsxAttribute(node) && /className|href|src/.test(node.name.getText())) return;
    if (ts.isJsxText(node)) found.push(node.text.trim());
    else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      const text = node.text.trim();
      // One lowercase word, a path, or a header is code.
      if (/\s/.test(text) || /^[A-Z][a-z]+$/.test(text) || (ts.isTemplateLiteralToken(node) && /^[a-z]+$/.test(text))) found.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.filter((text) => text && !/^(var |\(function)|Path=\/|no-store|America\/Chicago/.test(text));
}

const hasJargon = (text: string) => ENV_NAME.test(text) || PHASE.test(text) || WORDS.test(text);

describe("plain wording", () => {
  it("catches developer wording", () => {
    for (const text of ["Phase 2 will compare", "Set TECH_APP_MOCK=1", "cents", "Revision conflict", "Idempotency-Key is required", "This deployment"]) assert.ok(hasJargon(text), text);
    for (const text of ["Inventory value", "This does not change QuickBooks.", "Count correction"]) assert.ok(!hasJargon(text), text);
  });

  it("keeps developer wording off every screen and out of the messages they show", () => {
    const screens = [...list("app"), ...list("components")].filter((file) => file.endsWith(".tsx"));
    // Routes that only other programs call keep their technical messages.
    const routes = ["app/api/stock", "app/api/tech", "app/api/manager", "app/api/people"].flatMap(list).filter((file) => !/bootstrap|front-desk/.test(file));
    const helpers = [
      ...list("lib/stock").filter((file) => !/migrations|store\.ts|sample|offline-ping/.test(file)),
      "lib/plain-copy.ts", ...list("lib/people"), "lib/hcp-client.ts", "lib/tech/hcp-adapter.ts", "lib/tech/approved-work.ts", "lib/tech/request-auth.ts",
      "lib/manager/hcp-reads.ts", "lib/manager/request-auth.ts", "lib/manager/threads.ts", "lib/manager/thread-poll.ts",
    ];
    // A logged detail and an authorization scheme.
    const allowed = new Set(["PARTS_WRITE_TOKEN is not configured", "Token"]);
    const found = [...screens, ...routes, ...helpers].flatMap((file) =>
      readableText(file).filter((text) => !allowed.has(text) && hasJargon(text)).map((text) => `${file}: ${text}`),
    );
    assert.deepEqual(found, []);
    assert.ok(!hasJargon(READ_ONLY_MESSAGE));
  });

  it("keeps developer wording out of the rendered snapshots", () => {
    for (const file of readdirSync("lib/stock/snapshots")) {
      const text = readFileSync(path.join("lib/stock/snapshots", file), "utf8").replace(/<textarea[\s\S]*?<\/textarea>/g, "").replace(/<[^>]+>/g, " ");
      assert.ok(!hasJargon(text), file);
    }
  });

  it("explains sign-in problems plainly", async () => {
    assert.equal(TEST_SIGN_IN_NOTE, "Test sign-in (turned off on the live app)");
    assert.equal(roleName("service_manager"), "Service manager");
    const post = async (body: string) => (await (await POST(new Request("http://localhost/api/tech/session", { method: "POST", body }))).json()).error as string;
    let restore = useEnv({ VERCEL: "1", VERCEL_ENV: "production", TECH_APP_SESSION_SECRET: "" });
    const quiet = console.error;
    console.error = () => undefined;
    try {
      assert.equal(await post("{}"), "Sign-in is not set up yet. Ask management for help.");
    } finally {
      console.error = quiet;
      restore();
    }
    restore = useEnv({ TECH_APP_SESSION_SECRET: "s" });
    try {
      assert.equal(await post("{}"), "Enter your work email.");
      assert.ok(!hasJargon(await post("nope")));
    } finally {
      restore();
    }
  });

  it("explains Housecall Pro sync problems plainly", () => {
    assert.equal(plainSyncSkip("HOUSECALL_PRO_API_KEY (or HCP_API_KEY) is not set."), "Housecall Pro is not connected yet.");
    assert.match(plainSyncError("Housecall Pro 401 Unauthorized"), /refused the connection/);
    assert.equal(plainSyncError("Housecall Pro 502 Bad Gateway"), "Could not sync with Housecall Pro. Try again in a moment.");
    assert.equal(plainSyncError(undefined), plainSyncError("fetch failed"));
  });
});
