"use client";

const KEY = "ngc-stock-waiting";

export type WaitingSave = {
  id: string;
  url: string;
  body: unknown;
};

function readQueue(): WaitingSave[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as WaitingSave[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(rows: WaitingSave[]) {
  window.localStorage.setItem(KEY, JSON.stringify(rows));
  window.dispatchEvent(new Event("ngc-stock-queue"));
}

export function waitingCount(): number {
  return readQueue().length;
}

export function enqueueSave(save: WaitingSave) {
  const rows = readQueue().filter((row) => row.id !== save.id);
  rows.push(save);
  writeQueue(rows);
}

export async function flushWaitingSaves(): Promise<void> {
  const rows = readQueue();
  const left: WaitingSave[] = [];
  for (const row of rows) {
    try {
      const response = await fetch(row.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": row.id },
        body: JSON.stringify(row.body),
      });
      if (!response.ok && response.status >= 500) left.push(row);
    } catch {
      left.push(row);
    }
  }
  writeQueue(left);
}

export async function stockWrite(url: string, body: unknown, id: string): Promise<Response> {
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": id },
      body: JSON.stringify(body),
    });
  } catch (error) {
    enqueueSave({ id, url, body });
    throw error;
  }
}
