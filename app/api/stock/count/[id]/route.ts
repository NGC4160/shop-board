import {
  claimLocation,
  countLineKey,
  locationsForSession,
  markCountRecount,
  presentSession,
  recordMonthlyCount,
  reviewCount,
  setSessionStatus,
  skipSupplySection,
} from "@/lib/stock/monthly";
import {
  actorFrom,
  readJson,
  stockRead,
  requireStockPerson,
  stockJson,
  storeUnavailable,
  withStockMutation,
} from "@/lib/stock/http";
import { normalizeStockId } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const { id } = await ctx.params;
  try {
    const reveal = new URL(request.url).searchParams.get("reveal") === "1" && person.role === "admin";
    // The review before Finish always reads the latest stock.
    return await stockRead(request, (doc) => {
      const session = doc.countSessions.find((row) => row.id === normalizeStockId(id));
      if (!session) return stockJson({ ok: false, error: "Count not found" }, 404);
      const snapshot = doc.snapshots.find((row) => row.sessionId === session.id) ?? null;
      return stockJson({
        ok: true,
        revision: doc.revision,
        session: presentSession(session, person.role, reveal || session.status === "finished"),
        locations: locationsForSession(session),
        settings: doc.settings,
        snapshotId: snapshot?.id ?? null,
        review: reveal ? reviewCount(doc, session) : undefined,
      });
    }, { fresh: reveal });
  } catch (error) {
    console.error("Monthly count session read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load the monthly count" }, 502);
  }
}

export async function POST(request: Request, ctx: Ctx) {
  const person = requireStockPerson(request);
  if (person instanceof Response) return person;
  const { id } = await ctx.params;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const action = parsed.body.action;
  return withStockMutation(
    request,
    person,
    (doc) => {
      const sessionId = normalizeStockId(id);
      const lineId = typeof parsed.body.lineId === "string" ? parsed.body.lineId : null;
      if (action === "pause" || action === "resume") {
        const result = setSessionStatus(doc, sessionId, action === "pause" ? "paused" : "open");
        if (!result.ok) return result;
        return { ok: true, doc: result.doc, body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person.role, false) } };
      }
      if (action === "claim") {
        const result = claimLocation(doc, sessionId, String(parsed.body.location ?? ""), actorFrom(person));
        if (!result.ok) return result;
        return {
          ok: true,
          doc: result.doc,
          body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person.role, false), locations: locationsForSession(result.value) },
        };
      }
      if (action === "count") {
        const result = recordMonthlyCount(
          doc,
          sessionId,
          String(parsed.body.itemId ?? ""),
          parsed.body.counted,
          actorFrom(person),
          Date.now(),
          parsed.body.replace === true,
        lineId,
        );
        if (!result.ok) return result;
        return {
          ok: true,
          doc: result.doc,
          body: {
            ok: true,
            revision: result.doc.revision,
            line: presentSession(result.value.session, person.role, false).lines.find((row) => countLineKey(row) === countLineKey(result.value.line)),
            session: presentSession(result.value.session, person.role, false),
          },
        };
      }
      if (action === "recount") {
        const result = markCountRecount(doc, sessionId, String(parsed.body.itemId ?? ""), Date.now(), lineId);
        if (!result.ok) return result;
        return {
          ok: true,
          doc: result.doc,
          body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person.role, false) },
        };
      }
      if (action === "skip-supplies") {
        if (person.role !== "admin") return { ok: false, error: "Admin only", status: 403 };
        const result = skipSupplySection(doc, sessionId);
        if (!result.ok) return result;
        return { ok: true, doc: result.doc, body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person.role, false) } };
      }
      return { ok: false, error: "That did not work. Reload the page and try again.", status: 400 };
    },
    parsed.body,
  );
}
