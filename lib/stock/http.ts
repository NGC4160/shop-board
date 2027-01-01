import { requireAdmin, requirePerson } from "@/lib/tech/request-auth";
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
  canImportStock,
  isStockKind,
  type StockActor,
  type StockDocument,
  type StockKind,
} from "@/lib/stock/schema";
import {
  enqueueStockMutation,
  isStockStoreConfigured,
  readStockDocument,
  writeStockDocument,
} from "@/lib/stock/store";

const noStore = { "Cache-Control": "no-store" };

export function stockJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

export function actorFrom(person: TechPerson): StockActor {
  return { id: person.id, name: person.name, role: person.role };
}

export function requireStockPerson(request: Request): TechPerson | Response {
  return requirePerson(request);
}

export function requireStockAdmin(request: Request): TechPerson | Response {
  return requireAdmin(request);
}

export function storeUnavailable(): Response | null {
  if (isStockStoreConfigured()) return null;
  return stockJson(
    {
      ok: false,
      configured: false,
      error: "Stock store is not configured. Local next dev uses .data/. On Vercel, connect the existing Blob store.",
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
    if (!body || typeof body !== "object") return { ok: false, response: stockJson({ ok: false, error: "JSON object required" }, 400) };
    return { ok: true, body: body as Record<string, unknown> };
  } catch {
    return { ok: false, response: stockJson({ ok: false, error: "Invalid JSON" }, 400) };
  }
}

export function listPayload(doc: StockDocument, person: TechPerson, query: ListQuery) {
  const items = listItems(doc, query).map((item) => presentItem(item, person.role));
  const facets = catalogFacets(doc, query.kind);
  const suggestions =
    items.length === 0 && query.q
      ? suggestItems(doc, query.q, query.kind).map((item) => presentItem(item, person.role))
      : [];
  return {
    ok: true,
    revision: doc.revision,
    updatedAt: doc.updatedAt,
    items,
    suggestions,
    locations: facets.locations,
    categories: facets.categories,
    canSeeCosts: person.role === "admin" || person.role === "office" || person.role === "service_manager",
    canImport: canImportStock(person.role),
    canEditCatalog: canEditCatalog(person.role),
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
  const key = idempotencyKey(request, body);
  if (!key) return stockJson({ ok: false, error: "Idempotency-Key is required" }, 400);

  return enqueueStockMutation(async () => {
    try {
      const current = await readStockDocument();
      const replay = findIdempotent(current, key);
      if (replay) return stockJson(replay.body, replay.status);
      const result = await work(current, key);
      if (!result.ok) return stockJson({ ok: false, error: result.error }, result.status ?? 400);
      const remembered = rememberIdempotent(result.doc, key, result.status ?? 200, result.body);
      await writeStockDocument(remembered, current);
      return stockJson(result.body, result.status ?? 200);
    } catch (error) {
      console.error("Stock write failed", error instanceof Error ? error.message : "unknown");
      return stockJson({ ok: false, error: "Stock store could not be written" }, 502);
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
