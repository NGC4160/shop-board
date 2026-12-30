"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export function NewThreadForm({
  area,
  defaultKind,
  defaultNumber,
}: {
  area: "manager" | "office";
  defaultKind?: "job" | "estimate" | "general";
  defaultNumber?: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<"job" | "estimate" | "general">(defaultKind ?? "general");
  const [hcpNumber, setHcpNumber] = useState(defaultNumber ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const response = await fetch(`/api/manager/threads?area=${area}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, hcpNumber, title, body }),
    });
    const payload = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(payload.error || "Could not start thread");
      return;
    }
    const base = area === "office" ? "/office" : "/manager";
    router.push(`${base}/threads/${payload.thread.id}`);
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="font-display text-2xl">Start a thread</h2>
      <label className="text-sm text-muted" htmlFor="kind">
        Tied to
      </label>
      <select
        id="kind"
        value={kind}
        onChange={(event) => setKind(event.target.value as "job" | "estimate" | "general")}
        className="h-12 rounded-md border px-3"
      >
        <option value="job">Job</option>
        <option value="estimate">Estimate</option>
        <option value="general">General</option>
      </select>
      {kind !== "general" ? (
        <input
          value={hcpNumber}
          onChange={(event) => setHcpNumber(event.target.value)}
          placeholder={kind === "job" ? "HCP job number" : "HCP estimate number"}
          className="h-12 rounded-md border px-3"
        />
      ) : (
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Thread title"
          className="h-12 rounded-md border px-3"
        />
      )}
      <textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="First message"
        className="min-h-24 rounded-md border px-3 py-2"
      />
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <button type="submit" disabled={busy} className="h-12 rounded-md bg-[#8cf675] text-[#182b6d]">
        {busy ? "Saving…" : "Start thread"}
      </button>
    </form>
  );
}
