"use client";

import { useEffect, useState } from "react";
import { GuardrailBanner } from "@/components/manager/guardrail-note";
import { ManagerShell } from "@/components/manager/manager-shell";
import { NewThreadForm } from "@/components/manager/new-thread-form";
import { ThreadList } from "@/components/manager/thread-list";

const LIST_LIMIT = 40;

type Job = {
  jobNumber: string;
  customerName: string;
  cart: string;
  complaint: string;
  status: string;
};

type Estimate = {
  estimateNumber: string;
  customerName: string;
  status: string;
  optionNames: string[];
};

export default function ManagerHomePage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [mock, setMock] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    void Promise.all([fetch("/api/manager/jobs"), fetch("/api/manager/estimates")])
      .then(async ([jobsResponse, estimatesResponse]) => {
        const jobsBody = await jobsResponse.json();
        const estimatesBody = await estimatesResponse.json();
        if (!jobsResponse.ok) setError(jobsBody.error || "Could not load jobs");
        if (!estimatesResponse.ok) setError(estimatesBody.error || "Could not load estimates");
        setJobs(jobsBody.data ?? []);
        setEstimates(estimatesBody.data ?? []);
        setMock(Boolean(jobsBody.mock || estimatesBody.mock));
      })
      .catch(() => setError("Could not load jobs and estimates"))
      .finally(() => setLoading(false));
  }, []);

  const needle = query.trim().toLowerCase();
  const visibleJobs = jobs
    .filter((job) =>
      !needle ||
      job.jobNumber.includes(needle) ||
      job.customerName.toLowerCase().includes(needle) ||
      job.status.toLowerCase().includes(needle),
    )
    .slice(0, LIST_LIMIT);
  const visibleEstimates = estimates
    .filter((estimate) =>
      !needle ||
      estimate.estimateNumber.includes(needle) ||
      estimate.customerName.toLowerCase().includes(needle) ||
      estimate.status.toLowerCase().includes(needle),
    )
    .slice(0, LIST_LIMIT);

  return (
    <ManagerShell title="Open work" area="manager">
      <GuardrailBanner />
      {mock ? <p className="text-sm text-accent">Showing sample jobs and estimates. Housecall Pro is not connected.</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <label className="text-sm text-muted" htmlFor="hcp-search">
        Search jobs and estimates
      </label>
      <input
        id="hcp-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="HCP number or customer"
        className="h-12 rounded-md border px-3"
      />
      {loading ? <p className="text-sm text-muted">Loading jobs and estimates…</p> : null}
      <section className="grid gap-3">
        <h2 className="font-display text-2xl">Open jobs</h2>
        {visibleJobs.map((job) => (
          <article key={job.jobNumber} className="rounded-xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-2xl">#{job.jobNumber}</p>
              <span className="text-xs text-muted">{job.status}</span>
            </div>
            <p className="mt-1 font-semibold">{job.customerName}</p>
            <p className="text-sm text-muted">{job.cart || "Cart not listed"}</p>
            <p className="mt-2 text-sm">{job.complaint || "No complaint on the job."}</p>
          </article>
        ))}
        {!loading && visibleJobs.length === 0 ? <p className="text-sm text-muted">No open jobs match.</p> : null}
        {jobs.length > visibleJobs.length ? (
          <p className="text-sm text-muted">Showing {visibleJobs.length} of {jobs.length} open jobs. Search to narrow the list.</p>
        ) : null}
      </section>
      <section className="grid gap-3">
        <h2 className="font-display text-2xl">Open estimates</h2>
        {visibleEstimates.map((estimate) => (
          <article key={estimate.estimateNumber} className="rounded-xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-display text-2xl">#{estimate.estimateNumber}</p>
              <span className="text-xs text-muted">{estimate.status}</span>
            </div>
            <p className="mt-1 font-semibold">{estimate.customerName}</p>
            <p className="mt-2 text-sm text-muted">
              {estimate.optionNames.length > 0 ? estimate.optionNames.join(" · ") : "No option names on file"}
            </p>
          </article>
        ))}
        {!loading && visibleEstimates.length === 0 ? <p className="text-sm text-muted">No open estimates match.</p> : null}
        {estimates.length > visibleEstimates.length ? (
          <p className="text-sm text-muted">
            Showing {visibleEstimates.length} of {estimates.length} open estimates. Search to narrow the list.
          </p>
        ) : null}
      </section>
      <NewThreadForm area="manager" />
      <section className="grid gap-3">
        <h2 className="font-display text-2xl">Threads</h2>
        <ThreadList area="manager" />
      </section>
    </ManagerShell>
  );
}
