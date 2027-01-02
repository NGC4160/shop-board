import { hcpApiKey, hcpBaseUrl, pipelineStatusFromJob } from "@/lib/hcp";
import { getTechJob } from "@/lib/tech/hcp-adapter";

/**
 * Job work_status is only needs scheduling / scheduled / in progress / complete.
 * It does not say whether an estimate option was approved, so it is not used here.
 *
 * Reliable path: the job's original_estimate_id / original_estimate_uuids, then
 * each estimate option's approval_status. approved and pro approved count.
 *
 * Fallback, only when the job has no linked estimate: the shop Jobs pipeline
 * stage already synced onto the board. work_status is still ignored.
 */
const APPROVED_OPTION = new Set(["approved", "pro approved"]);

const APPROVED_PIPELINE = new Set([
  "Awaiting Deposit",
  "Need to Order Materials",
  "Waiting on Materials",
  "Scheduled",
  "In Progress",
  "Awaiting Queue",
  "Shop Queue",
  "Awaiting QC",
  "Completed",
  "Awaiting Payment",
  "Awaiting Return Delivery",
  "Customer pick up",
  "Need to Invoice",
  "Invoice Sent",
  "Invoice Paid",
]);

export type ApprovedWork = {
  approved: boolean;
  source: "estimate-option" | "pipeline" | "mock" | "none";
  reason: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function authHeaders(apiKey: string): Headers {
  const headers = new Headers({ Accept: "application/json" });
  const scheme = process.env.HOUSECALL_PRO_AUTH_SCHEME?.trim().toLowerCase();
  headers.set("Authorization", scheme === "bearer" ? `Bearer ${apiKey}` : `Token ${apiKey}`);
  const companyId = process.env.HOUSECALL_PRO_COMPANY_ID?.trim();
  if (companyId) headers.set("X-Company-Id", companyId);
  return headers;
}

async function hcpGet(pathname: string): Promise<unknown> {
  const response = await fetch(`${hcpBaseUrl()}${pathname}`, {
    headers: authHeaders(hcpApiKey()),
    cache: "no-store",
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Housecall Pro ${response.status}`);
  return body;
}

export function estimateIdsFromJob(job: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  const single = asString(job.original_estimate_id);
  if (single) ids.add(single);
  const many = job.original_estimate_uuids;
  if (Array.isArray(many)) {
    for (const value of many) {
      const id = asString(value);
      if (id) ids.add(id);
    }
  }
  return [...ids];
}

export function optionsIncludeApproval(estimate: unknown): boolean {
  const record = asRecord(estimate);
  const options = Array.isArray(record?.options) ? record.options : [];
  return options.some((option) => {
    const row = asRecord(option);
    return APPROVED_OPTION.has(asString(row?.approval_status).toLowerCase());
  });
}

export function pipelineMeansApproved(status: string | null): boolean {
  return Boolean(status && APPROVED_PIPELINE.has(status));
}

export async function resolveApprovedWork(jobNumber: string): Promise<ApprovedWork> {
  const job = await getTechJob(jobNumber);
  if (!job.ok || !job.data) {
    return { approved: false, source: "none", reason: "Job not found" };
  }
  if (job.mock) {
    const approved = job.data.approvedWork === true;
    return {
      approved,
      source: "mock",
      reason: approved
        ? "This sample job has approved work."
        : "This job has no approved work. Send findings to Front Desk.",
    };
  }

  try {
    const raw = asRecord(await hcpGet(`/jobs/${job.data.hcpId}`));
    if (!raw) {
      return { approved: false, source: "none", reason: "Could not read the HCP job." };
    }
    const estimateIds = estimateIdsFromJob(raw);
    if (estimateIds.length > 0) {
      for (const estimateId of estimateIds) {
        const estimate = await hcpGet(`/estimates/${estimateId}`);
        if (optionsIncludeApproval(estimate)) {
          return {
            approved: true,
            source: "estimate-option",
            reason: "An estimate option on this job is approved.",
          };
        }
      }
      return {
        approved: false,
        source: "estimate-option",
        reason: "No estimate option on this job is approved. Send findings to Front Desk.",
      };
    }
    const pipeline = pipelineStatusFromJob(raw);
    if (pipelineMeansApproved(pipeline)) {
      return {
        approved: true,
        source: "pipeline",
        reason: "No linked estimate. The shop pipeline stage is past approval.",
      };
    }
    return {
      approved: false,
      source: pipeline ? "pipeline" : "none",
      reason: "This job has no approved estimate or option. Send findings to Front Desk.",
    };
  } catch {
    return {
      approved: false,
      source: "none",
      reason: "Could not confirm approved work. Send findings to Front Desk.",
    };
  }
}
