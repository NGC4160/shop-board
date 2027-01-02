import {
  locationsForSession,
  openSession,
  presentSession,
  startMonthlyCount,
} from "@/lib/stock/monthly";
import {
  actorFrom,
  readJson,
  stockRead,
  requireStockPermission,
  requireStockPerson,
  stockJson,
  storeUnavailable,
  withStockMutation,
} from "@/lib/stock/http";

import { can } from "@/lib/people/permissions";
import { canSeeCosts } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  try {
    return await stockRead(request, (doc) => {
      const session = openSession(doc);
      const reveal = new URL(request.url).searchParams.get("reveal") === "1" && can(person, "seeExpected");
      return stockJson({
        ok: true,
        revision: doc.revision,
        settings: doc.settings,
        session: session ? presentSession(session, person, reveal) : null,
        locations: session ? locationsForSession(session) : [],
        snapshots: doc.snapshots.map((snap) => ({
          id: snap.id,
          title: snap.title,
          monthKey: snap.monthKey,
          takenAt: snap.takenAt,
          inventoryAssetCompareCents: canSeeCosts(person) ? snap.inventoryAssetCompareCents : 0,
          totalValueCents: canSeeCosts(person) ? snap.totalValueCents : 0,
        })),
        canStart: can(person, "runCounts"),
        canChangeSettings: can(person, "changeSettings"),
      });
    });
  } catch (error) {
    console.error("Monthly count read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load the monthly count" }, 502);
  }
}

export async function POST(request: Request) {
  const person = await requireStockPermission(request, "runCounts");
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc) => {
      const started = startMonthlyCount(doc, actorFrom(person), parsed.body);
      if (!started.ok) return started;
      return {
        ok: true,
        doc: started.doc,
        body: { ok: true, session: presentSession(started.value, person, false), revision: started.doc.revision },
      };
    },
    parsed.body,
  );
}
