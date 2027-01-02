import { canSeeJob, requirePerson } from "@/lib/tech/request-auth";
import { getTechJob, postTechJobNote } from "@/lib/tech/hcp-adapter";
import { partsWriteToken } from "@/lib/parts-auth";
import { upsertPartLine } from "@/lib/parts";
import { emptySharedPartsDocument, replacePartsLines } from "@/lib/parts-board";
import { READ_ONLY_MESSAGE, readOnlyGuard } from "@/lib/storage-mode";
import { enqueuePartsMutation, readSharedParts, writeSharedParts } from "@/lib/parts-board-backend";
import { loadTechStock } from "@/lib/tech/inventory";
import { resolveApprovedWork } from "@/lib/tech/approved-work";
import {
  formatPullNote,
  matchStock,
  PULLED_FROM_STOCK_STATUS,
  pullBoardNote,
  REQUESTED_STATUS,
} from "@/lib/tech/parts-actions";

export const dynamic = "force-dynamic";

type PartLineWrite = {
  id: string;
  destinationType: "Customer";
  destinationName: string;
  customerName: string;
  jobNumber: string;
  partDescription: string;
  status: string;
  note: string;
};

/** The parts board API speaks to other programs. People get a plain message. */
function boardFailed(status: number, detail: unknown) {
  console.error("Tech parts board write failed", detail);
  const error = detail === READ_ONLY_MESSAGE ? READ_ONLY_MESSAGE : "Could not add this to the parts board. Try again, or tell the front desk.";
  return { ok: false as const, status, error };
}

async function writeBoardLine(request: Request, line: PartLineWrite) {
  const token = partsWriteToken();
  if (!token && process.env.VERCEL === "1") return boardFailed(503, "PARTS_WRITE_TOKEN is not configured");
  if (!token) {
    const wrote = await enqueuePartsMutation(async () => {
      const current = (await readSharedParts()) ?? emptySharedPartsDocument();
      const result = upsertPartLine(current.parts, line);
      if (!result.ok) return { ok: false as const, error: result.error };
      await writeSharedParts(replacePartsLines(current, result.parts, Date.now()));
      return { ok: true as const, upserted: result.line };
    });
    if (!wrote.ok) return boardFailed(400, wrote.error);
    return { ok: true as const, upserted: wrote.upserted };
  }

  const origin = new URL(request.url).origin;
  const response = await fetch(`${origin}/api/parts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(line),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    return boardFailed(response.status, result?.error || `Parts board ${response.status}`);
  }
  return { ok: true as const, upserted: result?.upserted ?? null };
}

async function loadAssignedJob(request: Request, jobNumber: string) {
  const person = await requirePerson(request);
  if (person instanceof Response) return { error: person };
  if (!jobNumber) {
    return { error: Response.json({ ok: false, error: "Job number is required" }, { status: 400 }) };
  }
  const job = await getTechJob(jobNumber);
  if (!job.ok || !job.data) {
    return { error: Response.json({ ok: false, error: "Job not found" }, { status: 404 }) };
  }
  if (!canSeeJob(person, job.data.assignedTo) && job.data.assignedTo.length > 0) {
    return { error: Response.json({ ok: false, error: "Not assigned to you" }, { status: 403 }) };
  }
  return { person, job: job.data };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jobNumber = url.searchParams.get("jobNumber")?.trim() ?? "";
  const partDescription = url.searchParams.get("part")?.trim() ?? "";
  const loaded = await loadAssignedJob(request, jobNumber);
  if ("error" in loaded) return loaded.error;

  const stock = await loadTechStock();
  const match = partDescription ? matchStock(stock.items, partDescription) : null;
  const approval = await resolveApprovedWork(jobNumber);
  const ambiguous = Boolean(match?.ambiguous);
  const onHand = Boolean(match && match.stocked && !ambiguous && match.qtyOnHand > 0);
  const canPull = onHand && approval.approved;
  const needsOrder = Boolean(match && !ambiguous && !onHand);
  return Response.json({
    ok: true,
    mock: stock.mock,
    approvedWork: approval.approved,
    approvalReason: approval.reason,
    approvalSource: approval.source,
    findingsPath: `/tech/jobs/${jobNumber}/inspect`,
    stock: match,
    ambiguous,
    onHand,
    canPull,
    pullBlockedReason: onHand && !approval.approved ? approval.reason : "",
    canOrder: needsOrder && approval.approved,
    showFindings: needsOrder && !approval.approved,
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { action?: string; jobNumber?: string; partDescription?: string; quantity?: number; note?: string }
    | null;
  const jobNumber = body?.jobNumber?.trim() ?? "";
  const partDescription = body?.partDescription?.trim() ?? "";
  const action = body?.action?.trim() ?? "";
  if (!jobNumber || !partDescription) {
    return Response.json({ ok: false, error: "Job number and part are required" }, { status: 400 });
  }
  if (action !== "pull" && action !== "order") {
    return Response.json({ ok: false, error: "Choose Pull from stock or Needs ordering" }, { status: 400 });
  }

  const loaded = await loadAssignedJob(request, jobNumber);
  if ("error" in loaded) return loaded.error;
  const { person, job } = loaded;
  // Stop before any Housecall Pro note is posted for a line that cannot be saved.
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;

  const qty = typeof body?.quantity === "number" && body.quantity > 0 ? Math.floor(body.quantity) : 1;
  const stock = await loadTechStock();
  const match = matchStock(stock.items, partDescription);
  const findingsPath = `/tech/jobs/${jobNumber}/inspect`;

  if (action === "pull") {
    if (match.ambiguous) {
      return Response.json({ ok: false, error: "Pick the exact part from the list." }, { status: 400 });
    }
    if (!match.stocked || match.qtyOnHand <= 0) {
      return Response.json(
        { ok: false, error: "This part is not on hand. Use Needs ordering if the job has approved work." },
        { status: 400 },
      );
    }
    if (qty > match.qtyOnHand) {
      return Response.json(
        { ok: false, error: `Only ${match.qtyOnHand} on hand.` },
        { status: 400 },
      );
    }
    const approval = await resolveApprovedWork(jobNumber);
    if (!approval.approved) {
      return Response.json(
        {
          ok: false,
          error: approval.reason,
          findingsPath,
        },
        { status: 403 },
      );
    }
    const at = Date.now();
    const noted = await postTechJobNote(
      jobNumber,
      formatPullNote({
        part: match.name,
        quantity: qty,
        techName: person.name,
        jobNumber,
        at,
      }),
    );
    if (!noted.ok) {
      return Response.json({ ok: false, error: noted.error || "Could not post the HCP job note" }, { status: 502 });
    }
    const line: PartLineWrite = {
      id: `tech-pull-${jobNumber}-${at}`,
      destinationType: "Customer",
      destinationName: job.customerName,
      customerName: job.customerName,
      jobNumber,
      partDescription: `${match.name} x${qty}`,
      status: PULLED_FROM_STOCK_STATUS,
      note: pullBoardNote({ quantity: qty, techName: person.name, at }),
    };
    const wrote = await writeBoardLine(request, line);
    if (!wrote.ok) return Response.json({ ok: false, error: wrote.error }, { status: wrote.status });
    return Response.json({ ok: true, upserted: wrote.upserted, hcpNote: true });
  }

  if (match.ambiguous) {
    return Response.json({ ok: false, error: "Pick the exact part from the list." }, { status: 400 });
  }
  if (match.stocked && match.qtyOnHand > 0) {
    return Response.json(
      { ok: false, error: "This part is on hand. Use Pull from stock." },
      { status: 400 },
    );
  }
  const approval = await resolveApprovedWork(jobNumber);
  if (!approval.approved) {
    return Response.json(
      {
        ok: false,
        error: approval.reason,
        findingsPath,
      },
      { status: 403 },
    );
  }

  const line: PartLineWrite = {
    id: `tech-${jobNumber}-${Date.now()}`,
    destinationType: "Customer",
    destinationName: job.customerName,
    customerName: job.customerName,
    jobNumber,
    partDescription: `${match.stocked ? match.name : partDescription} x${qty}`,
    status: REQUESTED_STATUS,
    note: `${person.name} requested from tech app. ${body?.note?.trim() ?? ""}`.trim(),
  };
  const wrote = await writeBoardLine(request, line);
  if (!wrote.ok) return Response.json({ ok: false, error: wrote.error }, { status: wrote.status });
  return Response.json({ ok: true, upserted: wrote.upserted });
}
