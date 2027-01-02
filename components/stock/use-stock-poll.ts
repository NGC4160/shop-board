"use client";

import { useEffect, useRef } from "react";
import { stockPoller } from "@/components/stock/stock-poller";
import { refreshBeforeSentNotice, type SentSave } from "@/components/stock/stock-queue";

/** Refresh an open screen about once a minute when another phone writes. */
export function useStockPoll(
  onChange: () => void | Promise<void>,
  revision: number | null,
  afterSend?: (sent: SentSave[]) => unknown,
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

  useEffect(
    () =>
      stockPoller.watch({
        revision: () => revisionRef.current,
        refresh: () => onChangeRef.current(),
      }),
    [],
  );
}
