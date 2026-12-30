import { requireThreadPerson } from "@/lib/manager/request-auth";
import { findPhotoMeta, readManagerPhoto, readThreadDocument } from "@/lib/manager/thread-store";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ photoId: string }> },
) {
  const person = requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { photoId } = await context.params;
  const doc = await readThreadDocument();
  const meta = doc.threads.map((thread) => findPhotoMeta(thread, photoId)).find(Boolean);
  if (!meta) return Response.json({ ok: false, error: "Photo not found" }, { status: 404 });
  const bytes = await readManagerPhoto(photoId);
  if (!bytes) return Response.json({ ok: false, error: "Photo not found" }, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": meta.contentType, "Cache-Control": "private, no-store" },
  });
}
