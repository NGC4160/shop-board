import { requireThreadPerson } from "@/lib/manager/request-auth";
import { updateThreadDocument } from "@/lib/manager/thread-store";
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
  const person = requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { threadId } = await context.params;
  const marked = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    return replaceThread(doc, markThreadRead(thread, person.id));
  });
  if (!marked.ok) return Response.json({ ok: false, error: marked.error }, { status: 404 });
  const thread = findThread(marked.doc, threadId);
  return Response.json({ ok: true, thread: thread ? publicThread(thread, person.id) : null });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const person = requireThreadPerson(request);
  if (person instanceof Response) return person;
  const { threadId } = await context.params;
  const body = (await request.json().catch(() => null)) as { status?: unknown } | null;
  if (!body) return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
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
  return Response.json({ ok: true, thread: thread ? publicThread(thread, person.id) : null });
}
