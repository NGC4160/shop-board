import { authorizeFrontDeskApi, isFrontDeskApiConfigured } from "@/lib/manager/front-desk-auth";
import { readThreadDocument, updateThreadDocument } from "@/lib/manager/thread-store";
import {
  appendMessage,
  findThread,
  needsFrontDeskReply,
  publicThread,
  replaceThread,
  setFrontDeskTyping,
  setThreadStatus,
  sortThreads,
} from "@/lib/manager/threads";

const noStore = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

export function frontDeskUnauthorized(request: Request): Response | null {
  if (!isFrontDeskApiConfigured()) {
    return json(
      { ok: false, error: "FRONT_DESK_API_TOKEN is not configured on this deployment." },
      503,
    );
  }
  if (!authorizeFrontDeskApi(request)) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }
  return null;
}

export async function listFrontDeskThreads(needsReplyOnly: boolean) {
  const doc = await readThreadDocument();
  const threads = sortThreads(doc.threads)
    .filter((thread) => (needsReplyOnly ? needsFrontDeskReply(thread) : true))
    .map((thread) => publicThread(thread));
  return json({ ok: true, threads });
}

export async function getFrontDeskThread(threadId: string) {
  const doc = await readThreadDocument();
  const thread = findThread(doc, threadId);
  if (!thread) return json({ ok: false, error: "Thread not found" }, 404);
  return json({ ok: true, thread: publicThread(thread) });
}

export async function postFrontDeskReply(threadId: string, body: unknown) {
  const record = body && typeof body === "object" ? (body as { body?: unknown }) : {};
  const text = typeof record.body === "string" ? record.body : "";
  const updated = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    const next = appendMessage(thread, {
      body: text,
      authorKind: "front_desk_bot",
      authorName: "Front Desk bot",
      authorPersonId: null,
    });
    if (typeof next === "string") return next;
    return replaceThread(doc, next);
  });
  if (!updated.ok) {
    return json({ ok: false, error: updated.error }, updated.error === "Thread not found" ? 404 : 400);
  }
  const thread = findThread(updated.doc, threadId);
  return json({ ok: true, thread: thread ? publicThread(thread) : null });
}

export async function setFrontDeskTypingState(threadId: string, body: unknown) {
  const record = body && typeof body === "object" ? (body as { typing?: unknown }) : {};
  const typing = record.typing !== false;
  const updated = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    return replaceThread(doc, setFrontDeskTyping(thread, typing));
  });
  if (!updated.ok) {
    return json({ ok: false, error: updated.error }, updated.error === "Thread not found" ? 404 : 400);
  }
  const thread = findThread(updated.doc, threadId);
  return json({ ok: true, thread: thread ? publicThread(thread) : null });
}

export async function patchFrontDeskStatus(threadId: string, body: unknown) {
  const record = body && typeof body === "object" ? (body as { status?: unknown }) : {};
  const updated = await updateThreadDocument((doc) => {
    const thread = findThread(doc, threadId);
    if (!thread) return "Thread not found";
    const next = setThreadStatus(thread, record.status);
    if (typeof next === "string") return next;
    return replaceThread(doc, next);
  });
  if (!updated.ok) {
    return json({ ok: false, error: updated.error }, updated.error === "Thread not found" ? 404 : 400);
  }
  const thread = findThread(updated.doc, threadId);
  return json({ ok: true, thread: thread ? publicThread(thread) : null });
}
