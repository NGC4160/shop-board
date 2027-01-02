import { orderPlanner } from "@/lib/stock/ordering";
import { countsPerVendor } from "@/lib/stock/numbers";
import { etagMatches } from "@/lib/doc-cache";
import { readOnlyGuard } from "@/lib/storage-mode";
import { can, type Permission } from "@/lib/people/permissions";
import type { SignedIn } from "@/lib/people/people";
import { requirePerson } from "@/lib/tech/request-auth";
import { readCookie } from "@/lib/tech/session";
import type { TechPerson } from "@/lib/tech/roster";
import {
  catalogFacets,
  findByBarcode,
  findIdempotent,
  itemHistory,
  listItems,
  lowStockRows,
  suggestItems,
  rememberIdempotent,
  type ListQuery,
} from "@/lib/stock/catalog";
import { presentItem, presentMovement } from "@/lib/stock/present";
import {
  canEditCatalog,
  canSeeCosts,
  canImportStock,
  isStockKind,
  type StockActor,
  type StockDocument,
  type StockKind,
} from "@/lib/stock/schema";
import {
  enqueueStockMutation,
  isStockStoreConfigured,
  readCachedStockDocument,
  readStockDocument,
  stockRetryAfterSeconds,
  writeStockDocument,
} from "@/lib/stock/store";

const noStore = { "Cache-Control": "no-store" };

export function stockJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

/**
 * Remembers the newest revision this browser has seen, so a server instance
 * with an older cached copy reads again instead of showing stale numbers.
 */
export const STOCK_REVISION_COOKIE = "ngc_stock_rev";

function seenRevision(request: Request): number {
  try {
    const value = Number(readCookie(request.headers.get("cookie"), STOCK_REVISION_COOKIE));
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function withSeenRevision(request: Request, response: Response, revision: number): Response {
  if (revision !== seenRevision(request)) {
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    response.headers.append(
      "Set-Cookie",
      `${STOCK_REVISION_COOKIE}=${revision}; Path=/api/stock; HttpOnly; SameSite=Lax; Max-Age=300${secure}`,
    );
  }
  return response;
}

export function readStockForRequest(request: Request, minRevision = 0): Promise<StockDocument> {
  return readCachedStockDocument(Math.max(minRevision, seenRevision(request)));
}

/** Runs a GET handler against the cached catalog and records the revision served. */
export async function stockRead(
  request: Request,
  handler: (doc: StockDocument) => Response,
  options: { fresh?: boolean } = {},
): Promise<Response> {
  const doc = options.fresh ? await readStockDocument() : await readStockForRequest(request);
  return withSeenRevision(request, handler(doc), doc.revision);
}

function revisionEtag(revision: number): string {
  return `"stock-${revision}"`;
}

/** Answers a poll with 304 when the browser already has this revision. */
export async function stockPollResponse(request: Request): Promise<Response> {
  const header = request.headers.get("if-none-match");
  const known = Number(/"stock-(\d+)"/.exec(header ?? "")?.[1] ?? 0);
  try {
    const doc = await readStockForRequest(request, Number.isSafeInteger(known) ? known : 0);
    const etag = revisionEtag(doc.revision);
    const headers = { ...noStore, ETag: etag };
    const response = etagMatches(header, etag)
      ? new Response(null, { status: 304, headers })
      : Response.json({ ok: true, revision: doc.revision, updatedAt: doc.updatedAt }, { headers });
    return withSeenRevision(request, response, doc.revision);
  } catch (error) {
    console.error("Stock poll failed", error instanceof Error ? error.message : "unknown");
    return Response.json(
      { ok: false, error: "Could not load inventory. Try again in a moment." },
      { status: 502, headers: { ...noStore, "Retry-After": String(stockRetryAfterSeconds()) } },
    );
  }
}

export function actorFrom(person: TechPerson): StockActor {
  return { id: person.id, name: person.name, role: person.role };
}

export function requireStockPerson(request: Request): Promise<SignedIn | Response> {
  return requirePerson(request);
}

export const NOT_ALLOWED = "You do not have permission to do that. Ask an admin.";

export async function requireStockPermission(request: Request, permission: Permission): Promise<SignedIn | Response> {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  return can(person, permission) ? person : stockJson({ ok: false, error: NOT_ALLOWED }, 403);
}

/** Drops cost fields sent by someone who cannot see costs. */
export function allowedItemFields(person: SignedIn, body: Record<string, unknown>): Record<string, unknown> {
  if (canSeeCosts(person)) return body;
  const { unitCostCents: _cents, unitCost: _cost, ...rest } = body;
  void _cents;
  void _cost;
  return rest;
}

export function storeUnavailable(): Response | null {
  if (isStockStoreConfigured()) return null;
  console.error("Stock store is not configured. Local next dev uses .data/. On Vercel, connect storage.");
  return stockJson(
    {
      ok: false,
      configured: false,
      error: "Inventory storage is not set up yet. Ask management for help.",
    },
    503,
  );
}

export function idempotencyKey(request: Request, body: { idempotencyKey?: unknown } | null): string {
  const header = request.headers.get("idempotency-key")?.trim() ?? "";
  if (header) return header.slice(0, 128);
  if (typeof body?.idempotencyKey === "string") return body.idempotencyKey.trim().slice(0, 128);
  return "";
}

export async function readJson(request: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  try {
    const body = (await request.json()) as unknown;
    if (!body || typeof body !== "object") return { ok: false, response: stockJson({ ok: false, error: "That request could not be read. Reload the page and try again." }, 400) };
    return { ok: true, body: body as Record<string, unknown> };
  } catch {
    return { ok: false, response: stockJson({ ok: false, error: "That request could not be read. Reload the page and try again." }, 400) };
  }
}

export function listPayload(doc: StockDocument, person: TechPerson, query: ListQuery) {
  const plan = orderPlanner(doc);
  const items = listItems(doc, query).map((item) => presentItem(item, person, countsPerVendor(doc), plan));
  const facets = catalogFacets(doc, query.kind);
  const suggestions =
    items.length === 0 && query.q
      ? suggestItems(doc, query.q, query.kind).map((item) => presentItem(item, person, countsPerVendor(doc), plan))
      : [];
  return {
    ok: true,
    revision: doc.revision,
    updatedAt: doc.updatedAt,
    items,
    suggestions,
    locations: facets.locations,
    categories: facets.categories,
    canSeeCosts: canSeeCosts(person),
    canImport: canImportStock(person),
    canEditCatalog: canEditCatalog(person),
    person: { id: person.id, name: person.name, role: person.role },
  };
}

export function parseListQuery(url: URL): ListQuery {
  const kindRaw = url.searchParams.get("kind") ?? "part";
  const kind: StockKind | "all" = kindRaw === "all" || isStockKind(kindRaw) ? kindRaw : "part";
  return {
    q: url.searchParams.get("q") ?? "",
    kind,
    location: url.searchParams.get("location") ?? "",
    category: url.searchParams.get("category") ?? "",
    low: url.searchParams.get("low") === "1",
  };
}

export async function withStockMutation(
  request: Request,
  person: TechPerson,
  work: (
    doc: StockDocument,
    key: string,
  ) =>
    | { ok: true; doc: StockDocument; body: unknown; status?: number }
    | { ok: false; error: string; status?: number }
    | Promise<
        | { ok: true; doc: StockDocument; body: unknown; status?: number }
        | { ok: false; error: string; status?: number }
      >,
  body: Record<string, unknown> | null,
): Promise<Response> {
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const key = idempotencyKey(request, body);
  if (!key) return stockJson({ ok: false, error: "That did not work. Reload the page and try again." }, 400);

  return enqueueStockMutation(async () => {
    try {
      const current = await readStockDocument();
      const replay = findIdempotent(current, key);
      if (replay) return withSeenRevision(request, stockJson(replay.body, replay.status), current.revision);
      const result = await work(current, key);
      if (!result.ok) return stockJson({ ok: false, error: result.error }, result.status ?? 400);
      const remembered = rememberIdempotent(result.doc, key, result.status ?? 200, result.body);
      await writeStockDocument(remembered, current);
      return withSeenRevision(request, stockJson(result.body, result.status ?? 200), remembered.revision);
    } catch (error) {
      console.error("Stock write failed", error instanceof Error ? error.message : "unknown");
      return stockJson({ ok: false, error: "Could not save. Try again in a moment." }, 502);
    }
  });
}

export {
  findByBarcode,
  itemHistory,
  lowStockRows,
  presentItem,
  presentMovement,
  readStockDocument,
};
