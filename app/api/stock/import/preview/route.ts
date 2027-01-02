import { findIdempotent } from "@/lib/stock/catalog";
import { parseInventoryCsv, previewImport } from "@/lib/stock/import";
import { readDraftRows } from "@/lib/stock/import-commit";
import { knownCatalog } from "@/lib/stock/import-draft";
import { readJson, readStockDocument, readStockForRequest, requireStockPermission, stockJson, storeUnavailable } from "@/lib/stock/http";
import { isStockKind, type StockKind } from "@/lib/stock/schema";
import { googleAccessToken } from "@/lib/tech/google-auth";

export const dynamic = "force-dynamic";

async function sheetCsv(tab: string): Promise<string | null> {
  const sheetId =
    process.env.TECH_INVENTORY_SHEET_ID?.trim() || "1hTchbXbEAtcKgitv2h7p2JQ2Uq7THFRZxFgDD0GDpCQ";
  const serviceJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  const apiKey = process.env.GOOGLE_SHEETS_API_KEY?.trim();
  if (!serviceJson && !apiKey) return null;
  const url = new URL(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(tab)}`,
  );
  const headers = new Headers();
  if (serviceJson) {
    headers.set(
      "Authorization",
      `Bearer ${await googleAccessToken(serviceJson, "https://www.googleapis.com/auth/spreadsheets.readonly")}`,
    );
  } else if (apiKey) {
    url.searchParams.set("key", apiKey);
  }
  const response = await fetch(url, { headers, cache: "no-store" });
  if (!response.ok) throw new Error(`Google Sheets ${response.status}`);
  const body = (await response.json()) as { values?: string[][] };
  return (body.values ?? [])
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? "");
          return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(","),
    )
    .join("\n");
}

export async function POST(request: Request) {
  const person = await requireStockPermission(request, "importStock");
  if (person instanceof Response) return person;
  const unavailable = storeUnavailable();
  if (unavailable) return unavailable;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const kind: StockKind = isStockKind(parsed.body.kind) ? parsed.body.kind : "part";
  let csv = typeof parsed.body.csv === "string" ? parsed.body.csv : "";
  const source = parsed.body.source === "sheet" ? "sheet" : "csv";
  try {
    if (parsed.body.catalogOnly === true) {
      const doc = await readStockDocument();
      const done = typeof parsed.body.attempt === "string" ? (findIdempotent(doc, parsed.body.attempt)?.body as { summary?: unknown } | undefined) : undefined;
      return stockJson({ ok: true, catalog: knownCatalog(doc), summary: done?.summary });
    }
    if (source === "sheet") {
      const tab = kind === "supply" ? "Expendables" : "Actual Inventory";
      const fetched = await sheetCsv(tab);
      if (!fetched) {
        return stockJson(
          { ok: false, error: "Google Sheets is not connected. Paste the list instead." },
          503,
        );
      }
      csv = fetched;
    }
    if (!csv.trim()) return stockJson({ ok: false, error: "Paste a list first" }, 400);
    if (parsed.body.editable === true) {
      const catalog = knownCatalog(await readStockDocument());
      const read = readDraftRows(csv, kind, catalog);
      if (!read.ok) return stockJson({ ok: false, error: read.error }, 400);
      return stockJson({ ok: true, owner: person.id, rows: read.rows, unknownHeaders: read.unknownHeaders, catalog });
    }
    const parsedCsv = parseInventoryCsv(csv, kind);
    if (!parsedCsv.ok) return stockJson({ ok: false, error: parsedCsv.error }, 400);
    const doc = await readStockForRequest(request);
    const preview = previewImport(doc, parsedCsv.parsed);
    return stockJson({
      ok: true,
      source,
      kind,
      revision: doc.revision,
      preview,
      rowCount: parsedCsv.parsed.previewSeed.length,
      valid: parsedCsv.parsed.valid && preview.every((row) => row.action !== "invalid"),
      unknownHeaders: parsedCsv.parsed.unknownHeaders,
    });
  } catch (error) {
    console.error("Stock import preview failed", error instanceof Error ? error.message : "unknown");
    return stockJson({ ok: false, error: "Could not preview that import" }, 502);
  }
}
