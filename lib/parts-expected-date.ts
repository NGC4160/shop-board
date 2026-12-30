import { chicagoParts } from "@/lib/chicago";
import { isIsoDate } from "@/lib/jobs";

const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const ISO_DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i;

export type ExpectedDateUrgency = "none" | "overdue" | "due-today" | "upcoming";

const ARRIVED_STATUSES = new Set(["Delivered", "Received", "Checked in"]);

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function isoFromParts(year: number, month: number, day: number): string {
  const iso = `${year}-${pad2(month)}-${pad2(day)}`;
  return isIsoDate(iso) ? iso : "";
}

/**
 * Store a parts expected date as `YYYY-MM-DD`.
 * Calendar dates stay on the written day. Timestamps use the America/Chicago day.
 * Invalid values become empty instead of throwing.
 */
export function normalizeExpectedDate(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return chicagoParts(value).dayKey;
  }
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (isIsoDate(trimmed)) return trimmed;

  const us = trimmed.match(US_DATE);
  if (us) {
    return isoFromParts(Number(us[3]), Number(us[1]), Number(us[2]));
  }

  const dateTime = trimmed.match(ISO_DATE_TIME);
  if (dateTime?.[1]) {
    const datePart = dateTime[1];
    const zone = dateTime[3];
    if (!zone) return isIsoDate(datePart) ? datePart : "";
    const ms = Date.parse(trimmed);
    if (!Number.isFinite(ms)) return isIsoDate(datePart) ? datePart : "";
    return chicagoParts(ms).dayKey;
  }

  const embedded = trimmed.match(/(?:^|[^\d])(\d{4}-\d{2}-\d{2})(?:$|[^\d])/);
  if (embedded?.[1] && isIsoDate(embedded[1])) return embedded[1];
  return "";
}

/**
 * Readable expected date that keeps the stored calendar day.
 * Formats from year/month/day parts so UTC midnight cannot roll the day back
 * in America/Chicago.
 */
export function formatExpectedDate(value: unknown): string {
  const iso = normalizeExpectedDate(value);
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function expectedDateUrgency(
  part: { status: string; expectedDate: unknown },
  now = Date.now(),
): ExpectedDateUrgency {
  if (ARRIVED_STATUSES.has(part.status)) return "none";
  const iso = normalizeExpectedDate(part.expectedDate);
  if (!iso) return "none";
  const today = chicagoParts(now).dayKey;
  if (iso < today) return "overdue";
  if (iso === today) return "due-today";
  return "upcoming";
}
