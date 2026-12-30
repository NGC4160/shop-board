import { frontDeskUnauthorized, listFrontDeskThreads } from "@/lib/manager/front-desk-api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = frontDeskUnauthorized(request);
  if (denied) return denied;
  const needsReply = new URL(request.url).searchParams.get("needsReply") !== "0";
  return listFrontDeskThreads(needsReply);
}
