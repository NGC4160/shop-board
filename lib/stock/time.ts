import { chicagoParts } from "@/lib/chicago";

function chicagoClock(ms: number): string {
  const parts = chicagoParts(ms);
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const ampm = parts.hour < 12 ? "AM" : "PM";
  const minute = String(parts.minute).padStart(2, "0");
  return `${hour12}:${minute} ${ampm}`;
}

/** America/Chicago stamp for history rows. Storage stays UTC epoch ms. */
export function formatChicago(ms: number): string {
  const parts = chicagoParts(ms);
  return `${parts.month}/${parts.day}/${parts.year} ${chicagoClock(ms)} CT`;
}

/** Clock time only, for count-review flags such as "2:14 PM". */
export function formatChicagoClock(ms: number): string {
  return chicagoClock(ms);
}
