import { canSeeJob, requirePerson } from "@/lib/tech/request-auth";
import { getTechJob, postTechJobNote } from "@/lib/tech/hcp-adapter";
import {
  BATTERY_CHEMISTRIES,
  SYSTEM_VOLTAGES,
  flagBatteryTest,
  formatBatteryNote,
  type BatteryChemistry,
  type BatteryReading,
  type BatteryTestInput,
  type SystemVoltage,
} from "@/lib/tech/battery";

export const dynamic = "force-dynamic";

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ jobNumber: string }> },
) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const { jobNumber } = await context.params;
  const job = await getTechJob(jobNumber);
  if (!job.ok || !job.data) return Response.json({ ok: false, error: "Job not found" }, { status: 404 });
  if (!canSeeJob(person, job.data.assignedTo) && job.data.assignedTo.length > 0) {
    return Response.json({ ok: false, error: "Not assigned to you" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ ok: false, error: "That request could not be read. Reload the page and try again." }, { status: 400 });

  const systemVoltage = Number(body.systemVoltage) as SystemVoltage;
  const chemistry = String(body.chemistry ?? "") as BatteryChemistry;
  const batteryVolts = Number(body.batteryVolts) as 6 | 8 | 12;
  if (!(SYSTEM_VOLTAGES as readonly number[]).includes(systemVoltage)) {
    return Response.json({ ok: false, error: "System voltage must be 36, 48, or 72" }, { status: 400 });
  }
  if (!(BATTERY_CHEMISTRIES as readonly string[]).includes(chemistry)) {
    return Response.json({ ok: false, error: "Choose flooded lead-acid or LiFePO4" }, { status: 400 });
  }
  if (![6, 8, 12].includes(batteryVolts)) {
    return Response.json({ ok: false, error: "Battery volts must be 6, 8, or 12" }, { status: 400 });
  }

  const readings: BatteryReading[] = Array.isArray(body.readings)
    ? body.readings.map((row, index) => {
        const record = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
        return {
          label: typeof record.label === "string" && record.label.trim() ? record.label.trim() : `B${index + 1}`,
          manufacturedOn: typeof record.manufacturedOn === "string" ? record.manufacturedOn.trim() : "",
          restingVolts: asNumber(record.restingVolts),
          loadVolts: asNumber(record.loadVolts),
          specificGravity: asNumber(record.specificGravity),
          irMilliOhm: asNumber(record.irMilliOhm),
        };
      })
    : [];

  const input: BatteryTestInput = {
    jobNumber,
    customerName: job.data.customerName,
    systemVoltage,
    chemistry,
    batteryVolts,
    packVolts: asNumber(body.packVolts),
    readings,
    notes: typeof body.notes === "string" ? body.notes : "",
  };
  const flags = flagBatteryTest(input);
  const note = formatBatteryNote(input, flags, person.name);
  const wrote = await postTechJobNote(jobNumber, note);
  if (!wrote.ok) return Response.json({ ok: false, error: wrote.error, flags, note }, { status: 502 });
  return Response.json({ ok: true, mock: wrote.mock, flags, note, wrote: wrote.data.wrote });
}
