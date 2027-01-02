"use client";

import { stockPoller } from "@/components/stock/stock-poller";
import type { Poller } from "@/lib/poller";
import {
  browserStore,
  createSentAnnouncer,
  enqueueSave as enqueue,
  flushWaitingSaves as flush,
  startQueueRetry,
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
let retry: Poller | null = null;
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
  stockPoller.markOffline();
  startRetry(false);
}

async function send(url: string, init: { method: string; headers: Record<string, string>; body: string }) {
  const response = await fetch(url, init);
  const body: unknown = response.ok ? await response.json().catch(() => null) : null;
  return { ok: response.ok, status: response.status, body };
}

/** Resolves true when nothing is left waiting. */
export async function flushWaitingSaves(): Promise<boolean> {
  if (typeof window === "undefined") return true;
  if (flushing) return false;
  if (store().read().length === 0) {
    stopRetry();
    return true;
  }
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
  if (left.length > 0) return false;
  stopRetry();
  stockPoller.markOnline();
  const count = batchCount;
  const sent = batchSent;
  batchCount = 0;
  batchSent = [];
  await announcer.announce(count, sent);
  if (store().read().length > 0) {
    announcer.clear();
    startRetry(false);
    return true;
  }
  window.dispatchEvent(new Event("ngc-stock-sent"));
  return true;
}

function startRetry(immediate: boolean) {
  if (typeof window === "undefined" || retry || !watching) return;
  if (store().read().length === 0) return;
  retry = startQueueRetry(flushWaitingSaves, { immediate });
}

function stopRetry() {
  retry?.stop();
  retry = null;
}

export function watchWaitingSaves(): () => void {
  if (typeof window === "undefined" || watching) return () => undefined;
  watching = true;
  // Another tab may have queued a save.
  const onStorage = () => startRetry(false);
  window.addEventListener("storage", onStorage);
  startRetry(true);
  return () => {
    watching = false;
    stopRetry();
    window.removeEventListener("storage", onStorage);
  };
}

export async function stockWrite(url: string, body: unknown, id: string): Promise<Response> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": id },
      body: JSON.stringify(body),
    });
    if (response.ok) stockPoller.markOnline();
    return response;
  } catch (error) {
    enqueueSave({ id, url, body });
    throw error;
  }
}
