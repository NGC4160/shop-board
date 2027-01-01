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
) => Promise<{ ok: boolean; status: number }>;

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
export async function flushWaitingSaves(store: QueueStore, fetcher: QueueFetch): Promise<WaitingSave[]> {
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
      }
    } catch {
      left.push(row);
      blocked = true;
    }
  }
  store.write(left);
  return left;
}

export function nextRetryMs(attempt: number): number {
  return Math.min(8000, 1000 * 2 ** Math.max(0, attempt));
}

export function sentChangesLabel(count: number): string {
  return count === 1 ? "Sent 1 change" : `Sent ${count} changes`;
}
