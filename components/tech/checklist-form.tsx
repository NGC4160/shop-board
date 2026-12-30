"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TechShell } from "@/components/tech/tech-shell";
import { sopIdForChecklistItem } from "@/lib/tech/sops";

type Item = { id: string; title: string };
type Answer = { id: string; result: string; note: string; photoIds: string[] };

export function ChecklistForm({
  jobNumber,
  title,
  field,
  items,
  photoKind,
}: {
  jobNumber: string;
  title: string;
  field: "inspection" | "qc";
  items: readonly Item[];
  photoKind: "inspection" | "qc";
}) {
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tech/jobs/${jobNumber}/work`)
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setLoadError(body.error || "Could not load this checklist");
          return;
        }
        setAnswers(body.record?.[field] ?? []);
      })
      .catch(() => {
        if (!cancelled) setLoadError("Could not load this checklist");
      });
    return () => {
      cancelled = true;
    };
  }, [jobNumber, field]);

  function update(id: string, patch: Partial<Answer>) {
    setAnswers((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function save() {
    const response = await fetch(`/api/tech/jobs/${jobNumber}/work`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: answers }),
    });
    setMessage(response.ok ? "Saved on this job." : "Could not save.");
    return response.ok;
  }

  async function sendFindings() {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await save();
      if (!saved) return;
      const response = await fetch(`/api/tech/jobs/${jobNumber}/findings`, { method: "POST" });
      const body = await response.json();
      setMessage(response.ok ? "Findings sent to Front Desk as an HCP note. No prices." : body.error || "Could not send.");
    } catch {
      setMessage("Could not send.");
    } finally {
      setBusy(false);
    }
  }

  async function saveOnly() {
    if (busy) return;
    setBusy(true);
    try {
      await save();
    } catch {
      setMessage("Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function addPhoto(itemId: string, file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    const form = new FormData();
    form.set("file", file);
    form.set("kind", photoKind);
    form.set("itemId", itemId);
    try {
      const response = await fetch(`/api/tech/jobs/${jobNumber}/photos`, { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) {
        setMessage(body.error || "Photo failed");
        return;
      }
      update(itemId, {
        photoIds: [...(answers.find((row) => row.id === itemId)?.photoIds ?? []), body.photo.id],
      });
      setMessage("Photo saved.");
    } catch {
      setMessage("Photo failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <TechShell title={title}>
      <p className="text-sm text-muted">Techs record findings only. Front Desk builds the estimate. No prices.</p>
      {loadError ? <p className="text-sm text-danger">{loadError}</p> : null}
      {items.map((item) => {
        const answer = answers.find((row) => row.id === item.id);
        return (
          <section key={item.id} className="grid gap-2 rounded-xl border border-border bg-surface p-3">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold">{item.title}</h2>
              <Link
                href={`/tech/sops/${sopIdForChecklistItem(field === "qc" ? "qc" : "inspection", item.id)}?item=${encodeURIComponent(item.title)}`}
                className="flex size-11 items-center justify-center rounded-md border border-border text-sm font-semibold"
                aria-label={`Open SOP for ${item.title}`}
              >
                ?
              </Link>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["pass", "fail", "na"] as const).map((result) => (
                <button
                  key={result}
                  type="button"
                  onClick={() => update(item.id, { result })}
                  className={`h-11 rounded-md border text-sm font-semibold ${
                    answer?.result === result ? "border-accent text-accent" : "border-border"
                  }`}
                >
                  {result === "na" ? "N/A" : result === "pass" ? "Pass" : "Fail"}
                </button>
              ))}
            </div>
            <input
              value={answer?.note ?? ""}
              onChange={(event) => update(item.id, { note: event.target.value })}
              placeholder="Finding note"
              className="h-11 rounded-md border border-border bg-surface-2 px-3"
            />
            <label className="text-sm text-muted">
              Photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="tech-file mt-1 block w-full text-sm"
                onChange={(event) => void addPhoto(item.id, event.target.files?.[0])}
              />
            </label>
            {answer?.photoIds.length ? <p className="text-xs text-muted">{answer.photoIds.length} photo saved</p> : null}
          </section>
        );
      })}
      <button type="button" disabled={busy} onClick={() => void saveOnly()} className="h-12 rounded-md border border-border font-semibold disabled:opacity-50">
        Save checklist
      </button>
      <button type="button" disabled={busy} onClick={() => void sendFindings()} className="h-12 rounded-md bg-accent font-semibold text-accent-ink disabled:opacity-50">
        Send findings to Front Desk
      </button>
      {message ? <p className="text-sm text-muted">{message}</p> : null}
    </TechShell>
  );
}
