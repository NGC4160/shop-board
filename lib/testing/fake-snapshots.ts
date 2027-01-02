import { emptyInventoryItem } from "@/lib/inventory";
import { seedJobs } from "@/lib/jobs";
import { SAMPLE_PART_LINE } from "@/lib/parts";

const AT = 1_790_000_000_000;
const range = (count: number) => Array.from({ length: count }, (_, index) => index);

/** Made-up API responses with the same counts as the approved snapshots. */
export function fakePartsResponse() {
  return {
    ok: true,
    empty: false,
    configured: true,
    version: 2,
    updatedAt: AT,
    revision: 32,
    parts: range(14).map((i) => ({ ...SAMPLE_PART_LINE, id: `fake-part-${i}`, updatedAt: AT })),
    inventory: range(57).map((i) => ({
      ...emptyInventoryItem(`fake-inv-${i}`, AT),
      partName: `Fake item ${i}`,
      qtyOnHand: i,
      unitValue: 1.25,
      deletedAt: i < 40 ? AT : null,
    })),
  };
}

export function fakeBoardResponse() {
  return {
    ok: true,
    empty: false,
    configured: true,
    version: 1,
    updatedAt: AT,
    jobs: range(25).map((i) => ({ ...seedJobs[0], id: `fake-job-${i}`, jobNumber: String(5000 + i), customerName: `Fake ${i}` })),
    prefs: { hideClosed: true, timeframe: "" },
    dismissedJobNumbers: range(27).map((i) => String(9000 + i)),
  };
}
