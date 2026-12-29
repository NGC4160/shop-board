const GATE_LINE =
  /\b((?:gate|entry|door|lock(?:box)?|alarm|access)\s*(?:code|pin|#|number)?\s*[:#-]?\s*)([A-Z0-9-]{3,12})\b/gi;

const HASH_CODE = /(?:^|\s)#\s*\d{3,8}\b/g;

const CODE_THEN_DIGITS = /\b(?:code|pin)\s*[:#-]?\s*\d{3,8}\b/gi;

const MONEY_HILL = /\bmoney\s*hill\b[^\n.]{0,40}/gi;

/** Strip strings that look like gate or access codes from tech-facing note text. */
export function scrubGateCodes(value: string): string {
  if (!value) return "";
  return value
    .replace(MONEY_HILL, "[access note hidden]")
    .replace(GATE_LINE, "$1[hidden]")
    .replace(CODE_THEN_DIGITS, "[hidden]")
    .replace(HASH_CODE, " [hidden]")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

const PRICE_LINE =
  /\$\s*\d|\b(?:invoice|estimate|price|pricing|cost|markup|pay|payroll|wage|salary)\b/i;

/** Drop lines that look like pricing, invoices, or pay. */
export function scrubOfficeBleed(value: string): string {
  return scrubGateCodes(value)
    .split(/\n+/)
    .filter((line) => !PRICE_LINE.test(line))
    .join("\n")
    .trim();
}
