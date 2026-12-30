"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatChicagoTime } from "@/lib/manager/format";

type ThreadRow = {
  id: string;
  title: string;
  statusLabel: string;
  unreadCount: number;
  updatedAt: number;
  lastMessage: { body: string; authorLabel: string } | null;
};

export function ThreadList({ area }: { area: "manager" | "office" }) {
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const base = area === "office" ? "/office" : "/manager";

  useEffect(() => {
    void fetch("/api/manager/threads")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setError(body.error || "Could not load threads");
          return;
        }
        setThreads(body.threads ?? []);
      })
      .catch(() => setError("Could not load threads"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-sm text-muted">Loading threads…</p>;
  if (error) return <p className="text-sm text-danger">{error}</p>;

  return (
    <div className="grid gap-3">
      {threads.map((thread) => (
        <Link
          key={thread.id}
          href={`${base}/threads/${thread.id}`}
          className="rounded-xl border border-border bg-surface p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-display text-2xl leading-none">{thread.title}</p>
            {thread.unreadCount > 0 ? (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#8cf675] px-2 py-1 text-xs font-semibold text-[#182b6d]">
                {thread.unreadCount} unread
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-sm font-semibold">{thread.statusLabel}</p>
          <p className="mt-1 text-sm text-muted">
            {thread.lastMessage
              ? `${thread.lastMessage.authorLabel}: ${thread.lastMessage.body}`
              : "No messages yet"}
          </p>
          <p className="mt-2 text-xs text-muted">{formatChicagoTime(thread.updatedAt)}</p>
        </Link>
      ))}
      {threads.length === 0 ? <p className="text-sm text-muted">No threads yet.</p> : null}
    </div>
  );
}
