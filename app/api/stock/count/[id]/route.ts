import { can } from "@/lib/people/permissions";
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
  NOT_ALLOWED,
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
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const { id } = await ctx.params;
  try {
    const reveal = new URL(request.url).searchParams.get("reveal") === "1" && can(person, "seeExpected");
    // The review before Finish always reads the latest stock.
    return await stockRead(request, (doc) => {
      const session = doc.countSessions.find((row) => row.id === normalizeStockId(id));
      if (!session) return stockJson({ ok: false, error: "Count not found" }, 404);
      const snapshot = doc.snapshots.find((row) => row.sessionId === session.id) ?? null;
      return stockJson({
        ok: true,
        revision: doc.revision,
        session: presentSession(session, person, reveal || session.status === "finished"),
        locations: locationsForSession(session),
        settings: doc.settings,
        snapshotId: snapshot?.id ?? null,
        review: reveal && can(person, "runCounts") ? reviewCount(doc, session) : undefined,
        canFinish: can(person, "runCounts"),
        canSeeExpected: can(person, "seeExpected"),
      });
    }, { fresh: reveal });
  } catch (error) {
    console.error("Monthly count session read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load the monthly count" }, 502);
  }
}

export async function POST(request: Request, ctx: Ctx) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const { id } = await ctx.params;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const action = parsed.body.action;
  if (action === "skip-supplies" && !can(person, "runCounts")) return stockJson({ ok: false, error: NOT_ALLOWED }, 403);
  const peek = parsed.body.reveal === true && can(person, "seeExpected");
  return withStockMutation(
    request,
    person,
    (doc) => {
      const sessionId = normalizeStockId(id);
      const lineId = typeof parsed.body.lineId === "string" ? parsed.body.lineId : null;
      if (action === "pause" || action === "resume") {
        const result = setSessionStatus(doc, sessionId, action === "pause" ? "paused" : "open");
        if (!result.ok) return result;
        return { ok: true, doc: result.doc, body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person, peek) } };
      }
      if (action === "claim") {
        const result = claimLocation(doc, sessionId, String(parsed.body.location ?? ""), actorFrom(person));
        if (!result.ok) return result;
        return {
          ok: true,
          doc: result.doc,
          body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person, peek), locations: locationsForSession(result.value) },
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
            line: presentSession(result.value.session, person, peek).lines.find((row) => countLineKey(row) === countLineKey(result.value.line)),
            session: presentSession(result.value.session, person, peek),
          },
        };
      }
      if (action === "recount") {
        const result = markCountRecount(doc, sessionId, String(parsed.body.itemId ?? ""), Date.now(), lineId);
        if (!result.ok) return result;
        return {
          ok: true,
          doc: result.doc,
          body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person, peek) },
        };
      }
      if (action === "skip-supplies") {
        const result = skipSupplySection(doc, sessionId);
        if (!result.ok) return result;
        return { ok: true, doc: result.doc, body: { ok: true, revision: result.doc.revision, session: presentSession(result.value, person, peek) } };
      }
      return { ok: false, error: "That did not work. Reload the page and try again.", status: 400 };
    },
    parsed.body,
  );
}
