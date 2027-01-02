import {
  customerNameFromHcp,
  hcpApiKey,
  hcpBaseUrl,
  isOpenHcpWorkStatus,
  jobNumberFromHcp,
} from "@/lib/hcp";
import { listTechJobs, type TechJobSummary } from "@/lib/tech/hcp-adapter";

export type ManagerJobSummary = {
  jobNumber: string;
  customerName: string;
  cart: string;
  complaint: string;
  status: string;
  assignedTo: string[];
};

export type ManagerEstimateSummary = {
  estimateNumber: string;
  customerName: string;
  status: string;
  optionNames: string[];
};

export type ManagerReadResult<T> =
  | { ok: true; mock: boolean; data: T }
  | { ok: false; mock: boolean; error: string };

export const MOCK_ESTIMATES: ManagerEstimateSummary[] = [
  {
    estimateNumber: "3258",
    customerName: "SAMPLE Rivera",
    status: "Awaiting Approval",
    optionNames: ["Lead-acid pack", "Lithium conversion"],
  },
  {
    estimateNumber: "3261",
    customerName: "SAMPLE Chen",
    status: "Awaiting Estimate",
    optionNames: ["No-crank diagnosis"],
  },
];

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function shouldUseMock(): boolean {
  return !hcpApiKey() || process.env.TECH_APP_MOCK === "1";
}

function authHeaders(apiKey: string): Headers {
  const headers = new Headers({ Accept: "application/json" });
  const scheme = process.env.HOUSECALL_PRO_AUTH_SCHEME?.trim().toLowerCase();
  headers.set("Authorization", scheme === "bearer" ? `Bearer ${apiKey}` : `Token ${apiKey}`);
  const companyId = process.env.HOUSECALL_PRO_COMPANY_ID?.trim();
  if (companyId) headers.set("X-Company-Id", companyId);
  return headers;
}

async function hcpGet(pathname: string, search?: Record<string, string>): Promise<unknown> {
  const url = new URL(`${hcpBaseUrl()}${pathname}`);
  if (search) {
    for (const [key, value] of Object.entries(search)) url.searchParams.set(key, value);
  }
  const response = await fetch(url, { headers: authHeaders(hcpApiKey()), cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Housecall Pro ${response.status}`);
  return body;
}

function toManagerJob(job: TechJobSummary): ManagerJobSummary {
  return {
    jobNumber: job.jobNumber,
    customerName: job.customerName,
    cart: job.cart,
    complaint: job.complaint,
    status: job.status,
    assignedTo: job.assignedTo,
  };
}

/** Open jobs from the same HCP adapter the tech app uses. Reads only. */
export async function listManagerJobs(): Promise<ManagerReadResult<ManagerJobSummary[]>> {
  const result = await listTechJobs({ hcpName: "", admin: true, shopQueue: true });
  if (!result.ok) return result;
  const open = result.data.filter((job) => isOpenHcpWorkStatus(job.status)).map(toManagerJob);
  return { ok: true, mock: result.mock, data: open };
}

function estimateNumberFromHcp(estimate: Record<string, unknown>): string {
  return (
    asString(estimate.estimate_number) ||
    asString(estimate.invoice_number) ||
    jobNumberFromHcp(estimate)
  );
}

function optionNames(estimate: Record<string, unknown>): string[] {
  const options = Array.isArray(estimate.options) ? estimate.options : [];
  return options
    .map((option) => {
      const row = asRecord(option);
      return asString(row?.name) || asString(row?.option_name);
    })
    .filter(Boolean)
    .slice(0, 8);
}

function mapEstimate(raw: unknown): ManagerEstimateSummary | null {
  const estimate = asRecord(raw);
  if (!estimate) return null;
  const estimateNumber = estimateNumberFromHcp(estimate);
  if (!estimateNumber) return null;
  const status = asString(estimate.work_status) || asString(estimate.status) || "";
  if (status && !isOpenHcpWorkStatus(status)) return null;
  return {
    estimateNumber,
    customerName: customerNameFromHcp(estimate.customer) || "Customer",
    status,
    optionNames: optionNames(estimate),
  };
}

/** Open estimates. Reads only. Prices are never mapped. */
export async function listManagerEstimates(): Promise<ManagerReadResult<ManagerEstimateSummary[]>> {
  if (shouldUseMock()) return { ok: true, mock: true, data: MOCK_ESTIMATES };
  try {
    const collected: unknown[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const body = asRecord(await hcpGet("/estimates", { page: String(page), page_size: "100" }));
      const estimates = Array.isArray(body?.estimates) ? body.estimates : [];
      collected.push(...estimates);
      if (estimates.length < 100) break;
    }
    return {
      ok: true,
      mock: false,
      data: collected.map(mapEstimate).filter((row): row is ManagerEstimateSummary => row != null),
    };
  } catch (error) {
    console.error("HCP estimates failed", error instanceof Error ? error.message : "unknown");
    return {
      ok: false,
      mock: false,
      error: "Could not load estimates from Housecall Pro. Try again in a moment.",
    };
  }
}
