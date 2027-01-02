import { requireAssignedJob } from "@/lib/tech/job-access";
import { readOnlyGuard } from "@/lib/storage-mode";
import { findOpenClock, readTechJobRecord, readTechJobWithClock, updateTechJobRecord } from "@/lib/tech/job-store";
import { postTechJobNote } from "@/lib/tech/hcp-adapter";
import {
  curtisPickupBlock,
  formatClockNote,
  isTechJobStatus,
  laborMinutes,
  looksLikeOemLithium,
  type ChecklistAnswer,
  SEVEN_POINT_ITEMS,
  QC_ITEMS,
} from "@/lib/tech/phase2";
import { scrubOfficeBleed } from "@/lib/tech/scrub";

export const dynamic = "force-dynamic";

function mergeAnswers(
  items: readonly { id: string }[],
  current: ChecklistAnswer[],
  incoming: unknown,
): ChecklistAnswer[] {
  if (!Array.isArray(incoming)) return current;
  return items.map((item) => {
    const previous = current.find((row) => row.id === item.id) ?? {
      id: item.id,
      result: "" as const,
      note: "",
      photoIds: [],
    };
    const next = incoming.find((row) => row && typeof row === "object" && (row as { id?: string }).id === item.id) as
      | Record<string, unknown>
      | undefined;
    if (!next) return previous;
    const result = next.result === "pass" || next.result === "fail" || next.result === "na" ? next.result : previous.result;
    return {
      id: item.id,
      result,
      note: typeof next.note === "string" ? scrubOfficeBleed(next.note).slice(0, 240) : previous.note,
      photoIds: Array.isArray(next.photoIds)
        ? next.photoIds.filter((id): id is string => typeof id === "string").slice(0, 4)
        : previous.photoIds,
    };
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const { jobNumber } = await context.params;
  const access = await requireAssignedJob(request, jobNumber);
  if (access instanceof Response) return access;
  const { record, openClock: otherClock } = await readTechJobWithClock(jobNumber, access.person.id);
  if (!record.oemLithium && looksLikeOemLithium(`${access.job.cart} ${access.job.complaint}`)) {
    record.oemLithium = true;
  }
  return Response.json({
    ok: true,
    record,
    laborMinutes: laborMinutes(record.clock),
    otherClock: otherClock && otherClock.jobNumber !== jobNumber ? otherClock : null,
    pickupBlock: curtisPickupBlock(record),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const { jobNumber } = await context.params;
  const access = await requireAssignedJob(request, jobNumber);
  if (access instanceof Response) return access;
  const readOnly = readOnlyGuard();
  if (readOnly) return readOnly;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ ok: false, error: "That request could not be read. Reload the page and try again." }, { status: 400 });

  if (body.action === "clock-on" || body.action === "clock-off") {
    const other = await findOpenClock(access.person.id);
    if (body.action === "clock-on" && other && other.jobNumber !== jobNumber) {
      return Response.json(
        { ok: false, error: `Clock off job ${other.jobNumber} before clocking onto this job.` },
        { status: 409 },
      );
    }
    const updated = await updateTechJobRecord(jobNumber, (record) => {
      const open = record.clock.find((session) => session.personId === access.person.id && session.endedAt == null);
      if (body.action === "clock-on") {
        if (open) return record;
        record.clock.push({
          personId: access.person.id,
          personName: access.person.name,
          startedAt: Date.now(),
          endedAt: null,
        });
        if (record.status === "Ready for Pickup") record.status = "In Progress";
        return record;
      }
      if (!open) return "You are not clocked on to this job.";
      open.endedAt = Date.now();
      return record;
    });
    if (!updated.ok) return Response.json(updated, { status: 400 });
    if (body.action === "clock-off") {
      await postTechJobNote(
        jobNumber,
        formatClockNote({ jobNumber, techName: access.person.name, record: updated.record }),
      );
    }
    return Response.json({ ok: true, record: updated.record, laborMinutes: laborMinutes(updated.record.clock) });
  }

  const before = await readTechJobRecord(jobNumber);
  let clockClosed = false;
  const updated = await updateTechJobRecord(jobNumber, (record) => {
    clockClosed = false;
    if (typeof body.curtisEquipped === "boolean") record.curtisEquipped = body.curtisEquipped;
    if (typeof body.oemLithium === "boolean") record.oemLithium = body.oemLithium;
    if (typeof body.status === "string") {
      if (!isTechJobStatus(body.status)) return "That did not work. Reload the page and try again.";
      if (body.status === "Ready for Pickup") {
        const block = curtisPickupBlock({ ...record, curtisEquipped: typeof body.curtisEquipped === "boolean" ? body.curtisEquipped : record.curtisEquipped });
        if (block) return block;
        const open = record.clock.find((session) => session.personId === access.person.id && session.endedAt == null);
        if (open) {
          open.endedAt = Date.now();
          clockClosed = true;
        }
      }
      record.status = body.status;
    }
    if (body.inspection) record.inspection = mergeAnswers(SEVEN_POINT_ITEMS, record.inspection, body.inspection);
    if (body.qc) record.qc = mergeAnswers(QC_ITEMS, record.qc, body.qc);
    return record;
  });
  if (!updated.ok) return Response.json(updated, { status: 400 });

  const statusChanged = typeof body.status === "string" && updated.record.status !== before.status;
  if (statusChanged || clockClosed) {
    await postTechJobNote(
      jobNumber,
      formatClockNote({ jobNumber, techName: access.person.name, record: updated.record }),
    );
  }
  return Response.json({
    ok: true,
    record: updated.record,
    laborMinutes: laborMinutes(updated.record.clock),
    pickupBlock: curtisPickupBlock(updated.record),
  });
}
