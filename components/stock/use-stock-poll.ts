"use client";

import { useEffect, useRef } from "react";
import { refreshBeforeSentNotice, type SentSave } from "@/components/stock/stock-queue";

/** Refresh open screens within a few seconds when another phone writes. */
export function useStockPoll(
  onChange: () => void | Promise<void>,
  revision: number | null,
  afterSend?: (sent: SentSave[]) => Promise<void>,
) {
  const revisionRef = useRef(revision);
  const onChangeRef = useRef(onChange);
  const afterSendRef = useRef(afterSend);

  useEffect(() => {
    revisionRef.current = revision;
    onChangeRef.current = onChange;
    afterSendRef.current = afterSend;
  }, [revision, onChange, afterSend]);

  useEffect(
    () => refreshBeforeSentNotice((sent) => (afterSendRef.current ? afterSendRef.current(sent) : onChangeRef.current())),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/stock?revisionOnly=1", { cache: "no-store" });
        const body = (await response.json()) as { revision?: number };
        if (cancelled || typeof body.revision !== "number") return;
        if (revisionRef.current != null && body.revision !== revisionRef.current) onChangeRef.current();
      } catch {
        // Keep the last good screen.
      }
    };
    const id = window.setInterval(() => void tick(), 2000);
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
