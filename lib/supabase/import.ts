import { partIsSoftDeleted } from "@/lib/inventory";
import { parseSharedPartsDocument } from "@/lib/parts-board";
import { parseSharedBoardDocument } from "@/lib/shared-board";
import { migrateStockDocument } from "@/lib/stock/migrations";
import type { SupabaseEnvironment } from "@/lib/storage-mode";
import { DOC_KEYS, isDoc, storedDoc, writeOrFail, type Doc, type Log } from "@/lib/supabase/cli";
import type { SupabaseStore } from "@/lib/supabase/client";
import { docChecksum, jsonbSafe } from "@/lib/supabase/json";

export type ImportKind = "parts" | "board" | "stock";
export type Counts = Record<string, number>;

/** Fields the API adds to a response. They are not part of the stored document. */
export const RESPONSE_ONLY_FIELDS = ["ok", "empty", "configured", "readOnly", "wrote", "migrated", "upserted", "removed"];

/** The snapshots Ryan approved for the move to Supabase. */
export const APPROVED_COUNTS: Partial<Record<ImportKind, Counts>> = {
  parts: { revision: 32, parts: 14, inventory: 57, inventoryDeleted: 40 },
  board: { jobs: 25, prefs: 2, dismissed: 27 },
};

export function stripResponseFields(doc: Doc): { doc: Doc; stripped: string[] } {
  const stripped = RESPONSE_ONLY_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(doc, field));
  const kept = Object.fromEntries(Object.entries(doc).filter(([field]) => !stripped.includes(field)));
  return { doc: kept, stripped };
}

export function detectKind(raw: unknown): ImportKind | null {
  if (!isDoc(raw)) return null;
  if (Array.isArray(raw.items) && Array.isArray(raw.movements)) return "stock";
  if (Array.isArray(raw.parts) || Array.isArray(raw.inventory)) return "parts";
  if (Array.isArray(raw.jobs)) return "board";
  return null;
}

export function importKey(kind: ImportKind, environment: SupabaseEnvironment): string {
  if (kind === "stock") return environment === "live" ? DOC_KEYS.stock : DOC_KEYS.testStock;
  return DOC_KEYS[kind];
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isDeleted = (row: unknown) => isDoc(row) && partIsSoftDeleted(row);

export function countDoc(kind: ImportKind, doc: Doc): Counts {
  if (kind === "parts") {
    return {
      revision: typeof doc.revision === "number" ? doc.revision : 0,
      parts: list(doc.parts).length,
      inventory: list(doc.inventory).length,
      inventoryDeleted: list(doc.inventory).filter(isDeleted).length,
    };
  }
  if (kind === "board") {
    return {
      jobs: list(doc.jobs).length,
      prefs: isDoc(doc.prefs) ? Object.keys(doc.prefs).length : 0,
      dismissed: list(doc.dismissedJobNumbers).length,
    };
  }
  return {
    revision: typeof doc.revision === "number" ? doc.revision : 0,
    items: list(doc.items).length,
    itemsDeleted: list(doc.items).filter(isDeleted).length,
    movements: list(doc.movements).length,
  };
}

export function formatCounts(counts: Counts): string {
  return Object.entries(counts)
    .map(([name, value]) => `${name}=${value}`)
    .join(" ");
}

function differences(expected: Counts, actual: Counts): string[] {
  return Object.entries(expected)
    .filter(([name, value]) => actual[name] !== value)
    .map(([name, value]) => `${name} is ${actual[name]}, expected ${value}`);
}

/** Rows the app would silently ignore when it loads this document. */
function droppedRows(kind: ImportKind, doc: Doc, counts: Counts): string[] {
  if (kind === "parts") {
    const parsed = parseSharedPartsDocument(doc)!;
    return differences({ parts: counts.parts, inventory: counts.inventory }, countDoc("parts", parsed));
  }
  if (kind === "board") {
    const parsed = parseSharedBoardDocument(doc)!;
    return differences({ jobs: counts.jobs, dismissed: counts.dismissed }, countDoc("board", parsed));
  }
  return [];
}

export type PreparedImport = { kind: ImportKind; file: string; doc: Doc; stripped: string[]; counts: Counts; checksum: string; warnings: string[] };

export function prepareImport(
  file: string,
  raw: unknown,
  options: { kind?: ImportKind; expectApproved?: boolean; allowDropped?: boolean } = {},
): PreparedImport {
  if (!isDoc(raw)) throw new Error(`${file}: expected a JSON object`);
  if (raw.ok === false) throw new Error(`${file}: this is an error response, not a snapshot`);
  if (raw.configured === false) throw new Error(`${file}: this response came from a deployment with no storage`);
  const kind = options.kind ?? detectKind(raw);
  if (!kind) throw new Error(`${file}: cannot tell what this is. Pass it with --parts, --board, or --stock`);

  const { doc, stripped } = stripResponseFields(raw);
  const need = (field: string) => {
    if (!Array.isArray(doc[field])) throw new Error(`${file}: missing the "${field}" list`);
  };
  if (kind === "parts") {
    need("parts");
    if (doc.inventory !== undefined) need("inventory");
    if (doc.revision !== undefined && !(Number.isSafeInteger(doc.revision) && (doc.revision as number) >= 0)) {
      throw new Error(`${file}: "revision" must be a whole number`);
    }
  } else if (kind === "board") {
    need("jobs");
    if (doc.dismissedJobNumbers !== undefined) need("dismissedJobNumbers");
    if (doc.prefs !== undefined && !isDoc(doc.prefs)) throw new Error(`${file}: "prefs" must be an object`);
  } else {
    need("items");
    need("movements");
    const migrated = migrateStockDocument(doc);
    if (!migrated.ok) throw new Error(`${file}: ${migrated.error}`);
  }

  const counts = countDoc(kind, doc);
  const warnings: string[] = [];
  if (typeof doc.updatedAt !== "number") warnings.push('no numeric "updatedAt"');
  if (kind === "parts" && doc.revision === undefined) warnings.push('no "revision", so the next write will be revision 1');

  const checksum = docChecksum(doc);
  if (docChecksum(jsonbSafe(doc)) !== checksum) throw new Error(`${file}: contains characters Postgres cannot store (NUL or broken Unicode)`);

  const dropped = droppedRows(kind, doc, counts);
  if (dropped.length) {
    const message = `the app would ignore some rows (${dropped.join("; ")})`;
    if (!options.allowDropped) throw new Error(`${file}: ${message}. Fix the file or pass --allow-dropped`);
    warnings.push(message);
  }

  const approved = options.expectApproved ? APPROVED_COUNTS[kind] : undefined;
  if (approved) {
    const actual = { ...counts };
    // The approved parts total may or may not include soft-deleted lines.
    if (kind === "parts" && actual.parts !== approved.parts) {
      const active = list(doc.parts).filter((row) => !isDeleted(row)).length;
      if (active === approved.parts) {
        warnings.push(`${active} active parts plus ${actual.parts - active} soft-deleted`);
        actual.parts = active;
      }
    }
    const wrong = differences(approved, actual);
    if (wrong.length) {
      throw new Error(`${file}: does not match the approved snapshot (${wrong.join("; ")}). Pass --skip-approved-counts to import it anyway`);
    }
  }
  return { kind, file, doc, stripped, counts, checksum, warnings };
}

export type ImportResult = { key: string; action: "created" | "replaced" | "unchanged" | "verified" | "dry-run"; counts: Counts; checksum: string };

export async function verifyStored(store: SupabaseStore, key: string, item: Pick<PreparedImport, "kind" | "counts" | "checksum">): Promise<void> {
  const stored = storedDoc(await store.read(key));
  if (!stored) throw new Error(`${key}: verification failed, nothing is stored`);
  const wrong = differences(item.counts, countDoc(item.kind, stored));
  const checksum = docChecksum(stored);
  if (checksum !== item.checksum) wrong.push(`checksum is ${checksum}, expected ${item.checksum}`);
  if (wrong.length) throw new Error(`${key}: verification failed (${wrong.join("; ")})`);
}

export async function runImport(
  store: SupabaseStore,
  items: PreparedImport[],
  options: { mode?: "import" | "verify" | "dry-run"; replace?: boolean; log?: Log } = {},
): Promise<ImportResult[]> {
  const { mode = "import", replace = false, log = () => {} } = options;
  const keys = items.map((item) => importKey(item.kind, store.environment));
  if (new Set(keys).size !== keys.length) throw new Error("Two files are for the same document");

  // Look at every target before writing any of them.
  const plan = [];
  for (const [index, item] of items.entries()) {
    const key = keys[index];
    const current = await store.read(key);
    const stored = storedDoc(current);
    const same = stored !== null && docChecksum(stored) === item.checksum;
    if (mode !== "verify" && stored && !same && !replace) {
      throw new Error(`${key} already holds different data (${formatCounts(countDoc(item.kind, stored))}). Nothing was written. Pass --replace to overwrite it`);
    }
    plan.push({ key, item, current, stored, same });
  }

  const results: ImportResult[] = [];
  for (const { key, item, current, stored, same } of plan) {
    log(`${key} <- ${item.file}`);
    if (item.stripped.length) log(`  stripped: ${item.stripped.join(", ")}`);
    for (const warning of item.warnings) log(`  warning: ${warning}`);
    log(`  counts: ${formatCounts(item.counts)}`);
    log(`  sha256: ${item.checksum}`);

    let action: ImportResult["action"];
    if (mode === "dry-run") {
      action = "dry-run";
      log(`  dry run: would ${same ? "leave it unchanged" : stored ? "replace" : "create"}`);
    } else {
      if (mode === "verify") action = "verified";
      else if (same) action = "unchanged";
      else {
        await writeOrFail(store, key, item.doc, current.revision, "import");
        action = stored ? "replaced" : "created";
      }
      await verifyStored(store, key, item);
      log(`  ${action}: stored counts and checksum match`);
    }
    results.push({ key, action, counts: item.counts, checksum: item.checksum });
  }
  return results;
}
