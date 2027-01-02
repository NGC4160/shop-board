"use client";

import {
  browserStore,
  createSentAnnouncer,
  enqueueSave as enqueue,
  flushWaitingSaves as flush,
  nextRetryMs,
  sentChangesLabel,
  toSentSave,
  type SentSave,
  type WaitingSave,
} from "@/lib/stock/offline-queue";

export { sentChangesLabel };
export type { SentSave, WaitingSave };

export type QueueState = { waiting: WaitingSave[]; sent: SentSave[] };

export const EMPTY_QUEUE: QueueState = { waiting: [], sent: [] };

let flushing = false;
let attempt = 0;
let timer: number | null = null;
let watching = false;
let sentSaves: SentSave[] = [];
let batchSent: SentSave[] = [];
let batchCount = 0;
let snapshot: QueueState = EMPTY_QUEUE;
const announcer = createSentAnnouncer();

function store() {
  return browserStore();
}

export function waitingCount(): number {
  return store().read().length;
}

export function waitingSaves(): WaitingSave[] {
  return store().read();
}

/** Stable snapshot for useSyncExternalStore. */
export function readQueueState(): QueueState {
  const waiting = store().read();
  const same =
    snapshot.sent === sentSaves &&
    snapshot.waiting.length === waiting.length &&
    snapshot.waiting.every((row, index) => row.id === waiting[index]?.id);
  if (!same) snapshot = { waiting, sent: sentSaves };
  return snapshot;
}

export function subscribeQueue(listener: () => void): () => void {
  window.addEventListener("ngc-stock-queue", listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener("ngc-stock-queue", listener);
    window.removeEventListener("storage", listener);
  };
}

/** Screens register here so their data refreshes before "Sent N changes" shows. */
export function refreshBeforeSentNotice(refresh: (sent: SentSave[]) => unknown): () => void {
  return announcer.onRefresh(refresh);
}

/** Returns the sent count once. Later calls, and any reload, get nothing. */
export function takeSentNotice(): number | null {
  return announcer.take();
}

export function enqueueSave(save: WaitingSave) {
  announcer.clear();
  enqueue(store(), save);
  scheduleRetry();
}

async function send(url: string, init: { method: string; headers: Record<string, string>; body: string }) {
  const response = await fetch(url, init);
  const body: unknown = response.ok ? await response.json().catch(() => null) : null;
  return { ok: response.ok, status: response.status, body };
}

export async function flushWaitingSaves(): Promise<void> {
  if (flushing || typeof window === "undefined") return;
  if (store().read().length === 0) return;
  flushing = true;
  let left: WaitingSave[];
  try {
    left = await flush(store(), send, (row, response) => {
      batchCount += 1;
      if (!response.ok) return;
      const sent = toSentSave(row, response.body);
      batchSent = [...batchSent, sent];
      if (sent.revision != null) sentSaves = [...sentSaves, sent].slice(-50);
      window.dispatchEvent(new Event("ngc-stock-queue"));
    });
  } finally {
    flushing = false;
  }
  if (left.length > 0) {
    scheduleRetry();
    return;
  }
  attempt = 0;
  const count = batchCount;
  const sent = batchSent;
  batchCount = 0;
  batchSent = [];
  await announcer.announce(count, sent);
  if (store().read().length > 0) {
    announcer.clear();
    return;
  }
  window.dispatchEvent(new Event("ngc-stock-sent"));
}

function scheduleRetry() {
  if (typeof window === "undefined" || timer != null) return;
  if (store().read().length === 0) return;
  const wait = nextRetryMs(attempt);
  attempt += 1;
  timer = window.setTimeout(() => {
    timer = null;
    void flushWaitingSaves();
  }, wait);
}

export function watchWaitingSaves(): () => void {
  if (typeof window === "undefined" || watching) return () => undefined;
  watching = true;
  const kick = () => {
    attempt = 0;
    void flushWaitingSaves();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") kick();
  };
  window.addEventListener("online", kick);
  window.addEventListener("focus", kick);
  document.addEventListener("visibilitychange", onVisible);
  if (store().read().length > 0) kick();
  return () => {
    watching = false;
    window.removeEventListener("online", kick);
    window.removeEventListener("focus", kick);
    document.removeEventListener("visibilitychange", onVisible);
  };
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
