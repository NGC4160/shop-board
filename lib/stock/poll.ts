import { browserPollEnv, retryAfter, startPoller, STOCK_POLL_INTERVAL_MS, type PollEnv, type Poller, type PollResult } from "@/lib/poller";

/** Static file in public/. Checking it never runs a function or reads Blob. */
export const PING_URL = "/ping.txt";
export const PING_BODY = "ngc-ok";
export const STOCK_POLL_URL = "/api/stock?poll=1";
const REQUEST_TIMEOUT_MS = 15_000;

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export type StockWatcher = {
  /** Revision on screen, or null when the screen has no data yet. */
  revision(): number | null;
  refresh(): void | Promise<void>;
};

function timeout(): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
}

export async function pingServer(fetcher: Fetcher = fetch): Promise<boolean> {
  try {
    const response = await fetcher(PING_URL, { cache: "no-store", signal: timeout() });
    return response.ok && (await response.text()).trim() === PING_BODY;
  } catch {
    return false;
  }
}

/**
 * One poll loop per tab. Every stock screen and the No signal banner share it,
 * so a tick is a single request no matter how many parts are listening.
 */
export function createStockPoller(deps: { fetcher?: Fetcher; env?: PollEnv } = {}) {
  const fetcher: Fetcher = deps.fetcher ?? ((url, init) => fetch(url, init));
  const watchers = new Set<StockWatcher>();
  const listeners = new Set<(offline: boolean) => void>();
  let env: PollEnv | null = null;
  let poller: Poller | null = null;
  let unsubscribe: (() => void) | null = null;
  let offline = false;
  let etag = "";
  let latest: number | null = null;

  function setOffline(next: boolean) {
    if (offline === next) return;
    offline = next;
    listeners.forEach((listener) => listener(next));
  }

  function shownRevision(): number | null {
    const shown = [...watchers].map((watcher) => watcher.revision()).filter((value): value is number => value != null);
    return shown.length > 0 ? Math.min(...shown) : null;
  }

  async function tick(): Promise<PollResult> {
    if (watchers.size === 0) {
      const reachable = await pingServer(fetcher);
      setOffline(!reachable);
      return reachable;
    }
    const shown = shownRevision();
    const tag = shown != null ? `"stock-${shown}"` : etag;
    let response: Response;
    try {
      response = await fetcher(STOCK_POLL_URL, {
        cache: "no-store",
        headers: tag ? { "If-None-Match": tag } : {},
        signal: timeout(),
      });
    } catch {
      setOffline(true);
      return false;
    }
    if (response.status === 401) {
      setOffline(false);
      return false;
    }
    if (response.status === 304) {
      latest = shown ?? latest;
    } else if (response.ok) {
      const body = (await response.json().catch(() => null)) as { revision?: unknown } | null;
      if (typeof body?.revision !== "number") {
        setOffline(true);
        return false;
      }
      latest = body.revision;
      etag = response.headers.get("etag") ?? "";
    } else {
      setOffline(true);
      return retryAfter(response);
    }
    setOffline(false);
    const revision = latest;
    if (revision == null) return true;
    await Promise.allSettled(
      [...watchers].map(async (watcher) => {
        const current = watcher.revision();
        // A screen whose first load failed gets another try here.
        if (current == null || revision > current) await watcher.refresh();
      }),
    );
    return true;
  }

  function start() {
    if (poller) return;
    env = deps.env ?? browserPollEnv();
    const current = env;
    offline = !current.isOnline();
    unsubscribe = current.subscribe((event) => {
      if (event === "offline") setOffline(true);
      if (event === "online") setOffline(false);
    });
    poller = startPoller({ intervalMs: STOCK_POLL_INTERVAL_MS, run: tick, env: current });
  }

  function stopIfIdle() {
    if (watchers.size > 0 || listeners.size > 0) return;
    poller?.stop();
    unsubscribe?.();
    poller = null;
    unsubscribe = null;
  }

  return {
    watch(watcher: StockWatcher): () => void {
      start();
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
        stopIfIdle();
      };
    },
    onStatus(listener: (offline: boolean) => void): () => void {
      start();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        stopIfIdle();
      };
    },
    isOffline: () => offline,
    /** Lets a failed save show the banner without waiting for the next tick. */
    markOffline: () => setOffline(true),
    markOnline: () => setOffline(false),
  };
}
