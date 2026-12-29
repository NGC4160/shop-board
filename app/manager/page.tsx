"use client";

import { useEffect, useState } from "react";
import { GuardrailBanner } from "@/components/manager/guardrail-note";
import { ManagerShell } from "@/components/manager/manager-shell";
import { NewThreadForm } from "@/components/manager/new-thread-form";
import { ThreadList } from "@/components/manager/thread-list";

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
      .catch(() => setError("Could not load Housecall Pro reads"));
  }, []);

  return (
    <ManagerShell title="Open work" area="manager">
      <GuardrailBanner />
      {mock ? <p className="text-sm text-accent">Showing mock HCP jobs and estimates until HCP_API_KEY is set.</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <section className="grid gap-3">
        <h2 className="font-display text-2xl">Open jobs</h2>
        {jobs.map((job) => (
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
      </section>
      <section className="grid gap-3">
        <h2 className="font-display text-2xl">Open estimates</h2>
        {estimates.map((estimate) => (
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
      </section>
      <NewThreadForm area="manager" />
      <section className="grid gap-3">
        <h2 className="font-display text-2xl">Threads</h2>
        <ThreadList area="manager" />
      </section>
    </ManagerShell>
  );
}
