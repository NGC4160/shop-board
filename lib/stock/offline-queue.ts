import { pollDelayMs, startPoller, STOCK_RETRY_INTERVAL_MS, type PollEnv, type Poller } from "@/lib/poller";

export type WaitingSave = {
  id: string;
  url: string;
  body: unknown;
};

export type QueueStore = {
  read(): WaitingSave[];
  write(rows: WaitingSave[]): void;
};

export type QueueFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; body?: unknown }>;

const KEY = "ngc-stock-waiting";

export function browserStore(): QueueStore {
  return {
    read() {
      if (typeof window === "undefined") return [];
      try {
        const raw = window.localStorage.getItem(KEY);
        const parsed = raw ? (JSON.parse(raw) as WaitingSave[]) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    },
    write(rows) {
      window.localStorage.setItem(KEY, JSON.stringify(rows));
      window.dispatchEvent(new Event("ngc-stock-queue"));
    },
  };
}

export function enqueueSave(store: QueueStore, save: WaitingSave) {
  const rows = store.read().filter((row) => row.id !== save.id);
  rows.push(save);
  store.write(rows);
}

/** Send waiting saves in the original order. A failed send stops the line so later saves stay behind it. */
export async function flushWaitingSaves(
  store: QueueStore,
  fetcher: QueueFetch,
  onDone?: (row: WaitingSave, response: { ok: boolean; status: number; body?: unknown }) => void,
): Promise<WaitingSave[]> {
  const rows = store.read();
  const left: WaitingSave[] = [];
  let blocked = false;
  for (const row of rows) {
    if (blocked) {
      left.push(row);
      continue;
    }
    try {
      const response = await fetcher(row.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": row.id },
        body: JSON.stringify(row.body),
      });
      if (!response.ok && response.status >= 500) {
        left.push(row);
        blocked = true;
      } else {
        onDone?.(row, response);
      }
    } catch {
      left.push(row);
      blocked = true;
    }
  }
  // Keep any save that was queued while this batch was sending.
  const batch = new Set(rows.map((row) => row.id));
  const remaining = [...left, ...store.read().filter((row) => !batch.has(row.id))];
  store.write(remaining);
  return remaining;
}

/** Wait before retry number `attempt` (0 is the first retry): 30s, doubling to 15 minutes. */
export function nextRetryMs(attempt: number): number {
  return pollDelayMs(STOCK_RETRY_INTERVAL_MS, attempt);
}

/**
 * Retries waiting saves while the tab is visible and online. Reconnecting
 * sends right away. Resolves true from `flush` once the queue is empty.
 */
export function startQueueRetry(flush: () => Promise<boolean>, options: { immediate?: boolean; env?: PollEnv } = {}): Poller {
  return startPoller({
    intervalMs: STOCK_RETRY_INTERVAL_MS,
    run: flush,
    immediate: options.immediate,
    runOnReconnect: true,
    env: options.env,
  });
}

export function sentChangesLabel(count: number): string {
  return count === 1 ? "Sent 1 change" : `Sent ${count} changes`;
}

type LineQty = { id: string; qty?: number };

/** A queued save the server accepted, with what the server answered. */
export type SentSave = {
  save: WaitingSave;
  revision: number | null;
  item: { id: string; qtyOnHand: number; lines?: LineQty[] } | null;
  movement: { id: string; idempotencyKey?: string } | null;
};

export function toSentSave(save: WaitingSave, body: unknown): SentSave {
  const data = (body && typeof body === "object" ? body : {}) as {
    revision?: unknown;
    item?: { id?: unknown; qtyOnHand?: unknown } | null;
    movement?: { id?: unknown } | null;
  };
  return {
    save,
    revision: typeof data.revision === "number" ? data.revision : null,
    item: data.item && typeof data.item.qtyOnHand === "number" ? (data.item as SentSave["item"]) : null,
    movement: data.movement && typeof data.movement.id === "string" ? (data.movement as SentSave["movement"]) : null,
  };
}

function isForItem(save: WaitingSave, itemId: string): boolean {
  return save.url.startsWith(`/api/stock/items/${itemId}/`) && /\/(receive|use|count)$/.test(save.url);
}

function applySave(qty: number, save: WaitingSave, lines: Map<string, number>): number {
  const body = (save.body ?? {}) as { qty?: unknown; counted?: unknown; lineId?: unknown; newVendor?: unknown };
  const round = (value: number) => Math.round(value * 1000) / 1000;
  // A new vendor line starts from nothing.
  if (body.newVendor && save.url.endsWith("/count")) return round(qty + applySave(0, { ...save, body: { counted: body.counted } }, lines));
  const lineId = typeof body.lineId === "string" ? body.lineId : "";
  const held = lines.get(lineId);
  if (held !== undefined) {
    const next = applySave(held, save, new Map());
    lines.set(lineId, next);
    return round(qty + next - held);
  }
  if (save.url.endsWith("/count")) {
    const counted = Number(body.counted);
    return Number.isFinite(counted) ? counted : qty;
  }
  const amount = Number(body.qty);
  if (!Number.isFinite(amount)) return qty;
  return round(save.url.endsWith("/use") ? qty - amount : qty + amount);
}

/**
 * Work out the on-hand number for one item. Saves the loaded data already
 * includes are skipped, so a save is never counted twice while a batch sends.
 */
export function projectOnHand(input: {
  itemId: string;
  qty: number;
  revision: number | null;
  appliedKeys: Iterable<string>;
  sent: SentSave[];
  waiting: WaitingSave[];
  lines?: LineQty[];
}): { booked: number; qty: number; waiting: boolean; newer: SentSave[]; lines: Record<string, number> } {
  const applied = new Set(input.appliedKeys);
  const newer: SentSave[] = [];
  let booked = input.qty;
  const toMap = (rows: LineQty[] | undefined) => new Map((rows ?? []).map((row) => [row.id, row.qty ?? 0]));
  let lines = toMap(input.lines);
  for (const row of input.sent) {
    if (!isForItem(row.save, input.itemId)) continue;
    const included =
      applied.has(row.save.id) || (row.revision != null && input.revision != null && row.revision <= input.revision);
    applied.add(row.save.id);
    if (included) continue;
    newer.push(row);
    booked = row.item ? row.item.qtyOnHand : applySave(booked, row.save, lines);
    if (row.item?.lines) lines = toMap(row.item.lines);
  }
  let qty = booked;
  let waiting = false;
  for (const row of input.waiting) {
    if (!isForItem(row, input.itemId) || applied.has(row.id)) continue;
    qty = applySave(qty, row, lines);
    waiting = true;
  }
  return { booked, qty, waiting, newer, lines: Object.fromEntries(lines) };
}

/** True when a response is older than what the screen already shows. */
export function isStaleResponse(
  shown: { revision: number | null; seq: number },
  incoming: { revision: number | null; seq: number },
): boolean {
  if (shown.revision != null && incoming.revision != null && incoming.revision !== shown.revision) {
    return incoming.revision < shown.revision;
  }
  return incoming.seq < shown.seq;
}

/**
 * Holds the "Sent N changes" notice in memory only. It is posted after the
 * open screen has refreshed and can be taken once, so a reload never repeats it.
 */
export function createSentAnnouncer() {
  const refreshers = new Set<(sent: SentSave[]) => unknown>();
  let notice: number | null = null;
  return {
    onRefresh(refresh: (sent: SentSave[]) => unknown): () => void {
      refreshers.add(refresh);
      return () => {
        refreshers.delete(refresh);
      };
    },
    async announce(count: number, sent: SentSave[]): Promise<void> {
      await Promise.allSettled([...refreshers].map(async (refresh) => refresh(sent)));
      if (count > 0) notice = count;
    },
    take(): number | null {
      const count = notice;
      notice = null;
      return count;
    },
    clear() {
      notice = null;
    },
  };
}
