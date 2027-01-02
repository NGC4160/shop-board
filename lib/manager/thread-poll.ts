import { etagMatches } from "@/lib/doc-cache";
import { readCachedThreadDocument, threadRetryAfterSeconds, threadRevision } from "@/lib/manager/thread-store";
import { findThread, publicThread } from "@/lib/manager/threads";

const noStore = { "Cache-Control": "no-store" };

function threadEtag(revision: number, typing: boolean): string {
  return `"thread-${revision}${typing ? "-typing" : ""}"`;
}

/** Serves `?poll=1` from the cache. 304 when nothing this browser shows has changed. */
export async function threadPollResponse(request: Request, threadId: string, personId: string): Promise<Response> {
  const header = request.headers.get("if-none-match");
  const since = Number(new URL(request.url).searchParams.get("since") ?? 0);
  const known = Number(/"thread-(\d+)/.exec(header ?? "")?.[1] ?? 0);
  const minRevision = Math.max(...[since, known].map((value) => (Number.isSafeInteger(value) && value > 0 ? value : 0)));
  try {
    const doc = await readCachedThreadDocument(minRevision);
    const thread = findThread(doc, threadId);
    if (!thread) return Response.json({ ok: false, error: "Thread not found" }, { status: 404, headers: noStore });
    const revision = threadRevision(doc);
    const shown = publicThread(thread, personId);
    // Revision 0 means no write counter yet (local files), so always send the body.
    if (revision === 0) return Response.json({ ok: true, revision, thread: shown }, { headers: noStore });
    const etag = threadEtag(revision, shown.typing);
    const headers = { ...noStore, ETag: etag };
    if (etagMatches(header, etag)) return new Response(null, { status: 304, headers });
    return Response.json({ ok: true, revision, thread: shown }, { headers });
  } catch (error) {
    console.error("Thread poll failed", error instanceof Error ? error.message : "unknown");
    return Response.json(
      { ok: false, error: "Could not load thread" },
      { status: 502, headers: { ...noStore, "Retry-After": String(threadRetryAfterSeconds()) } },
    );
  }
}
