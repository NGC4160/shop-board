/**
 * The one scheduler for repeating network checks in the browser.
 * It never runs faster than every 30 seconds, holds no timer while the tab is
 * hidden or offline, never overlaps requests, and doubles the wait after errors.
 */

export const MIN_POLL_INTERVAL_MS = 30_000;
export const MAX_POLL_BACKOFF_MS = 15 * 60_000;

export const STOCK_POLL_INTERVAL_MS = 60_000;
export const STOCK_RETRY_INTERVAL_MS = 30_000;
export const THREAD_POLL_INTERVAL_MS = 30_000;
export const BOARD_POLL_INTERVAL_MS = 90_000;
export const HCP_SYNC_CHECK_INTERVAL_MS = 60_000;

export type PollEvent = "visibility" | "online" | "offline";

export type PollEnv = {
  now(): number;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
  isVisible(): boolean;
  isOnline(): boolean;
  subscribe(listener: (event: PollEvent) => void): () => void;
};

/** Return false, or throw, to back off. A number asks for at least that many ms. */
export type PollResult = boolean | void | { retryAfterMs: number };

export type PollerOptions = {
  intervalMs: number;
  maxBackoffMs?: number;
  run: () => Promise<PollResult> | PollResult;
  /** Run as soon as the tab is visible and online, instead of after one interval. */
  immediate?: boolean;
  /** On reconnect, drop the backoff and run right away. */
  runOnReconnect?: boolean;
  env?: PollEnv;
};

export type Poller = {
  stop(): void;
  /** True while a timer is waiting to fire. */
  isScheduled(): boolean;
};

export function pollDelayMs(intervalMs: number, failures: number, maxBackoffMs = MAX_POLL_BACKOFF_MS): number {
  const base = Math.max(MIN_POLL_INTERVAL_MS, intervalMs);
  if (failures <= 0) return base;
  return Math.min(Math.max(base, maxBackoffMs), base * 2 ** Math.min(failures, 20));
}

export function retryAfter(response: { headers: { get(name: string): string | null } }): PollResult {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? { retryAfterMs: seconds * 1000 } : false;
}

export function browserPollEnv(): PollEnv {
  return {
    now: () => Date.now(),
    setTimer: (run, ms) => window.setTimeout(run, ms),
    clearTimer: (timer) => window.clearTimeout(timer as number),
    isVisible: () => document.visibilityState === "visible",
    isOnline: () => navigator.onLine !== false,
    subscribe(listener) {
      const onVisibility = () => listener("visibility");
      const onOnline = () => listener("online");
      const onOffline = () => listener("offline");
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      return () => {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      };
    },
  };
}

export function startPoller(options: PollerOptions): Poller {
  const env = options.env ?? browserPollEnv();
  const maxBackoff = options.maxBackoffMs ?? MAX_POLL_BACKOFF_MS;
  let timer: unknown = null;
  let running = false;
  let stopped = false;
  let failures = 0;
  let dueAt = options.immediate ? env.now() : env.now() + pollDelayMs(options.intervalMs, 0, maxBackoff);

  const active = () => !stopped && env.isVisible() && env.isOnline();

  function clear() {
    if (timer != null) env.clearTimer(timer);
    timer = null;
  }

  function schedule() {
    clear();
    if (!active() || running) return;
    // Waiting out the remaining time keeps tab switching from adding requests.
    timer = env.setTimer(() => void tick(), Math.max(0, dueAt - env.now()));
  }

  async function tick() {
    timer = null;
    if (!active() || running) return;
    running = true;
    const startedAt = env.now();
    let result: PollResult;
    try {
      result = await options.run();
    } catch {
      result = false;
    }
    running = false;
    const failed = result === false || (typeof result === "object" && result !== null);
    failures = failed ? failures + 1 : 0;
    let delay = pollDelayMs(options.intervalMs, failures, maxBackoff);
    if (typeof result === "object" && result !== null) {
      delay = Math.max(delay, Math.min(result.retryAfterMs, maxBackoff));
    }
    dueAt = startedAt + delay;
    schedule();
  }

  const unsubscribe = env.subscribe((event) => {
    if (event === "online") {
      // Errors from before the drop say nothing about the new connection.
      failures = 0;
      dueAt = options.runOnReconnect ? env.now() : Math.min(dueAt, env.now() + pollDelayMs(options.intervalMs, 0, maxBackoff));
    }
    schedule();
  });
  schedule();

  return {
    stop() {
      stopped = true;
      clear();
      unsubscribe();
    },
    isScheduled: () => timer != null,
  };
}
