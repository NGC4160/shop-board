import { canSeeJob, requirePerson } from "@/lib/tech/request-auth";
import { getTechJob } from "@/lib/tech/hcp-adapter";
import { partsWriteToken } from "@/lib/parts-auth";
import { upsertPartLine } from "@/lib/parts";
import { emptySharedPartsDocument, replacePartsLines } from "@/lib/parts-board";
import { enqueuePartsMutation, readSharedParts, writeSharedParts } from "@/lib/parts-board-backend";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const person = requirePerson(request);
  if (person instanceof Response) return person;
  const body = (await request.json().catch(() => null)) as
    | { jobNumber?: string; partDescription?: string; quantity?: number; note?: string }
    | null;
  const jobNumber = body?.jobNumber?.trim() ?? "";
  const partDescription = body?.partDescription?.trim() ?? "";
  if (!jobNumber || !partDescription) {
    return Response.json({ ok: false, error: "Job number and part are required" }, { status: 400 });
  }
  const job = await getTechJob(jobNumber);
  if (!job.ok || !job.data) return Response.json({ ok: false, error: "Job not found" }, { status: 404 });
  if (!canSeeJob(person, job.data.assignedTo) && job.data.assignedTo.length > 0) {
    return Response.json({ ok: false, error: "Not assigned to you" }, { status: 403 });
  }

  const token = partsWriteToken();
  if (!token && process.env.VERCEL === "1") {
    return Response.json({ ok: false, error: "PARTS_WRITE_TOKEN is not configured" }, { status: 503 });
  }

  const qty = typeof body?.quantity === "number" && body.quantity > 0 ? body.quantity : 1;
  const line = {
    id: `tech-${jobNumber}-${Date.now()}`,
    destinationType: "Customer",
    destinationName: job.data.customerName,
    customerName: job.data.customerName,
    jobNumber,
    partDescription: `${partDescription} x${qty}`,
    status: "Requested",
    note: `${person.name} requested from tech app. ${body?.note?.trim() ?? ""}`.trim(),
  };

  if (!token) {
    const wrote = await enqueuePartsMutation(async () => {
      const current = (await readSharedParts()) ?? emptySharedPartsDocument();
      const result = upsertPartLine(current.parts, line);
      if (!result.ok) return { ok: false as const, error: result.error };
      await writeSharedParts(replacePartsLines(current, result.parts, Date.now()));
      return { ok: true as const, upserted: result.line };
    });
    if (!wrote.ok) return Response.json({ ok: false, error: wrote.error }, { status: 400 });
    return Response.json({ ok: true, upserted: wrote.upserted });
  }

  const origin = new URL(request.url).origin;
  const response = await fetch(`${origin}/api/parts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(line),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    return Response.json(
      { ok: false, error: result?.error || `Parts board ${response.status}` },
      { status: response.status },
    );
  }
  return Response.json({ ok: true, upserted: result?.upserted ?? null });
}
