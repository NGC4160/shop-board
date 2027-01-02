import { readFile } from "node:fs/promises";
import { parseArgs, type ParseArgsConfig } from "node:util";
import { resolveSupabaseTarget, type SupabaseEnvironment } from "@/lib/storage-mode";
import { createSupabaseStore, type DocRead, type SupabaseStore } from "@/lib/supabase/client";

export const DOC_KEYS = {
  parts: "ngc-parts-board.json",
  board: "ngc-shop-board.json",
  threads: "ngc-manager-threads.json",
  jobs: "ngc-tech-jobs.json",
  training: "ngc-tech-training.json",
  invites: "ngc-tech-invites.json",
  people: "ngc-people.json",
  stock: "ngc-stock-catalog.json",
  testStock: "ngc-stock-catalog.preview.json",
} as const;

export type Doc = Record<string, unknown>;
export type Log = (line: string) => void;
type Env = Record<string, string | undefined>;

export function isDoc(value: unknown): value is Doc {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function readJsonFile(file: string): Promise<unknown> {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error(`${file} is not valid JSON`);
  }
}

/** Opens the project named by --target. Scripts always need SUPABASE_PROJECT_REF_LIVE. */
export async function openTarget(target: string | undefined, env: Env = process.env): Promise<SupabaseStore> {
  if (target !== "live" && target !== "test") throw new Error("Pass --target live or --target test");
  const resolved = resolveSupabaseTarget(env, target as SupabaseEnvironment, { requireLiveRef: true });
  if (!resolved.ok) throw new Error(`Refusing to run: ${resolved.reason}`);
  const store = createSupabaseStore(resolved.target);
  await store.checkEnvironment();
  return store;
}

export function storedDoc(read: DocRead): Doc | null {
  return read.status === "ok" ? read.doc : null;
}

export async function writeOrFail(store: SupabaseStore, key: string, doc: Doc, expected: number | null, source: string): Promise<number> {
  const result = await store.write(key, doc, expected, source);
  if (result.status === "conflict") throw new Error(`${key} changed while this script was running. Nothing more was written. Run it again.`);
  return result.revision;
}

export function parseCli<T extends NonNullable<ParseArgsConfig["options"]>>(options: T, argv = process.argv.slice(2)) {
  return parseArgs({ args: argv, options, allowPositionals: true, strict: true });
}

export function runCli(main: () => Promise<void>) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

/** Reads a file, or returns null when it does not exist. */
export async function readOptionalFile(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || (error as NodeJS.ErrnoException).code === "ENOTDIR") return null;
    throw error;
  }
}
