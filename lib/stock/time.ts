import { chicagoParts } from "@/lib/chicago";

/** America/Chicago stamp for history rows. Storage stays UTC epoch ms. */
export function formatChicago(ms: number): string {
  const parts = chicagoParts(ms);
  const hour12 = parts.hour % 12 === 0 ? 12 : parts.hour % 12;
  const ampm = parts.hour < 12 ? "AM" : "PM";
  const minute = String(parts.minute).padStart(2, "0");
  return `${parts.month}/${parts.day}/${parts.year} ${hour12}:${minute} ${ampm} CT`;
}
