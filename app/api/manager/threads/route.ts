import { requireThreadPerson, areaFromRequest } from "@/lib/manager/request-auth";
import { readThreadDocument, updateThreadDocument } from "@/lib/manager/thread-store";
import {
  authorKindForArea,
  createThreadRecord,
  parseCreateThread,
  publicThread,
  sortThreads,
} from "@/lib/manager/threads";
import { buildFrontDeskWebhookPayload, scheduleFrontDeskThreadMessage } from "@/lib/manager/webhook";
import { scrubGateCodes } from "@/lib/tech/scrub";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const doc = await readThreadDocument();
  return Response.json({
    ok: true,
    threads: sortThreads(doc.threads).map((thread) => publicThread(thread, person.id)),
  });
}

export async function POST(request: Request) {
  const person = await requireThreadPerson(request);
  if (person instanceof Response) return person;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ ok: false, error: "That request could not be read. Reload the page and try again." }, { status: 400 });
  const parsed = parseCreateThread({
    kind: body.kind,
    hcpNumber: body.hcpNumber,
    title: body.title,
    body: typeof body.body === "string" ? scrubGateCodes(body.body) : body.body,
  });
  if (!parsed.ok) return Response.json({ ok: false, error: parsed.error }, { status: 400 });

  const area = areaFromRequest(request);
  const authorKind = authorKindForArea(person, area);
  let createdId = "";
  const updated = await updateThreadDocument((doc) => {
    const thread = createThreadRecord(parsed, {
      kind: authorKind,
      name: person.name,
      personId: person.id,
    });
    createdId = thread.id;
    return { ...doc, threads: [thread, ...doc.threads] };
  });
  if (!updated.ok) return Response.json({ ok: false, error: updated.error }, { status: 400 });
  const thread = updated.doc.threads.find((row) => row.id === createdId);
  const first = thread?.messages[0];
  if (thread && first) {
    scheduleFrontDeskThreadMessage(
      buildFrontDeskWebhookPayload({
        threadId: thread.id,
        messageId: first.id,
        authorKind: first.authorKind,
        authorName: first.authorName,
        body: first.body,
        kind: thread.kind,
        hcpNumber: thread.hcpNumber,
        title: thread.title,
        status: thread.status,
        createdAt: first.createdAt,
        messages: thread.messages,
      }),
    );
  }
  return Response.json({ ok: true, thread: thread ? publicThread(thread, person.id) : null });
}
