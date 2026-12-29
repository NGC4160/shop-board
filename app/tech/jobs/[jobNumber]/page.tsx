"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { TechShell } from "@/components/tech/tech-shell";
import { cartScopeUrl, TECH_JOB_STATUSES, formatLaborHours } from "@/lib/tech/phase2";

type JobDetail = {
  jobNumber: string;
  customerName: string;
  cart: string;
  complaint: string;
  status: string;
  fredNotes: string[];
  otherNotes: string[];
  checklist: { id: string; title: string; done: boolean }[];
};

type PartEta = {
  id: string;
  partDescription: string;
  status: string;
  expectedDate: string;
};

export default function TechJobPage() {
  const params = useParams<{ jobNumber: string }>();
  const jobNumber = params.jobNumber;
  const [job, setJob] = useState<JobDetail | null>(null);
  const [parts, setParts] = useState<PartEta[]>([]);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [work, setWork] = useState<{
    record?: {
      curtisEquipped: boolean | null;
      oemLithium: boolean;
      status: string;
      photos: { id: string; kind: string }[];
    };
    laborMinutes?: number;
    otherClock?: { jobNumber: string } | null;
    pickupBlock?: string | null;
  } | null>(null);

  useEffect(() => {
    void fetch(`/api/tech/jobs/${jobNumber}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setError(body.error || "Could not load job");
          return;
        }
        setJob(body.data ?? null);
        setParts(body.parts ?? []);
      })
      .catch(() => setError("Could not load job"));
    void fetch(`/api/tech/jobs/${jobNumber}/work`)
      .then((response) => response.json())
      .then((body) => setWork(body));
  }, [jobNumber]);

  async function postWork(payload: Record<string, unknown>) {
    const response = await fetch(`/api/tech/jobs/${jobNumber}/work`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    if (!response.ok) {
      setMessage(body.error || "Could not update job");
      return;
    }
    setWork((current) => ({ ...current, ...body }));
    setMessage("Saved.");
  }

  async function uploadPhoto(kind: string, file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    const response = await fetch(`/api/tech/jobs/${jobNumber}/photos`, { method: "POST", body: form });
    const body = await response.json();
    setMessage(response.ok ? "Photo saved to the job." : body.error || "Photo failed");
    if (response.ok) {
      const refreshed = await fetch(`/api/tech/jobs/${jobNumber}/work`).then((item) => item.json());
      setWork(refreshed);
    }
  }

  async function saveNote(event: FormEvent) {
    event.preventDefault();
    const response = await fetch(`/api/tech/jobs/${jobNumber}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note }),
    });
    setMessage(response.ok ? "Note saved to the HCP job." : "Could not save note.");
    if (response.ok) setNote("");
  }

  if (!job) {
    return (
      <TechShell title="Job">
        <p className="text-muted">{error || "Loading job…"}</p>
      </TechShell>
    );
  }

  return (
    <TechShell title={`Job ${job.jobNumber}`}>
      <section className="rounded-xl border border-border bg-surface p-4">
        <p className="font-semibold">{job.customerName}</p>
        <p className="text-sm text-muted">{job.cart}</p>
        <p className="mt-2">{job.complaint}</p>
        <p className="mt-2 text-xs text-muted">HCP status: {job.status}</p>
        {work?.record?.status ? <p className="text-xs text-accent">Tech status: {work.record.status}</p> : null}
        {work?.record?.oemLithium ? (
          <p className="mt-2 text-sm text-accent">
            Club Car factory OEM lithium: mechanical and maintenance only. No electrical work. Refer to a Club Car dealer.
          </p>
        ) : null}
      </section>
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Time and status</h2>
        <p className="text-sm text-muted">Labor {formatLaborHours(work?.laborMinutes ?? 0)}</p>
        {work?.otherClock ? (
          <p className="text-sm text-danger">You are still clocked on to job {work.otherClock.jobNumber}.</p>
        ) : null}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => void postWork({ action: "clock-on" })} className="h-12 rounded-md bg-accent font-semibold text-accent-ink">
            Clock on
          </button>
          <button type="button" onClick={() => void postWork({ action: "clock-off" })} className="h-12 rounded-md border border-border font-semibold">
            Clock off
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {TECH_JOB_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => void postWork({ status })}
              className={`h-11 rounded-md border text-sm font-semibold ${
                work?.record?.status === status ? "border-accent text-accent" : "border-border"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
        {work?.pickupBlock ? <p className="mt-2 text-sm text-muted">{work.pickupBlock}</p> : null}
      </section>
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Curtis controller?</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void postWork({ curtisEquipped: true })}
            aria-pressed={work?.record?.curtisEquipped === true}
            className={`h-11 rounded-md border font-semibold ${
              work?.record?.curtisEquipped === true ? "border-accent text-accent" : "border-border"
            }`}
          >
            Yes
          </button>
          <button
            type="button"
            onClick={() => void postWork({ curtisEquipped: false })}
            aria-pressed={work?.record?.curtisEquipped === false}
            className={`h-11 rounded-md border font-semibold ${
              work?.record?.curtisEquipped === false ? "border-accent text-accent" : "border-border"
            }`}
          >
            No
          </button>
        </div>
        {work?.record?.curtisEquipped ? (
          <div className="mt-3 grid gap-2">
            <label className="text-sm">
              Before scan (intake / 7-point)
              <input type="file" accept="image/*" capture="environment" className="mt-1 block w-full" onChange={(event) => void uploadPhoto("curtis-before", event.target.files?.[0])} />
            </label>
            <label className="text-sm">
              After scan (post-test-drive / QC)
              <input type="file" accept="image/*" capture="environment" className="mt-1 block w-full" onChange={(event) => void uploadPhoto("curtis-after", event.target.files?.[0])} />
            </label>
          </div>
        ) : null}
        <label className="mt-3 block text-sm">
          Diagnostic photo
          <input type="file" accept="image/*" capture="environment" className="mt-1 block w-full" onChange={(event) => void uploadPhoto("diagnostic", event.target.files?.[0])} />
        </label>
      </section>
      {job.fredNotes.length > 0 ? (
        <section className="rounded-xl border border-accent/40 bg-chip-sand p-4 text-chip-sand-fg">
          <h2 className="font-display text-2xl">Fred Tomaro</h2>
          {job.fredNotes.map((noteText) => (
            <p key={noteText} className="mt-2 text-sm">
              {noteText}
            </p>
          ))}
        </section>
      ) : null}
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Checklist</h2>
        <ul className="mt-2 grid gap-2">
          {job.checklist.map((item) => (
            <li key={item.id} className="rounded-md border border-border px-3 py-2 text-sm">
              {item.done ? "Done · " : ""}
              {item.title}
            </li>
          ))}
          {job.checklist.length === 0 ? <li className="text-sm text-muted">No checklist on this job.</li> : null}
        </ul>
        <p className="mt-2 text-xs text-muted">HCP does not let this app tick native boxes. Answers go back as a job note.</p>
      </section>
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Parts ETAs</h2>
        <ul className="mt-2 grid gap-2">
          {parts.map((part) => (
            <li key={part.id} className="text-sm">
              {part.partDescription} · {part.status}
              {part.expectedDate ? ` · ${part.expectedDate}` : ""}
            </li>
          ))}
          {parts.length === 0 ? <li className="text-sm text-muted">No board lines for this job yet.</li> : null}
        </ul>
      </section>
      <div className="grid grid-cols-2 gap-2">
        <Link href={`/tech/jobs/${job.jobNumber}/battery`} className="flex h-12 items-center justify-center rounded-md bg-accent font-semibold text-accent-ink">
          Battery test
        </Link>
        <Link href={`/tech/parts?job=${job.jobNumber}`} className="flex h-12 items-center justify-center rounded-md border border-border font-semibold">
          Request part
        </Link>
        <Link href={`/tech/jobs/${job.jobNumber}/inspect`} className="flex h-12 items-center justify-center rounded-md border border-border font-semibold">
          7-Point
        </Link>
        <Link href={`/tech/jobs/${job.jobNumber}/qc`} className="flex h-12 items-center justify-center rounded-md border border-border font-semibold">
          QC
        </Link>
      </div>
      <a
        href={cartScopeUrl(job.customerName, job.jobNumber)}
        className="flex h-12 items-center justify-center rounded-md border border-border font-semibold"
        target="_blank"
        rel="noreferrer"
      >
        Open in CartScope
      </a>
      <form onSubmit={(event) => void saveNote(event)} className="grid gap-2">
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="min-h-24 rounded-md border border-border bg-surface p-3"
          placeholder="Work note for this HCP job"
        />
        <button type="submit" className="h-12 rounded-md border border-border font-semibold">
          Save note to HCP
        </button>
        {message ? <p className="text-sm text-muted">{message}</p> : null}
      </form>
    </TechShell>
  );
}
