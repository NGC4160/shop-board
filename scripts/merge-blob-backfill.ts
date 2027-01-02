import { stat } from "node:fs/promises";
import path from "node:path";
import { readLegacyBlob } from "@/lib/blob-store";
import { runBackfill, type BackfillSource } from "@/lib/supabase/backfill";
import { DOC_KEYS, openTarget, parseCli, readJsonFile, readOptionalFile, runCli } from "@/lib/supabase/cli";

const USAGE = `Merge old Blob chat, technician jobs, photos, training, and invites into Supabase.
Records already in Supabase are kept. Safe to run more than once.

  npx tsx --env-file=.env.supabase-live scripts/merge-blob-backfill.ts --target live --from <folder> [--dry-run]

  --target live|test        Project to use. Must match SUPABASE_URL.
  --from <folder>           Copy of the Blob store with the same names:
                            ngc-manager-threads.json, ngc-tech-jobs.json,
                            ngc-tech-training.json, ngc-tech-invites.json,
                            ngc-manager-photos/<id>, ngc-tech-photos/<id>
  --from-blob               Read straight from Blob with BLOB_READ_WRITE_TOKEN. Never writes there.
  --threads, --jobs, --training, --invites <file>   Individual files.
  --dry-run                 Show what would change.
  --allow-missing-photos    Merge even when some photo files are absent.`;

runCli(async () => {
  const { values } = parseCli({
    target: { type: "string" },
    from: { type: "string" },
    "from-blob": { type: "boolean" },
    threads: { type: "string" },
    jobs: { type: "string" },
    training: { type: "string" },
    invites: { type: "string" },
    "dry-run": { type: "boolean" },
    "allow-missing-photos": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  });
  const kinds = ["threads", "jobs", "training", "invites"] as const;
  if (values.help || (!values.from && !values["from-blob"] && !kinds.some((kind) => values[kind]))) {
    console.log(USAGE);
    if (!values.help) process.exitCode = 1;
    return;
  }
  if (values.from && values["from-blob"]) throw new Error("Pass --from or --from-blob, not both");

  let read: ((key: string) => Promise<Buffer | null>) | undefined;
  if (values.from) {
    const root = path.resolve(values.from);
    if (!(await stat(root)).isDirectory()) throw new Error(`${values.from} is not a folder`);
    read = (key) => readOptionalFile(path.join(root, key));
  } else if (values["from-blob"]) {
    const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!token) throw new Error("--from-blob needs BLOB_READ_WRITE_TOKEN");
    read = (key) => readLegacyBlob(key, token);
  }

  const store = await openTarget(values.target);
  console.log(`Target: ${store.environment} project ${store.ref}`);

  const source: BackfillSource = { photo: read };
  for (const kind of kinds) {
    const file = values[kind];
    if (file) {
      source[kind] = await readJsonFile(file);
      continue;
    }
    if (!read) continue;
    const bytes = await read(DOC_KEYS[kind]);
    if (!bytes) {
      console.log(`${DOC_KEYS[kind]}: not in the old data`);
      continue;
    }
    try {
      source[kind] = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error(`${DOC_KEYS[kind]} is not valid JSON`);
    }
  }
  await runBackfill(store, source, { dryRun: values["dry-run"], allowMissingPhotos: values["allow-missing-photos"], log: console.log });
});
