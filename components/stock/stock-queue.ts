"use client";

import {
  browserStore,
  enqueueSave as enqueue,
  flushWaitingSaves as flush,
  nextRetryMs,
  type WaitingSave,
} from "@/lib/stock/offline-queue";

export type { WaitingSave };

let flushing = false;
let attempt = 0;
let timer: number | null = null;
let watching = false;

function store() {
  return browserStore();
}

export function waitingCount(): number {
  return store().read().length;
}

export function waitingSaves(): WaitingSave[] {
  return store().read();
}

export function pendingOnHand(itemId: string, current: number): number | null {
  let qty = current;
  let touched = false;
  for (const row of store().read()) {
    if (!row.url.includes(`/api/stock/items/${itemId}/`)) continue;
    const body = row.body as { qty?: unknown; counted?: unknown };
    if (row.url.endsWith("/receive")) {
      const amount = Number(body.qty);
      if (Number.isFinite(amount)) qty += amount;
      touched = true;
    } else if (row.url.endsWith("/use")) {
      const amount = Number(body.qty);
      if (Number.isFinite(amount)) qty -= amount;
      touched = true;
    } else if (row.url.endsWith("/count")) {
      const amount = Number(body.counted);
      if (Number.isFinite(amount)) qty = amount;
      touched = true;
    }
  }
  return touched ? qty : null;
}

export function enqueueSave(save: WaitingSave) {
  enqueue(store(), save);
  scheduleRetry();
}

async function send(url: string, init: { method: string; headers: Record<string, string>; body: string }) {
  const response = await fetch(url, init);
  return { ok: response.ok, status: response.status };
}

export async function flushWaitingSaves(): Promise<void> {
  if (flushing || typeof window === "undefined") return;
  if (store().read().length === 0) return;
  flushing = true;
  try {
    const left = await flush(store(), send);
    if (left.length === 0) attempt = 0;
    else scheduleRetry();
  } finally {
    flushing = false;
  }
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
