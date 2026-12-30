"use client";

import { FormEvent, useEffect, useState } from "react";
import { formatChicagoTime } from "@/lib/manager/format";
import { THREAD_STATUSES, THREAD_STATUS_LABELS, type ThreadStatus } from "@/lib/manager/threads";

type Message = {
  id: string;
  body: string;
  authorLabel: string;
  authorName: string;
  createdAt: number;
  photos: { id: string }[];
};

type Thread = {
  id: string;
  title: string;
  status: ThreadStatus;
  statusLabel: string;
  messages: Message[];
};

export function ThreadView({ threadId, area }: { threadId: string; area: "manager" | "office" }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/manager/threads/${threadId}`)
      .then(async (response) => {
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setError(payload.error || "Could not load thread");
          return;
        }
        setThread(payload.thread);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load thread");
      });
    return () => {
      cancelled = true;
    };
  }, [threadId]);

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("body", body);
    if (file) form.set("file", file);
    const response = await fetch(`/api/manager/threads/${threadId}/messages?area=${area}`, {
      method: "POST",
      body: form,
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(payload.error || "Could not send");
      return;
    }
    setBody("");
    setFile(null);
    setThread(payload.thread);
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
    setThread(payload.thread);
  }

  if (!thread && !error) return <p className="text-sm text-muted">Loading thread…</p>;
  if (!thread) return <p className="text-sm text-danger">{error}</p>;

  return (
    <div className="grid gap-4">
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
      <div className="grid gap-3">
        {thread.messages.map((message) => (
          <article key={message.id} className="rounded-xl border border-border bg-surface p-3">
            <p className="text-sm font-semibold">
              {message.authorLabel}
              {message.authorName ? ` · ${message.authorName}` : ""}
            </p>
            <p className="text-xs text-muted">{formatChicagoTime(message.createdAt)}</p>
            {message.body ? <p className="mt-2 whitespace-pre-wrap">{message.body}</p> : null}
            {message.photos.map((photo) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.id}
                src={`/api/manager/photos/${photo.id}`}
                alt="Thread photo"
                className="mt-2 max-h-64 w-full rounded-md object-cover"
              />
            ))}
          </article>
        ))}
      </div>
      <form onSubmit={(event) => void send(event)} className="grid gap-3">
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Write a reply"
          className="min-h-24 rounded-md border px-3 py-2"
        />
        <label className="flex h-12 items-center justify-center rounded-md border border-[#182b6d] bg-white text-[#182b6d]">
          {file ? file.name : "Add a photo"}
          <input
            type="file"
            accept="image/*"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </label>
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <button type="submit" disabled={busy} className="h-12 rounded-md bg-[#8cf675] text-[#182b6d]">
          {busy ? "Sending…" : "Post message"}
        </button>
      </form>
    </div>
  );
}
