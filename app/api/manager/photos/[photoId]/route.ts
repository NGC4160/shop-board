import { requireThreadPerson } from "@/lib/manager/request-auth";
import { findPhotoMeta, readCachedThreadDocument, readManagerPhoto, readThreadDocument } from "@/lib/manager/thread-store";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ photoId: string }> },
) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { photoId } = await context.params;
  const find = (doc: Awaited<ReturnType<typeof readThreadDocument>>) =>
    doc.threads.map((thread) => findPhotoMeta(thread, photoId)).find(Boolean);
  // A photo uploaded moments ago may not be in the cached copy yet.
  const meta = find(await readCachedThreadDocument()) ?? find(await readThreadDocument());
  if (!meta) return Response.json({ ok: false, error: "Photo not found" }, { status: 404 });
  const bytes = await readManagerPhoto(photoId);
  if (!bytes) return Response.json({ ok: false, error: "Photo not found" }, { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": meta.contentType, "Cache-Control": "private, no-store" },
  });
}
