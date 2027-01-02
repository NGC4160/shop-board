import { requireThreadPerson } from "@/lib/manager/request-auth";
import { readOnlyGuard, isReadOnlyStorage } from "@/lib/storage-mode";
import { threadPollResponse } from "@/lib/manager/thread-poll";
import { threadRevision, updateThreadDocument } from "@/lib/manager/thread-store";
import {
  findThread,
  markThreadRead,
  publicThread,
  replaceThread,
  setThreadStatus,
} from "@/lib/manager/threads";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { threadId } = await context.params;
  const poll = new URL(request.url).searchParams.get("poll") === "1";
  // A read-only preview cannot record that the thread was read.
  if (poll || isReadOnlyStorage()) return threadPollResponse(request, threadId, person.id);
  const marked = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    return replaceThread(doc, markThreadRead(thread, person.id));
  });
  if (!marked.ok) return Response.json({ ok: false, error: marked.error }, { status: 404 });
  const thread = findThread(marked.doc, threadId);
  return Response.json({ ok: true, revision: threadRevision(marked.doc), thread: thread ? publicThread(thread, person.id) : null });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { threadId } = await context.params;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const body = (await request.json().catch(() => null)) as { status?: unknown } | null;
  if (!body) return Response.json({ ok: false, error: "That request could not be read. Reload the page and try again." }, { status: 400 });
  const updated = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    const next = setThreadStatus(thread, body.status);
    if (typeof next === "string") return next;
    return replaceThread(doc, next);
  });
  if (!updated.ok) {
    return Response.json(
      { ok: false, error: updated.error },
      { status: updated.error === "Thread not found" ? 404 : 400 },
    );
  }
  const thread = findThread(updated.doc, threadId);
  return Response.json({ ok: true, revision: threadRevision(updated.doc), thread: thread ? publicThread(thread, person.id) : null });
}
