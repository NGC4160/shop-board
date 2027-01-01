"use client";

import { useEffect, useRef } from "react";

/** Refresh open screens within a few seconds when another phone writes. */
export function useStockPoll(onChange: () => void, revision: number | null) {
  const revisionRef = useRef(revision);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    revisionRef.current = revision;
    onChangeRef.current = onChange;
  }, [revision, onChange]);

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
