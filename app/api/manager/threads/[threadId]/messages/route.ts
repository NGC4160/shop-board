import { requireThreadPerson, areaFromRequest } from "@/lib/manager/request-auth";
import { readOnlyGuard } from "@/lib/storage-mode";
import { saveManagerPhoto, threadRevision, updateThreadDocument } from "@/lib/manager/thread-store";
import {
  appendMessage,
  authorKindForArea,
  findThread,
  newId,
  publicThread,
  replaceThread,
  type ThreadPhotoMeta,
} from "@/lib/manager/threads";
import { buildFrontDeskWebhookPayload, scheduleFrontDeskThreadMessage } from "@/lib/manager/webhook";
import { scrubGateCodes } from "@/lib/tech/scrub";

export const dynamic = "force-dynamic";

const MAX_BYTES = 3_500_000;

async function readMessageInput(request: Request): Promise<
  | { ok: true; body: string; photo: { bytes: Buffer; contentType: string } | null }
  | { ok: false; error: string }
> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) return { ok: false, error: "That request could not be read. Reload the page and try again." };
    const body = scrubGateCodes(String(form.get("body") ?? ""));
    const file = form.get("file");
    if (file instanceof File && file.size > 0) {
      if (!file.type.startsWith("image/")) return { ok: false, error: "Photo must be an image" };
      if (file.size > MAX_BYTES) return { ok: false, error: "Photo is too large" };
      return {
        ok: true,
        body,
        photo: { bytes: Buffer.from(await file.arrayBuffer()), contentType: file.type || "image/jpeg" },
      };
    }
    return { ok: true, body, photo: null };
  }
  const json = (await request.json().catch(() => null)) as { body?: unknown } | null;
  if (!json) return { ok: false, error: "That request could not be read. Reload the page and try again." };
  return { ok: true, body: scrubGateCodes(typeof json.body === "string" ? json.body : ""), photo: null };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { threadId } = await context.params;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const input = await readMessageInput(request);
  if (!input.ok) return Response.json({ ok: false, error: input.error }, { status: 400 });

  const photos: ThreadPhotoMeta[] = [];
  if (input.photo) {
    const meta = { id: newId(), contentType: input.photo.contentType, createdAt: Date.now() };
    await saveManagerPhoto(meta, input.photo.bytes);
    photos.push(meta);
  }

  const area = areaFromRequest(request);
  const authorKind = authorKindForArea(person, area);
  let messageId = "";
  const updated = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    const next = appendMessage(thread, {
      body: input.body,
      authorKind,
      authorName: person.name,
      authorPersonId: person.id,
      photos,
    });
    if (typeof next === "string") return next;
    messageId = next.messages.at(-1)?.id ?? "";
    return replaceThread(doc, next);
  });
  if (!updated.ok) {
    return Response.json(
      { ok: false, error: updated.error },
      { status: updated.error === "Thread not found" ? 404 : 400 },
    );
  }
  const thread = findThread(updated.doc, threadId);
  const posted = thread?.messages.find((message) => message.id === messageId);
  if (thread && posted) {
    scheduleFrontDeskThreadMessage(
      buildFrontDeskWebhookPayload({
        threadId: thread.id,
        messageId: posted.id,
        authorKind: posted.authorKind,
        authorName: posted.authorName,
        body: posted.body,
        kind: thread.kind,
        hcpNumber: thread.hcpNumber,
        title: thread.title,
        status: thread.status,
        createdAt: posted.createdAt,
        messages: thread.messages,
      }),
    );
  }
  return Response.json({ ok: true, revision: threadRevision(updated.doc), thread: thread ? publicThread(thread, person.id) : null });
}
