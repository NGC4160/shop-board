import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildExport, downloadPhotos, shareableExport } from "@/lib/supabase/backup";
import { openTarget, parseCli, runCli } from "@/lib/supabase/cli";

const USAGE = `Export everything in Supabase to one JSON file, plus a shareable copy without invite tokens.

  npx tsx --env-file=.env.supabase-live scripts/export-supabase.ts --target live [--out <file.json>] [--photos]

  --target live|test   Project to use. Must match SUPABASE_URL.
  --out <file.json>    Default: backups/ngc-<target>-<time>.json
  --shareable-only     Write only the copy without invite tokens.
  --photos             Also download photo files beside the export and check them.`;

runCli(async () => {
  const { values } = parseCli({
    target: { type: "string" },
    out: { type: "string" },
    "shareable-only": { type: "boolean" },
    photos: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  });
  if (values.help) return console.log(USAGE);
  const store = await openTarget(values.target);
  const backup = buildExport(await store.snapshot(), store.ref);
  const stamp = new Date(backup.takenAt).toISOString().replace(/[:.]/g, "-");
  const base = (values.out ?? path.join("backups", `ngc-${store.environment}-${stamp}.json`)).replace(/\.json$/, "");
  await mkdir(path.dirname(base), { recursive: true });

  // "wx" never overwrites an earlier backup.
  const save = (file: string, data: unknown) => writeFile(file, `${JSON.stringify(data)}\n`, { flag: "wx", mode: 0o600 });
  if (!values["shareable-only"]) {
    await save(`${base}.json`, backup);
    console.log(`Full backup (keep private): ${base}.json`);
  }
  await save(`${base}.shareable.json`, shareableExport(backup));
  console.log(`Shareable copy (no invite tokens): ${base}.shareable.json`);
  console.log(
    `${backup.documents.length} documents, ${backup.history.length} history rows, ` +
      `${backup.softDeleted.documents.length + backup.softDeleted.records.length} soft deletes, ${backup.photos.files.length} photos`,
  );
  console.log(`sha256: ${backup.sha256}`);

  if (values.photos) {
    const root = `${base}.photos`;
    await mkdir(root, { recursive: true });
    const problems = await downloadPhotos(store, backup.photos.files, async (key, bytes) => {
      await mkdir(path.dirname(path.join(root, key)), { recursive: true });
      await writeFile(path.join(root, key), bytes, { mode: 0o600 });
    });
    console.log(`Photos: ${root}`);
    if (problems.length) throw new Error(`Photo problems:\n${problems.join("\n")}`);
  }
});
