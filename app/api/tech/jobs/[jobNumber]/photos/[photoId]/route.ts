import { requireAssignedJob } from "@/lib/tech/job-access";
import { readTechJobRecord, readTechPhoto } from "@/lib/tech/job-store";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ jobNumber: string; photoId: string }> },
) {
  const { jobNumber, photoId } = await context.params;
  const access = await requireAssignedJob(request, jobNumber);
  if (access instanceof Response) return access;
  const record = await readTechJobRecord(jobNumber);
  const meta = record.photos.find((photo) => photo.id === photoId);
  if (!meta) return Response.json({ ok: false, error: "Photo not found" }, { status: 404 });
  const bytes = await readTechPhoto(photoId);
  if (!bytes) return Response.json({ ok: false, error: "Photo not found" }, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": meta.contentType, "Cache-Control": "private, no-store" },
  });
}
