import { createSign } from "node:crypto";
import { MOCK_STOCK } from "@/lib/tech/mock-data";

export type TechStockItem = {
  name: string;
  location: string;
  qtyOnHand: number;
  partNumber: string;
};

const COST_HEADERS = /cost|price|value|markup|vendor|invoice|landed|extended/i;

function qtyFromRow(row: Record<string, string>): number {
  const next = row["New Count"]?.trim();
  const original = row["Original Qty"]?.trim();
  const raw = next || original || "0";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function stockFromInventoryCsv(csv: string): TechStockItem[] {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim());
  const headerIndex = lines.findIndex((line) => /Item Description/i.test(line) && /Location/i.test(line));
  if (headerIndex < 0) return [];
  const headers = splitCsvLine(lines[headerIndex]!);
  const items: TechStockItem[] = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (COST_HEADERS.test(header)) return;
      row[header] = cells[index] ?? "";
    });
    const name = (row["Item Description"] ?? "").trim();
    if (!name) continue;
    items.push({
      name,
      location: (row.Location ?? "").trim(),
      qtyOnHand: qtyFromRow({
        "New Count": row["New Count"] ?? "",
        "Original Qty": row["Original Qty"] ?? "",
      }),
      partNumber: (row["Part Number"] ?? "").trim(),
    });
  }
  return items;
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}

export function searchStock(items: TechStockItem[], query: string): TechStockItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items.slice(0, 40);
  return items
    .filter((item) =>
      [item.name, item.location, item.partNumber].join(" ").toLowerCase().includes(needle),
    )
    .slice(0, 40);
}

async function googleAccessToken(serviceJson: string): Promise<string> {
  const creds = JSON.parse(serviceJson) as { client_email?: string; private_key?: string };
  if (!creds.client_email || !creds.private_key) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const assertion = `${header}.${claim}.${signer.sign(creds.private_key, "base64url")}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const body = (await response.json().catch(() => null)) as { access_token?: string } | null;
  if (!response.ok || !body?.access_token) throw new Error(`Google token ${response.status}`);
  return body.access_token;
}

async function fetchSheetCsv(): Promise<string | null> {
  const sheetId =
    process.env.TECH_INVENTORY_SHEET_ID?.trim() || "1hTchbXbEAtcKgitv2h7p2JQ2Uq7THFRZxFgDD0GDpCQ";
  const apiKey = process.env.GOOGLE_SHEETS_API_KEY?.trim();
  const serviceJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!apiKey && !serviceJson) return null;

  const range = encodeURIComponent("Actual Inventory");
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}`);
  const headers = new Headers();
  if (serviceJson) {
    headers.set("Authorization", `Bearer ${await googleAccessToken(serviceJson)}`);
  } else if (apiKey) {
    url.searchParams.set("key", apiKey);
  }
  const response = await fetch(url, { headers, cache: "no-store" });
  if (!response.ok) throw new Error(`Google Sheets ${response.status}`);
  const body = (await response.json()) as { values?: string[][] };
  return (body.values ?? []).map((row) => row.map(csvEscape).join(",")).join("\n");
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function loadTechStock(): Promise<{ mock: boolean; items: TechStockItem[] }> {
  if (process.env.TECH_APP_MOCK === "1") return { mock: true, items: MOCK_STOCK };
  try {
    const csv = await fetchSheetCsv();
    if (!csv) return { mock: true, items: MOCK_STOCK };
    return { mock: false, items: stockFromInventoryCsv(csv) };
  } catch {
    return { mock: true, items: MOCK_STOCK };
  }
}
