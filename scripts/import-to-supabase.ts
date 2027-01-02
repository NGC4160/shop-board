import { openTarget, parseCli, readJsonFile, runCli } from "@/lib/supabase/cli";
import { prepareImport, runImport, type ImportKind } from "@/lib/supabase/import";

const USAGE = `Import board snapshots into Supabase and verify them.

  npx tsx --env-file=.env.supabase-live scripts/import-to-supabase.ts --target live \\
    --parts <ngc-parts-board.json> --board <ngc-shop-board.json> [--dry-run | --verify]

  --target live|test       Project to use. Must match SUPABASE_URL.
  --parts <file>           Parts board and inventory snapshot.
  --board <file>           Job board snapshot.
  --stock <file>           Stock catalog document.
  <file> ...               Files without a flag are recognized by their contents.
  --dry-run                Check the files and show what would happen.
  --verify                 Only compare stored counts and checksums with the files.
  --replace                Overwrite a stored document that differs.
  --skip-approved-counts   On live, accept counts other than the approved snapshots.
  --allow-dropped          Accept rows the app would ignore.`;

runCli(async () => {
  const { values, positionals } = parseCli({
    target: { type: "string" },
    parts: { type: "string" },
    board: { type: "string" },
    stock: { type: "string" },
    "dry-run": { type: "boolean" },
    verify: { type: "boolean" },
    replace: { type: "boolean" },
    "skip-approved-counts": { type: "boolean" },
    "allow-dropped": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  });
  const files: { file: string; kind?: ImportKind }[] = positionals.map((file) => ({ file }));
  for (const kind of ["parts", "board", "stock"] as const) {
    const file = values[kind];
    if (file) files.push({ file, kind });
  }
  if (values.help || !files.length) {
    console.log(USAGE);
    if (!values.help) process.exitCode = 1;
    return;
  }
  if (values["dry-run"] && values.verify) throw new Error("Pass --dry-run or --verify, not both");
  if (values.target !== "live" && values.target !== "test") throw new Error("Pass --target live or --target test");

  const items = [];
  for (const { file, kind } of files) {
    items.push(
      prepareImport(file, await readJsonFile(file), {
        kind,
        expectApproved: values.target === "live" && !values["skip-approved-counts"],
        allowDropped: values["allow-dropped"],
      }),
    );
  }
  const store = await openTarget(values.target);
  console.log(`Target: ${store.environment} project ${store.ref}`);
  await runImport(store, items, {
    mode: values["dry-run"] ? "dry-run" : values.verify ? "verify" : "import",
    replace: values.replace,
    log: console.log,
  });
});
