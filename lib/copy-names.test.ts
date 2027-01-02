import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { POST } from "../app/api/tech/session/route.ts";
import { useEnv } from "./testing/fakes.ts";

const STAFF = /\b(ryan|christine|marlon|hayden|jesse|gorgoglione)\b/i;

/** Names that are data: who can sign in, who a job is assigned to, and Housecall Pro statuses. */
const DATA_FILES = new Set(["lib/tech/roster.ts", "lib/tech/mock-data.ts"]);
const DATA_VALUES = new Set([
  "JESSE- estimate ready to call", "Assigned Hayden Silva",
  "Ryan White", "Christine White", "Marlon Gray", "Hayden Silva", "Ryan Gorgoglione",
]);

function fixedText(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) found.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("fixed copy", () => {
  it("uses roles instead of staff names", () => {
    const files = ["app", "components", "lib", "public"].flatMap((dir) =>
      (readdirSync(dir, { recursive: true }) as string[]).map((file) => path.posix.join(dir, file)).filter((file) => /\.(tsx?|js)$/.test(file) && !file.endsWith(".test.ts")),
    );
    const named: string[] = [];
    for (const file of files) {
      if (DATA_FILES.has(file)) continue;
      for (const text of fixedText(file)) {
        if (DATA_VALUES.has(text) || /^[a-z0-9_-]+$/.test(text) || /^[A-Z0-9_]+$/.test(text)) continue;
        if (STAFF.test(text)) named.push(`${file}: ${text.trim()}`);
      }
    }
    assert.deepEqual(named, []);
  });

  it("points people to management for an invite", async () => {
    const ask = async () => (await (await POST(new Request("http://localhost/api/tech/session", { method: "POST", body: JSON.stringify({ email: "nobody@example.test" }) }))).json()).message;
    let restore = useEnv({ VERCEL: "1", TECH_APP_SESSION_SECRET: "s" });
    try {
      assert.match(await ask(), /^Ask management for a one-time invite link/);
    } finally {
      restore();
    }
    restore = useEnv({ TECH_APP_SESSION_SECRET: "s" });
    try {
      assert.match(await ask(), /ask management for a fresh invite link/);
    } finally {
      restore();
    }
  });
});
