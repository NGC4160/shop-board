import { orderPlanner } from "@/lib/stock/ordering";
import { categoryLists } from "@/lib/stock/category-list";
import { countsPerVendor } from "@/lib/stock/numbers";
import { createItemWithCount, lowStockRows } from "@/lib/stock/catalog";
import { nextNgcNumber, ngcCounters } from "@/lib/stock/numbers";
import { openSession, sessionProgress } from "@/lib/stock/monthly";
import {
  actorFrom,
  listPayload,
  parseListQuery,
  presentItem,
  stockPollResponse,
  stockRead,
  allowedItemFields,
  requireStockPermission,
  requireStockPerson,
  stockJson,
  storeUnavailable,
  withStockMutation,
  readJson,
} from "@/lib/stock/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requireStockPerson(request);
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const url = new URL(request.url);
  if (url.searchParams.get("poll") === "1") return stockPollResponse(request);
  // Pages loaded before this change still ask every 2 seconds. Answer without
  // a revision so they keep their screen and never cause a storage read.
  if (url.searchParams.get("revisionOnly") === "1") return stockJson({ ok: true, legacy: true });
  try {
    return await stockRead(request, (doc) => {
      const payload = listPayload(doc, person, parseListQuery(url));
      if (url.searchParams.get("next") === "1") {
        const counters = ngcCounters(doc);
        return stockJson({ ok: true, revision: doc.revision, nextNgcNumbers: { part: nextNgcNumber(counters, "part").ngcNumber, supply: nextNgcNumber(counters, "supply").ngcNumber }, categories: categoryLists(doc) });
      }
      if (url.searchParams.get("summary") !== "1") return stockJson(payload);
      const session = openSession(doc);
      const low = lowStockRows(doc, "all");
      const lowSupplies = low.filter((row) => row.item.kind === "supply").length;
      return stockJson({
        ...payload,
        summary: {
          lowCount: low.length,
          lowParts: low.length - lowSupplies,
          lowSupplies,
          countProgress: session ? sessionProgress(session) : null,
        },
      });
    });
  } catch (error) {
    console.error("Stock read failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not load inventory. Try again in a moment." }, 502);
  }
}

export async function POST(request: Request) {
  const person = await requireStockPermission(request, "editItems");
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const created = createItemWithCount(doc, allowedItemFields(person, parsed.body), actorFrom(person), key);
      if (!created.ok) return created;
      return {
        ok: true,
        doc: created.doc,
        body: { ok: true, item: presentItem(created.value, person, countsPerVendor(doc), orderPlanner(doc)), revision: created.doc.revision },
      };
    },
    parsed.body,
  );
}
