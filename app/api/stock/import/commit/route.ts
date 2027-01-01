import { commitImport, parseInventoryCsv } from "@/lib/stock/import";
import { actorFrom, readJson, requireStockAdmin, withStockMutation } from "@/lib/stock/http";
import { isStockKind, type StockKind } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const person = requireStockAdmin(request);
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  if (parsed.body.confirm !== true) {
    return Response.json({ ok: false, error: "Preview the diff, then send confirm: true" }, { status: 400 });
  }
  const kind: StockKind = isStockKind(parsed.body.kind) ? parsed.body.kind : "part";
  const csv = typeof parsed.body.csv === "string" ? parsed.body.csv : "";
  const rows = parseInventoryCsv(csv, kind);
  if (!rows.ok) {
    return Response.json({ ok: false, error: rows.error }, { status: 400 });
  }
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const result = commitImport(doc, rows.rows, actorFrom(person), key);
      if (!result.ok) return result;
      return {
        ok: true,
        doc: result.doc,
        body: {
          ok: true,
          added: result.added,
          updated: result.updated,
          unchanged: result.unchanged,
          revision: result.doc.revision,
        },
      };
    },
    parsed.body,
  );
}
