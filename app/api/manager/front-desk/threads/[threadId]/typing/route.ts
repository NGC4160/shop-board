import { frontDeskUnauthorized, setFrontDeskTypingState } from "@/lib/manager/front-desk-api";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const denied = frontDeskUnauthorized(request);
  if (denied) return denied;
  const { threadId } = await context.params;
  const raw = await request.text();
  let body: unknown = {};
  if (raw.trim()) {
    try {
      body = JSON.parse(raw);
    } catch {
      return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }
  }
  return setFrontDeskTypingState(threadId, body);
}
