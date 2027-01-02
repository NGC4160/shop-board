import { parseCli, runCli } from "@/lib/supabase/cli";
import { seedTestStock } from "@/lib/supabase/seed";

const USAGE = `Seed 15 TEST stock items into the test Supabase project. Refuses the live project.

  npx tsx --env-file=.env.supabase-test scripts/seed-test-stock.ts [--dry-run] [--reset]

  --dry-run   Check the target without writing.
  --reset     Replace the test catalog even when it holds other items.`;

runCli(async () => {
  const { values } = parseCli({
    target: { type: "string" },
    "dry-run": { type: "boolean" },
    reset: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  });
  if (values.help) return console.log(USAGE);
  await seedTestStock(process.env, { target: values.target, reset: values.reset, dryRun: values["dry-run"], log: console.log });
});
