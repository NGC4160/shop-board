"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { formatChicagoTime } from "@/lib/manager/format";
import { retryAfter, startPoller, THREAD_POLL_INTERVAL_MS, type PollResult } from "@/lib/poller";
import { THREAD_STATUSES, THREAD_STATUS_LABELS, type ThreadStatus } from "@/lib/manager/threads";

type Message = {
  id: string;
  body: string;
  authorKind: string;
  authorLabel: string;
  authorName: string;
  createdAt: number;
  photos: { id: string }[];
  pending?: boolean;
};

type Thread = {
  id: string;
  title: string;
  status: ThreadStatus;
  statusLabel: string;
  messages: Message[];
  typing?: boolean;
  typingLabel?: string | null;
};

export function ThreadView({ threadId, area }: { threadId: string; area: "manager" | "office" }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastCount = useRef(0);
  const revision = useRef(0);

  function applyThread(next: Thread, nextRevision?: number) {
    if (typeof nextRevision === "number") {
      // A poll answered from an older copy must not hide a message just sent.
      if (nextRevision < revision.current) return;
      revision.current = nextRevision;
    }
    setThread(next);
  }

  useEffect(() => {
    let cancelled = false;
    let etag = "";
    let loaded = false;
    revision.current = 0;
    async function load(poll: boolean): Promise<PollResult> {
      const asked = revision.current;
      const response = await fetch(
        `/api/manager/threads/${threadId}${poll ? `?poll=1&since=${asked}` : ""}`,
        poll && etag ? { cache: "no-store", headers: { "If-None-Match": etag } } : { cache: "no-store" },
      );
      if (cancelled || response.status === 304) return true;
      const payload = await response.json().catch(() => ({}));
      if (cancelled) return true;
      if (!response.ok) {
        setError(payload.error || "Could not load thread");
        return retryAfter(response);
      }
      loaded = true;
      if (revision.current !== asked) return true;
      etag = response.headers.get("etag") ?? "";
      applyThread(payload.thread, payload.revision);
      return true;
    }
    void load(false).catch(() => {
      if (!cancelled) setError("Could not load thread");
    });
    const poller = startPoller({ intervalMs: THREAD_POLL_INTERVAL_MS, run: () => load(loaded) });
    return () => {
      cancelled = true;
      poller.stop();
    };
  }, [threadId]);

  useEffect(() => {
    const count = (thread?.messages.length ?? 0) + (thread?.typing ? 1 : 0);
    if (count !== lastCount.current) {
      lastCount.current = count;
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [thread]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = body.trim();
    if (!text && !file) return;
    const optimistic: Message = {
      id: `pending-${Date.now()}`,
      body: text,
      authorKind: area === "office" ? "office_staff" : "service_manager",
      authorLabel: area === "office" ? "office staff" : "Service Manager",
      authorName: "",
      createdAt: Date.now(),
      photos: [],
      pending: true,
    };
    setThread((current) =>
      current ? { ...current, messages: [...current.messages, optimistic] } : current,
    );
    setBody("");
    const pendingFile = file;
    setFile(null);
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("body", text);
    if (pendingFile) form.set("file", pendingFile);
    const response = await fetch(`/api/manager/threads/${threadId}/messages?area=${area}`, {
      method: "POST",
      body: form,
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(payload.error || "Could not send");
      setThread((current) =>
        current
          ? { ...current, messages: current.messages.filter((message) => message.id !== optimistic.id) }
          : current,
      );
      setBody(text);
      setFile(pendingFile);
      return;
    }
    applyThread(payload.thread, payload.revision);
  }

  async function changeStatus(status: ThreadStatus) {
    const response = await fetch(`/api/manager/threads/${threadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const payload = await response.json();
    if (!response.ok) {
      setError(payload.error || "Could not update status");
      return;
    }
    applyThread(payload.thread, payload.revision);
  }

  if (!thread && !error) return <p className="text-sm text-muted">Loading thread…</p>;
  if (!thread) return <p className="text-sm text-danger">{error}</p>;

  const mine = area === "office" ? "office_staff" : "service_manager";

  return (
    <div className="manager-chat flex min-h-[70dvh] flex-col gap-3">
      <div>
        <h2 className="font-display text-3xl leading-none">{thread.title}</h2>
        <p className="mt-2 text-sm font-semibold">{thread.statusLabel}</p>
      </div>
      <label className="text-sm text-muted" htmlFor="status">
        Thread status
      </label>
      <select
        id="status"
        value={thread.status}
        onChange={(event) => void changeStatus(event.target.value as ThreadStatus)}
        className="h-12 rounded-md border px-3"
      >
        {THREAD_STATUSES.map((status) => (
          <option key={status} value={status}>
            {THREAD_STATUS_LABELS[status]}
          </option>
        ))}
      </select>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto pb-2">
        {thread.messages.map((message) => {
          const outgoing = message.authorKind === mine;
          return (
            <article
              key={message.id}
              className={`max-w-[85%] rounded-2xl px-3 py-2 ${
                outgoing
                  ? "ml-auto bg-[#8cf675] text-[#182b6d]"
                  : "mr-auto border border-[#182b6d] bg-white text-[#182b6d]"
              } ${message.pending ? "opacity-70" : ""}`}
            >
              <p className="text-xs font-semibold">
                {message.authorLabel}
                {message.authorName ? ` · ${message.authorName}` : ""}
              </p>
              {message.body ? <p className="mt-1 whitespace-pre-wrap">{message.body}</p> : null}
              {message.photos.map((photo) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={photo.id}
                  src={`/api/manager/photos/${photo.id}`}
                  alt="Thread photo"
                  className="mt-2 max-h-64 w-full rounded-md object-cover"
                />
              ))}
              <p className="mt-1 text-[0.7rem] opacity-80">{formatChicagoTime(message.createdAt)}</p>
            </article>
          );
        })}
        {thread.typing ? (
          <p className="mr-auto rounded-2xl border border-[#182b6d] bg-white px-3 py-2 text-sm">
            {thread.typingLabel || "Front Desk is typing…"}
          </p>
        ) : null}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={(event) => void send(event)} className="sticky bottom-16 grid gap-2 bg-[#f3f6fb] pt-2">
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Text Front Desk"
          className="min-h-16 rounded-2xl border px-3 py-2"
        />
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="flex h-12 items-center justify-center rounded-md border border-[#182b6d] bg-white text-[#182b6d]">
            {file ? file.name : "Add a photo"}
            <input
              type="file"
              accept="image/*"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>
          <button type="submit" disabled={busy} className="h-12 rounded-md bg-[#8cf675] px-4 text-[#182b6d]">
            {busy ? "Sending…" : "Send"}
          </button>
        </div>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </form>
    </div>
  );
}
