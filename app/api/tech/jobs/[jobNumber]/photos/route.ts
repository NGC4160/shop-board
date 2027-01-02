import { randomBytes } from "node:crypto";
import { readOnlyGuard } from "@/lib/storage-mode";
import { requireAssignedJob } from "@/lib/tech/job-access";
import { readTechJobRecord, saveTechPhoto, updateTechJobRecord } from "@/lib/tech/job-store";
import { postTechJobAttachment, postTechJobNote } from "@/lib/tech/hcp-adapter";
import { isPhotoKind } from "@/lib/tech/phase2";

export const dynamic = "force-dynamic";

const MAX_BYTES = 3_500_000;

export async function GET(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const { jobNumber } = await context.params;
  const access = await requireAssignedJob(request, jobNumber);
  if (access instanceof Response) return access;
  const record = await readTechJobRecord(jobNumber);
  return Response.json({ ok: true, photos: record.photos });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const { jobNumber } = await context.params;
  const access = await requireAssignedJob(request, jobNumber);
  if (access instanceof Response) return access;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const kind = String(form?.get("kind") ?? "");
  const itemId = String(form?.get("itemId") ?? "");
  if (!(file instanceof File)) return Response.json({ ok: false, error: "Photo is required" }, { status: 400 });
  if (!isPhotoKind(kind)) return Response.json({ ok: false, error: "That did not work. Reload the page and try again." }, { status: 400 });
  if (!file.type.startsWith("image/")) return Response.json({ ok: false, error: "Photo must be an image" }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ ok: false, error: "Photo is too large" }, { status: 400 });

  const record = await readTechJobRecord(jobNumber);
  if ((kind === "curtis-before" || kind === "curtis-after") && record.curtisEquipped !== true) {
    return Response.json({ ok: false, error: "Curtis scans are only for Curtis-controller carts" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const meta = {
    id: randomBytes(12).toString("hex"),
    kind,
    itemId,
    contentType: file.type || "image/jpeg",
    createdAt: Date.now(),
    personName: access.person.name,
  };
  await saveTechPhoto(meta, bytes);
  const updated = await updateTechJobRecord(jobNumber, (current) => {
    current.photos.push(meta);
    if (itemId) {
      const list = kind === "qc" ? current.qc : kind === "inspection" ? current.inspection : null;
      const answer = list?.find((row) => row.id === itemId);
      if (answer && !answer.photoIds.includes(meta.id)) answer.photoIds.push(meta.id);
    }
    return current;
  });
  if (!updated.ok) return Response.json(updated, { status: 400 });

  const attached = await postTechJobAttachment(jobNumber, {
    bytes,
    filename: `${kind}-${meta.id}.jpg`,
    contentType: meta.contentType,
  });
  if (!attached.ok) {
    await postTechJobNote(jobNumber, `${access.person.name} saved a ${kind} photo in the tech app. HCP attachment failed.`);
  }
  return Response.json({ ok: true, photo: meta, attached: attached.ok, mock: attached.mock });
}
