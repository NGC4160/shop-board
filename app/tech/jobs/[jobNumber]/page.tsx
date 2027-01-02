"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { TechShell } from "@/components/tech/tech-shell";
import {
  cartScopeUrl,
  TECH_JOB_STATUSES,
  formatLaborClock,
  type ClockSession,
  type TechPhotoMeta,
} from "@/lib/tech/phase2";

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

type WorkState = {
  record?: {
    curtisEquipped: boolean | null;
    oemLithium: boolean;
    status: string;
    clock: ClockSession[];
    photos: TechPhotoMeta[];
  };
  laborMinutes?: number;
  otherClock?: { jobNumber: string } | null;
  pickupBlock?: string | null;
};

function savedPhotos(photos: TechPhotoMeta[] | undefined, kind: string) {
  return (photos ?? []).filter((photo) => photo.kind === kind);
}

export default function TechJobPage() {
  const params = useParams<{ jobNumber: string }>();
  const jobNumber = params.jobNumber;
  const [job, setJob] = useState<JobDetail | null>(null);
  const [parts, setParts] = useState<PartEta[]>([]);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [personId, setPersonId] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [work, setWork] = useState<WorkState | null>(null);

  const clockedOn = Boolean(
    personId && work?.record?.clock.some((session) => session.personId === personId && session.endedAt == null),
  );

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => setPersonId(body.person?.id ?? ""))
      .catch(() => undefined);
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
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setError(body.error || "Could not load job time");
          return;
        }
        setWork(body);
        setNow(Date.now());
      })
      .catch(() => setError("Could not load job time"));
  }, [jobNumber]);

  useEffect(() => {
    if (!clockedOn) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [clockedOn]);

  const laborLabel = formatLaborClock(work?.record?.clock ?? [], now);

  async function postWork(payload: Record<string, unknown>, savedMessage = "Saved.") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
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
      setNow(Date.now());
      setMessage(savedMessage);
    } catch {
      setMessage("Could not update job");
    } finally {
      setBusy(false);
    }
  }

  async function uploadPhoto(kind: string, file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("kind", kind);
      const response = await fetch(`/api/tech/jobs/${jobNumber}/photos`, { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) {
        setMessage(body.error || "Photo failed");
        return;
      }
      const refreshed = await fetch(`/api/tech/jobs/${jobNumber}/work`);
      const next = await refreshed.json();
      if (refreshed.ok) setWork(next);
      setMessage("Photo saved to the job.");
    } catch {
      setMessage("Photo failed");
    } finally {
      setBusy(false);
    }
  }

  async function saveNote(event: FormEvent) {
    event.preventDefault();
    if (busy || !note.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/tech/jobs/${jobNumber}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note }),
      });
      setMessage(response.ok ? "Note saved to the HCP job." : "Could not save note.");
      if (response.ok) setNote("");
    } catch {
      setMessage("Could not save note.");
    } finally {
      setBusy(false);
    }
  }

  if (!job) {
    return (
      <TechShell title="Job">
        <p className="text-muted">{error || "Loading job…"}</p>
      </TechShell>
    );
  }

  const beforeScans = savedPhotos(work?.record?.photos, "curtis-before");
  const afterScans = savedPhotos(work?.record?.photos, "curtis-after");
  const diagnosticPhotos = savedPhotos(work?.record?.photos, "diagnostic");

  return (
    <TechShell title={`Job ${job.jobNumber}`}>
      <section className="rounded-xl border border-border bg-surface p-4">
        <p className="font-semibold">{job.customerName}</p>
        <p className="text-sm text-muted">{job.cart}</p>
        <p className="mt-2">{job.complaint}</p>
        {job.otherNotes.length > 0 ? (
          <div className="mt-3 grid gap-2">
            <h2 className="font-display text-2xl">Job notes</h2>
            {job.otherNotes.map((noteText) => (
              <p key={noteText} className="text-sm">
                {noteText}
              </p>
            ))}
          </div>
        ) : null}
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
        <p className="text-sm font-semibold">{clockedOn ? "Clocked on" : "Clocked off"}</p>
        <p className="text-sm text-muted">Labor {laborLabel}</p>
        {work?.otherClock ? (
          <p className="text-sm text-danger">You are still clocked on to job {work.otherClock.jobNumber}.</p>
        ) : null}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy || clockedOn}
            onClick={() => void postWork({ action: "clock-on" }, "Clocked on.")}
            className="h-12 rounded-md bg-accent font-semibold text-accent-ink disabled:opacity-50"
          >
            Clock on
          </button>
          <button
            type="button"
            disabled={busy || !clockedOn}
            onClick={() => void postWork({ action: "clock-off" }, "Clocked off.")}
            className="h-12 rounded-md border border-border font-semibold disabled:opacity-50"
          >
            Clock off
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {TECH_JOB_STATUSES.map((status) => {
            const pickupBlocked = status === "Ready for Pickup" && Boolean(work?.pickupBlock);
            const current = work?.record?.status === status;
            return (
              <button
                key={status}
                type="button"
                disabled={busy || pickupBlocked}
                aria-pressed={current}
                onClick={() => {
                  if (current) return;
                  void postWork(
                    { status },
                    status === "Ready for Pickup" && clockedOn ? "Ready for Pickup. Clock stopped." : "Saved.",
                  );
                }}
                className={`h-11 rounded-md border text-sm font-semibold disabled:opacity-50 ${
                  current ? "border-accent text-accent" : "border-border"
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>
        {work?.pickupBlock ? <p className="mt-2 text-sm text-muted">{work.pickupBlock}</p> : null}
      </section>
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Curtis controller?</h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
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
            disabled={busy}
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
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={busy}
                className="tech-file mt-1 block w-full"
                onChange={(event) => void uploadPhoto("curtis-before", event.target.files?.[0])}
              />
            </label>
            <SavedPhotoList jobNumber={job.jobNumber} photos={beforeScans} empty="No before scan saved yet." />
            <label className="text-sm">
              After scan (post-test-drive / QC)
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={busy}
                className="tech-file mt-1 block w-full"
                onChange={(event) => void uploadPhoto("curtis-after", event.target.files?.[0])}
              />
            </label>
            <SavedPhotoList jobNumber={job.jobNumber} photos={afterScans} empty="No after scan saved yet." />
          </div>
        ) : null}
        <label className="mt-3 block text-sm">
          Diagnostic photo
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            className="tech-file mt-1 block w-full"
            onChange={(event) => void uploadPhoto("diagnostic", event.target.files?.[0])}
          />
        </label>
        <SavedPhotoList jobNumber={job.jobNumber} photos={diagnosticPhotos} empty="No diagnostic photo saved yet." />
      </section>
      {job.fredNotes.length > 0 ? (
        <section className="tech-fred rounded-xl border p-4">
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
        <p className="mt-2 text-xs text-muted">This app cannot check off boxes in HCP. Answers go back as a job note.</p>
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
          {parts.length === 0 ? <li className="text-sm text-muted">No parts on the parts board for this job yet.</li> : null}
        </ul>
      </section>
      <div className="grid grid-cols-2 gap-2">
        <Link href={`/tech/jobs/${job.jobNumber}/battery`} className="flex h-12 items-center justify-center rounded-md bg-accent font-semibold text-accent-ink">
          Battery test
        </Link>
        <Link href={`/tech/parts?job=${job.jobNumber}`} className="flex h-12 items-center justify-center rounded-md border border-border font-semibold">
          Parts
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
        <button type="submit" disabled={busy} className="h-12 rounded-md border border-border font-semibold disabled:opacity-50">
          Save note to HCP
        </button>
        {message ? <p className="text-sm text-muted">{message}</p> : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </form>
    </TechShell>
  );
}

function SavedPhotoList({
  jobNumber,
  photos,
  empty,
}: {
  jobNumber: string;
  photos: TechPhotoMeta[];
  empty: string;
}) {
  if (photos.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="grid grid-cols-3 gap-2">
      {photos.map((photo) => (
        <li key={photo.id}>
          <a
            href={`/api/tech/jobs/${jobNumber}/photos/${photo.id}`}
            target="_blank"
            rel="noreferrer"
            className="flex h-20 items-center justify-center rounded-md border border-border bg-surface-2 px-2 text-center text-xs font-semibold"
          >
            Saved · {photo.personName}
          </a>
        </li>
      ))}
    </ul>
  );
}
