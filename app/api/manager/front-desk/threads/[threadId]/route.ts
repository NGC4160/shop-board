import {
  frontDeskUnauthorized,
  getFrontDeskThread,
  patchFrontDeskStatus,
} from "@/lib/manager/front-desk-api";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const denied = frontDeskUnauthorized(request);
  if (denied) return denied;
  const { threadId } = await context.params;
  return getFrontDeskThread(threadId);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ threadId: string }> },
) {
  const denied = frontDeskUnauthorized(request);
  if (denied) return denied;
  const { threadId } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  return patchFrontDeskStatus(threadId, body);
}
