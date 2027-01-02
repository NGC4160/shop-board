"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { TechShell } from "@/components/tech/tech-shell";

type Job = {
  jobNumber: string;
  customerName: string;
  cart: string;
  complaint: string;
  status: string;
  assignedTo: string[];
};

export default function TechJobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [mock, setMock] = useState(false);
  const [queue, setQueue] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tech/jobs${queue ? "?queue=1" : ""}`)
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setError(body.error || "Could not load jobs");
          setJobs([]);
          return;
        }
        setJobs(body.data ?? []);
        setMock(Boolean(body.mock));
      })
      .catch(() => {
        if (!cancelled) setError("Could not load jobs");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queue]);

  return (
    <TechShell title="My jobs today">
      <Link
        href="/stock"
        className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-[#182b6d] px-4 py-3 text-white"
      >
        <span>
          <span className="block text-lg font-semibold">NGC Inventory</span>
          <span className="block text-sm text-white/80">Find, receive, and use parts</span>
        </span>
        <ChevronRight className="size-6 shrink-0" aria-hidden />
      </Link>
      {mock ? <p className="text-sm text-accent">Showing sample jobs. Housecall Pro is not connected.</p> : null}
      <label className="flex h-11 items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={queue}
          onChange={(event) => {
            setLoading(true);
            setError("");
            setQueue(event.target.checked);
          }}
        />
        Include shop queue
      </label>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {loading ? <p className="text-sm text-muted">Loading jobs…</p> : null}
      <div className="grid gap-3">
        {jobs.map((job) => (
          <Link
            key={job.jobNumber}
            href={`/tech/jobs/${job.jobNumber}`}
            className="rounded-xl border border-border bg-surface p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-2xl">#{job.jobNumber}</p>
              <span className="text-xs text-muted">{job.status}</span>
            </div>
            <p className="mt-1 font-semibold">{job.customerName}</p>
            <p className="text-sm text-muted">{job.cart || "Cart not listed"}</p>
            <p className="mt-2 text-sm">{job.complaint || "No complaint on the job."}</p>
          </Link>
        ))}
        {jobs.length === 0 && !error && !loading ? <p className="text-sm text-muted">No assigned jobs right now.</p> : null}
      </div>
    </TechShell>
  );
}
