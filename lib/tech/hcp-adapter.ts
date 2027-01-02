import { hcpApiKey, hcpBaseUrl, jobNumberFromHcp, customerNameFromHcp } from "@/lib/hcp";
import { MOCK_JOB_DETAILS, MOCK_JOBS } from "@/lib/tech/mock-data";
import { scrubGateCodes, scrubOfficeBleed } from "@/lib/tech/scrub";

export type TechJobSummary = {
  hcpId: string;
  jobNumber: string;
  customerName: string;
  cart: string;
  complaint: string;
  status: string;
  assignedTo: string[];
  scheduledStart: string | null;
};

export type TechChecklistItem = {
  id: string;
  title: string;
  done: boolean;
};

export type TechJobDetail = TechJobSummary & {
  fredNotes: string[];
  otherNotes: string[];
  checklist: TechChecklistItem[];
  /** Present on mock jobs. Live approval is resolved from the linked estimate. */
  approvedWork?: boolean;
};

export type HcpAdapterResult<T> =
  | { ok: true; mock: boolean; data: T }
  | { ok: false; mock: boolean; error: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function employeeName(value: unknown): string {
  const record = asRecord(value);
  if (!record) return "";
  return [asString(record.first_name), asString(record.last_name)].filter(Boolean).join(" ");
}

function cartFromJob(job: Record<string, unknown>): string {
  const description = asString(job.description);
  if (description) return scrubOfficeBleed(description).slice(0, 120);
  return "";
}

function complaintFromJob(job: Record<string, unknown>): string {
  const notes = asString(job.notes) || asString(job.work_notes) || asString(job.description);
  return scrubOfficeBleed(notes).slice(0, 400);
}

function assignedNames(job: Record<string, unknown>): string[] {
  const assigned = job.assigned_employees;
  if (!Array.isArray(assigned)) return [];
  return assigned.map(employeeName).filter(Boolean);
}

function mapSummary(raw: unknown): TechJobSummary | null {
  const job = asRecord(raw);
  if (!job) return null;
  const jobNumber = jobNumberFromHcp(job);
  if (!jobNumber) return null;
  const schedule = asRecord(job.schedule);
  return {
    hcpId: asString(job.id),
    jobNumber,
    customerName: customerNameFromHcp(job.customer) || "Customer",
    cart: cartFromJob(job),
    complaint: complaintFromJob(job),
    status: asString(job.work_status) || asString(job.status) || "",
    assignedTo: assignedNames(job),
    scheduledStart: schedule ? asString(schedule.scheduled_start) || null : null,
  };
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
  const apiKey = hcpApiKey();
  const url = new URL(`${hcpBaseUrl()}${pathname}`);
  if (search) {
    for (const [key, value] of Object.entries(search)) url.searchParams.set(key, value);
  }
  const response = await fetch(url, { headers: authHeaders(apiKey), cache: "no-store" });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`Housecall Pro ${response.status}`);
  }
  return body;
}

function failed(error: unknown, message: string) {
  console.error(message, error instanceof Error ? error.message : "unknown");
  return { ok: false as const, mock: false, error: message };
}

function shouldUseMock(): boolean {
  return !hcpApiKey() || process.env.TECH_APP_MOCK === "1";
}

export async function listTechJobs(options: {
  hcpName: string;
  admin: boolean;
  shopQueue?: boolean;
}): Promise<HcpAdapterResult<TechJobSummary[]>> {
  if (shouldUseMock()) {
    const jobs = MOCK_JOBS.filter((job) => {
      if (options.admin) return options.shopQueue ? true : job.assignedTo.length > 0;
      if (options.shopQueue) return job.assignedTo.length === 0 || job.assignedTo.includes(options.hcpName);
      return job.assignedTo.includes(options.hcpName);
    });
    return { ok: true, mock: true, data: jobs };
  }

  try {
    const collected: unknown[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const body = asRecord(await hcpGet("/jobs", { page: String(page), page_size: "100" }));
      const jobs = Array.isArray(body?.jobs) ? body.jobs : [];
      collected.push(...jobs);
      if (jobs.length < 100) break;
    }
    const mapped = collected.map(mapSummary).filter((job): job is TechJobSummary => job != null);
    const filtered = mapped.filter((job) => {
      if (options.admin) return options.shopQueue ? true : job.assignedTo.length > 0;
      if (options.shopQueue) return job.assignedTo.includes(options.hcpName) || job.assignedTo.length === 0;
      return job.assignedTo.includes(options.hcpName);
    });
    return { ok: true, mock: false, data: filtered };
  } catch (error) {
    return failed(error, "Could not load jobs from Housecall Pro. Try again in a moment.");
  }
}

function noteAuthor(note: unknown): string {
  const record = asRecord(note);
  if (!record) return "";
  return (
    employeeName(record.employee) ||
    asString(record.author) ||
    asString(record.created_by) ||
    asString(record.name)
  );
}

function noteText(note: unknown): string {
  const record = asRecord(note);
  if (!record) return typeof note === "string" ? note : "";
  return asString(record.content) || asString(record.note) || asString(record.body);
}

export async function getTechJob(jobNumber: string): Promise<HcpAdapterResult<TechJobDetail | null>> {
  if (shouldUseMock()) {
    const detail = MOCK_JOB_DETAILS[jobNumber] ?? null;
    if (!detail) return { ok: true, mock: true, data: null };
    return {
      ok: true,
      mock: true,
      data: {
        ...detail,
        complaint: scrubOfficeBleed(detail.complaint),
        fredNotes: detail.fredNotes.map(scrubOfficeBleed).filter(Boolean),
        otherNotes: detail.otherNotes.map(scrubOfficeBleed).filter(Boolean),
      },
    };
  }

  try {
    const listed = await listTechJobs({ hcpName: "", admin: true, shopQueue: true });
    if (!listed.ok) return listed;
    const summary = listed.data.find((job) => job.jobNumber === jobNumber);
    if (!summary) return { ok: true, mock: false, data: null };

    let notesRaw: unknown[] = [];
    try {
      const notesBody = asRecord(await hcpGet(`/jobs/${summary.hcpId}/notes`));
      notesRaw = Array.isArray(notesBody?.notes) ? notesBody.notes : Array.isArray(notesBody) ? notesBody : [];
    } catch {
      notesRaw = [];
    }

    const fredNotes: string[] = [];
    const otherNotes: string[] = [];
    for (const note of notesRaw) {
      const text = scrubOfficeBleed(noteText(note));
      if (!text) continue;
      if (/fred\s+tomaro/i.test(noteAuthor(note)) || /fred\s+tomaro/i.test(text)) fredNotes.push(text);
      else otherNotes.push(text);
    }

    let checklist: TechChecklistItem[] = [];
    try {
      const checkBody = asRecord(
        await hcpGet("/checklists", { "job_uuids[]": summary.hcpId }),
      );
      const rows = Array.isArray(checkBody?.checklists)
        ? checkBody.checklists
        : Array.isArray(checkBody?.data)
          ? checkBody.data
          : [];
      checklist = rows.flatMap((row, index) => {
        const record = asRecord(row);
        const items = Array.isArray(record?.items) ? record.items : [row];
        return items.map((item, itemIndex) => {
          const entry = asRecord(item);
          return {
            id: asString(entry?.id) || `${index}-${itemIndex}`,
            title: scrubOfficeBleed(asString(entry?.title) || asString(entry?.name) || "Checklist item"),
            done: entry?.done === true || entry?.completed === true,
          };
        });
      });
    } catch {
      checklist = [];
    }

    return {
      ok: true,
      mock: false,
      data: { ...summary, fredNotes, otherNotes, checklist },
    };
  } catch (error) {
    return failed(error, "Could not load this job from Housecall Pro. Try again in a moment.");
  }
}

/** Writes a job attachment only. Never invoices, estimates, or Misc Job Inputs. */
export async function postTechJobAttachment(
  jobNumber: string,
  file: { bytes: Buffer; filename: string; contentType: string },
): Promise<HcpAdapterResult<{ wrote: boolean }>> {
  if (shouldUseMock()) return { ok: true, mock: true, data: { wrote: true } };
  try {
    const job = await getTechJob(jobNumber);
    if (!job.ok || !job.data) return { ok: false, mock: false, error: "Job not found" };
    const apiKey = hcpApiKey();
    const body = new FormData();
    body.set("file", new Blob([new Uint8Array(file.bytes)], { type: file.contentType }), file.filename);
    const headers = authHeaders(apiKey);
    const response = await fetch(`${hcpBaseUrl()}/jobs/${job.data.hcpId}/attachments`, {
      method: "POST",
      headers,
      body,
    });
    if (!response.ok) return failed(new Error(`Housecall Pro ${response.status}`), "Could not add the photo to Housecall Pro. Try again in a moment.");
    return { ok: true, mock: false, data: { wrote: true } };
  } catch (error) {
    return failed(error, "Could not add the photo to Housecall Pro. Try again in a moment.");
  }
}

/** Writes a job note only. Never invoices, estimates, or Misc Job Inputs. */
export async function postTechJobNote(
  jobNumber: string,
  content: string,
): Promise<HcpAdapterResult<{ wrote: boolean }>> {
  const clean = scrubGateCodes(content);
  if (!clean) return { ok: false, mock: shouldUseMock(), error: "There is nothing left to save in this note." };
  if (shouldUseMock()) return { ok: true, mock: true, data: { wrote: true } };

  try {
    const job = await getTechJob(jobNumber);
    if (!job.ok || !job.data) return { ok: false, mock: false, error: "Job not found" };
    const apiKey = hcpApiKey();
    const response = await fetch(`${hcpBaseUrl()}/jobs/${job.data.hcpId}/notes`, {
      method: "POST",
      headers: (() => {
        const headers = authHeaders(apiKey);
        headers.set("Content-Type", "application/json");
        return headers;
      })(),
      body: JSON.stringify({ content: clean }),
    });
    if (!response.ok) return failed(new Error(`Housecall Pro ${response.status}`), "Could not save the note to Housecall Pro. Try again in a moment.");
    return { ok: true, mock: false, data: { wrote: true } };
  } catch (error) {
    return failed(error, "Could not save the note to Housecall Pro. Try again in a moment.");
  }
}
