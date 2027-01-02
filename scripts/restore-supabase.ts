import path from "node:path";
import { parseExport, runRestore } from "@/lib/supabase/backup";
import { openTarget, parseCli, readJsonFile, readOptionalFile, runCli } from "@/lib/supabase/cli";

const USAGE = `Restore documents from an export made by scripts/export-supabase.ts.

  npx tsx --env-file=.env.supabase-live scripts/restore-supabase.ts --target live --file <export.json> [--dry-run]

  --target live|test   Project to use. Must match the export.
  --file <file>        The export file.
  --key <name>         Restore one document, such as ngc-parts-board.json.
  --revision <n>       With --key, restore an earlier revision from history.
  --photos <folder>    Also restore photos downloaded with --photos.
  --overwrite          Replace stored documents that differ.
  --dry-run            Show what would change.`;

runCli(async () => {
  const { values } = parseCli({
    target: { type: "string" },
    file: { type: "string" },
    key: { type: "string" },
    revision: { type: "string" },
    photos: { type: "string" },
    overwrite: { type: "boolean" },
    "dry-run": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  });
  if (values.help || !values.file) {
    console.log(USAGE);
    if (!values.help) process.exitCode = 1;
    return;
  }
  const revision = values.revision === undefined ? undefined : Number(values.revision);
  if (revision !== undefined && !Number.isSafeInteger(revision)) throw new Error("--revision must be a number");
  const backup = parseExport(await readJsonFile(values.file));
  const store = await openTarget(values.target);
  console.log(`Target: ${store.environment} project ${store.ref}, export from ${backup.takenAt}`);
  const root = values.photos;
  await runRestore(store, backup, {
    key: values.key,
    revision,
    overwrite: values.overwrite,
    dryRun: values["dry-run"],
    photos: root ? (key) => readOptionalFile(path.join(root, key)) : undefined,
    log: console.log,
  });
});
