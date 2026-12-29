"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { TechShell } from "@/components/tech/tech-shell";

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
  }, [jobNumber]);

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
        <p className="mt-2 text-xs text-muted">{job.status}</p>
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
      </div>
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
