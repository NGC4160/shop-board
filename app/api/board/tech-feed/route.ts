import { listTechJobRecords } from "@/lib/tech/job-store";
import { boardFeedFromRecords } from "@/lib/tech/phase2";

export const dynamic = "force-dynamic";

/** Shop-board COGS feed. Job number, tech status, and labor minutes only. */
export async function GET() {
  const records = await listTechJobRecords().catch(() => []);
  return Response.json(
    { ok: true, jobs: boardFeedFromRecords(records) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
