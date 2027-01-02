import { commitImport, parseInventoryCsv } from "@/lib/stock/import";
import { commitDraft } from "@/lib/stock/import-commit";
import { readSentRows, type KnownCatalog } from "@/lib/stock/import-draft";
import { actorFrom, readJson, requireStockPermission, withStockMutation } from "@/lib/stock/http";
import { isStockKind, type StockKind } from "@/lib/stock/schema";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const person = await requireStockPermission(request, "importStock");
  if (person instanceof Response) return person;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  if (parsed.body.confirm !== true) {
    return Response.json({ ok: false, error: "Preview the changes, then confirm the import" }, { status: 400 });
  }
  if (parsed.body.rows !== undefined) {
    const rows = readSentRows(parsed.body.rows);
    if (!rows) return Response.json({ ok: false, error: "That preview could not be read. Preview the list again." }, { status: 400 });
    let catalog: KnownCatalog | undefined;
    const response = await withStockMutation(
      request,
      person,
      (doc, key) => {
        const result = commitDraft(doc, rows, actorFrom(person), key);
        catalog = result.ok ? undefined : result.catalog;
        if (!result.ok) return result;
        return { ok: true, doc: result.doc, body: { ok: true, summary: result.summary, revision: result.doc.revision } };
      },
      parsed.body,
    );
    if (response.ok || !catalog) return response;
    // Send the latest inventory along so the preview can catch up.
    return Response.json({ ...(await response.json()), catalog }, { status: response.status, headers: { "Cache-Control": "no-store" } });
  }
  const kind: StockKind = isStockKind(parsed.body.kind) ? parsed.body.kind : "part";
  const csv = typeof parsed.body.csv === "string" ? parsed.body.csv : "";
  const parsedCsv = parseInventoryCsv(csv, kind);
  if (!parsedCsv.ok) {
    return Response.json({ ok: false, error: parsedCsv.error }, { status: 400 });
  }
  if (!parsedCsv.parsed.valid) {
    return Response.json({ ok: false, error: "Fix the problems in the preview before importing" }, { status: 400 });
  }
  return withStockMutation(
    request,
    person,
    (doc, key) => {
      const result = commitImport(doc, parsedCsv.parsed.rows, actorFrom(person), key);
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
