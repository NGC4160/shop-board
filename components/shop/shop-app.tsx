"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast, Toaster } from "sonner";
import {
  customerNameError,
  formatTimeframe,
  hasDuplicateJobNumber,
  isBlankIdentity,
  jobNumberError,
  normalizeJobNumber,
  type CartJob,
} from "@/lib/jobs";
import {
  createDraftJob,
  deleteJob,
  getBoardSnapshot,
  getServerBoardSnapshot,
  insertJob,
  savePrefs,
  subscribeBoard,
  undoDelete,
  updateJob,
} from "@/lib/board-store";
import { filterJobsByTimeframe } from "@/lib/filters";
import { jobsOverSevenDaysStarted } from "@/lib/startedFilter";
import { sortJobsByDaysHeld } from "@/lib/sort";
import {
  refreshHcpJobs,
  startHcpMorningSync,
  type ClientHcpSyncResult,
} from "@/lib/hcp-client";
import { formatHcpSyncFeedback } from "@/lib/hcp-sync-status";
import { BoardTable, DraftComposer } from "@/components/shop/board-table";
import { BoardNav } from "@/components/shop/board-nav";
import { HcpSyncButton } from "@/components/shop/hcp-sync-button";
import { TimeframeFilter } from "@/components/shop/timeframe-filter";
import { RemoveConfirm } from "@/components/shop/remove-confirm";
import { usePullToRefresh } from "@/components/shop/use-pull-to-refresh";
import { useMobileViewportRestore } from "@/components/shop/use-mobile-viewport";

export function ShopApp() {
  const board = useSyncExternalStore(
    subscribeBoard,
    getBoardSnapshot,
    getServerBoardSnapshot,
  );
  const [draft, setDraft] = useState<CartJob | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [pendingRemove, setPendingRemove] = useState<CartJob | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<ClientHcpSyncResult | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [techFeed, setTechFeed] = useState<Record<string, { status: string; laborMinutes: number; clockedOn: boolean }>>({});
  const timeframe = board.prefs.timeframe ?? "";
  const scrollRef = useRef<HTMLElement>(null);
  useMobileViewportRestore(scrollRef);

  const reportSync = useCallback((result: ClientHcpSyncResult, forced: boolean) => {
    if (!result.ok) {
      toast.error(result.error || "Housecall Pro sync failed");
      return;
    }
    if (result.skipped) {
      if (forced) {
        toast(result.reason || "Housecall Pro sync skipped");
      }
      return;
    }
    if (result.added || result.updated || result.removed) {
      toast(
        `Housecall Pro · ${result.added} new, ${result.updated} updated, ${result.removed} left`,
      );
      return;
    }
    if (forced) toast("Housecall Pro · up to date");
  }, []);

  useEffect(() => {
    void fetch("/api/board/tech-feed")
      .then((response) => response.json())
      .then((body) => {
        const next: Record<string, { status: string; laborMinutes: number; clockedOn: boolean }> = {};
        for (const row of body.jobs ?? []) {
          if (row?.jobNumber) next[row.jobNumber] = row;
        }
        setTechFeed(next);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let errorToasted = false;
    return startHcpMorningSync((result: ClientHcpSyncResult) => {
      if (result.skipped) return;
      setLastSyncResult(result);
      if (!result.ok && errorToasted) return;
      if (!result.ok) errorToasted = true;
      reportSync(result, false);
    });
  }, [reportSync]);

  const runForcedSync = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const result = await refreshHcpJobs();
      setLastSyncResult(result);
      reportSync(result, true);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, reportSync]);

  const { pull, armed } = usePullToRefresh(scrollRef, runForcedSync, refreshing);
  const syncStatus = formatHcpSyncFeedback({
    busy: refreshing,
    pulling: pull > 16,
    armed,
    lastResult: lastSyncResult,
    lastSyncAt: board.lastHcpSyncAt,
  });

  const startDraft = useCallback(() => {
    if (draft) {
      toast.error("Fill customer name and job # on the new row");
      setFocusId(draft.id);
      return;
    }
    const job = createDraftJob();
    setDraft(job);
    setFocusId(job.id);
  }, [draft]);

  const abandonBlankDraft = useCallback((id: string) => {
    setDraft((current) => {
      if (!current || current.id !== id || !isBlankIdentity(current)) return current;
      return null;
    });
    setFocusId((focus) => (focus === id ? null : focus));
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if ((event.key === "n" || event.key === "N") && !typing && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        startDraft();
      }
      if (event.key === "Escape" && pendingRemove) {
        event.preventDefault();
        setPendingRemove(null);
        return;
      }
      if (event.key === "Escape" && draft && isBlankIdentity(draft)) {
        setDraft(null);
        setFocusId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startDraft, draft, pendingRemove]);

  useEffect(() => {
    const current = draft;
    if (!current || !isBlankIdentity(current)) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-draft-composer]")) return;
      abandonBlankDraft(current.id);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [draft, abandonBlankDraft]);

  const visible = sortJobsByDaysHeld(
    filterJobsByTimeframe(jobsOverSevenDaysStarted(board.jobs, now), timeframe),
    now,
  );
  const timeframeLabel = formatTimeframe(timeframe);

  const onChange = (id: string, patch: Partial<CartJob>) => {
    if (draft && id === draft.id) {
      if (patch.customerName !== undefined && customerNameError(patch.customerName)) {
        return false;
      }
      if (patch.jobNumber !== undefined) {
        if (jobNumberError(patch.jobNumber)) return false;
        if (hasDuplicateJobNumber(board.jobs, id, patch.jobNumber)) return false;
      }
      const next: CartJob = {
        ...draft,
        ...patch,
        customerName:
          patch.customerName !== undefined ? patch.customerName.trim() : draft.customerName,
        jobNumber:
          patch.jobNumber !== undefined ? normalizeJobNumber(patch.jobNumber) : draft.jobNumber,
      };
      if (
        !customerNameError(next.customerName) &&
        !jobNumberError(next.jobNumber) &&
        !hasDuplicateJobNumber(board.jobs, next.id, next.jobNumber)
      ) {
        const ok = insertJob(next);
        if (ok) {
          setDraft(null);
          setFocusId(null);
        }
        return ok;
      }
      setDraft(next);
      return true;
    }
    return updateJob(id, patch);
  };

  return (
    <div className="shop-shell flex min-w-0 flex-col bg-background text-foreground">
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          className: "bg-surface-2 text-foreground border border-border",
        }}
      />

      {draft ? (
        <div className="no-print shrink-0">
          <DraftComposer
            job={draft}
            jobs={board.jobs}
            onChange={onChange}
            onCancel={() => {
              setDraft(null);
              setFocusId(null);
            }}
          />
        </div>
      ) : null}

      <div
        className="board-refresh no-print"
        data-refreshing={refreshing || undefined}
        data-testid="hcp-refresh"
        style={{ minHeight: Math.max(40, refreshing ? 44 : pull) }}
      >
        <BoardNav current="aging" />
        <TimeframeFilter
          value={timeframe}
          onChange={(value) => savePrefs({ timeframe: value })}
        />
        <p className="min-w-0 flex-1 truncate" role="status" aria-live="polite">
          {syncStatus}
        </p>
        <HcpSyncButton busy={refreshing} onSync={() => void runForcedSync()} />
      </div>

      <main ref={scrollRef} className="board-scroll min-h-0 min-w-0 flex-1">
        <p className="print-only mb-3 px-3 font-display text-2xl font-semibold">
          Aging Carts
        </p>
        <p className="sr-only">Spreadsheet · longest in the shop first</p>

        {visible.length === 0 ? (
          <div className="m-3 rounded-lg border border-border bg-surface px-6 py-16 text-center">
            {timeframe ? (
              <>
                <p className="font-display text-2xl font-semibold">
                  No jobs started {timeframeLabel ? `on ${timeframeLabel}` : "on that date"}
                </p>
                <p className="mt-2 text-sm text-muted">
                  Only jobs with a Date started on that day are shown. Rows with — stay hidden
                  until you clear Timeframe.
                </p>
                <button
                  type="button"
                  onClick={() => savePrefs({ timeframe: "" })}
                  className="mt-4 inline-flex h-11 items-center rounded-sm border border-border bg-surface-2 px-3 text-sm font-semibold"
                >
                  Clear timeframe
                </button>
              </>
            ) : board.jobs.length > 0 ? (
              <>
                <p className="font-display text-2xl font-semibold">
                  No jobs clocked in more than 7 days ago
                </p>
                <p className="mt-2 text-sm text-muted">
                  This list only shows open jobs whose Housecall Pro work start is more than 7
                  days ago. Jobs with no clock-in stay hidden.
                </p>
              </>
            ) : (
              <>
                <p className="font-display text-2xl font-semibold">No carts on the board</p>
                <p className="mt-2 text-sm text-muted">
                  New carts come from Housecall Pro morning sync. Tap Sync (or pull down) to
                  refresh, or press{" "}
                  <kbd className="rounded-sm border border-border px-1">N</kbd> to add one locally.
                </p>
              </>
            )}
          </div>
        ) : (
          <BoardTable
            jobs={visible}
            allJobs={board.jobs}
            now={now}
            techFeed={techFeed}
            onChange={onChange}
            onRemove={setPendingRemove}
            focusId={focusId}
          />
        )}
      </main>

      {pendingRemove ? (
        <RemoveConfirm
          job={pendingRemove}
          onKeep={() => setPendingRemove(null)}
          onRemove={() => {
            const removed = pendingRemove;
            deleteJob(removed.id);
            setPendingRemove(null);
            toast(`Removed ${removed.customerName || "job"} from the board`, {
              action: {
                label: "Undo",
                onClick: () => undoDelete(),
              },
            });
          }}
        />
      ) : null}
    </div>
  );
}
