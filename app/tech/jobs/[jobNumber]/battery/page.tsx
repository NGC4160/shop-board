"use client";

import { FormEvent, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { TechShell } from "@/components/tech/tech-shell";

type Reading = {
  label: string;
  manufacturedOn: string;
  restingVolts: string;
  loadVolts: string;
  specificGravity: string;
  irMilliOhm: string;
};

const FLAG_LABELS: Record<string, string> = { ok: "OK", watch: "Watch", fail: "Fail" };

function emptyReading(index: number): Reading {
  return {
    label: `B${index + 1}`,
    manufacturedOn: "",
    restingVolts: "",
    loadVolts: "",
    specificGravity: "",
    irMilliOhm: "",
  };
}

export default function BatteryTestPage() {
  const params = useParams<{ jobNumber: string }>();
  const [systemVoltage, setSystemVoltage] = useState(48);
  const [chemistry, setChemistry] = useState<"flooded" | "lifepo4">("flooded");
  const [batteryVolts, setBatteryVolts] = useState(8);
  const [packVolts, setPackVolts] = useState("");
  const [count, setCount] = useState(6);
  const [notes, setNotes] = useState("");
  const [readings, setReadings] = useState<Reading[]>(() => Array.from({ length: 6 }, (_, index) => emptyReading(index)));
  const [result, setResult] = useState<{ flags?: { level: string; message: string }[]; note?: string; error?: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => readings.slice(0, count), [readings, count]);

  function updateCount(next: number) {
    setCount(next);
    setReadings((current) => {
      const copy = [...current];
      while (copy.length < next) copy.push(emptyReading(copy.length));
      return copy;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/tech/jobs/${params.jobNumber}/battery`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemVoltage,
          chemistry,
          batteryVolts,
          packVolts,
          notes,
          readings: rows,
        }),
      });
      const body = await response.json();
      setResult(response.ok ? body : { error: body.error || "Could not save the battery test" });
    } catch {
      setResult({ error: "Could not save the battery test" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <TechShell title="Battery test">
      <p className="text-sm text-muted">
        Flags use the 12-month DOM rule, 0.5 mΩ IR matched-pack standard, and the NGC Technician Battery Diagnostic Handout.{" "}
        <Link href="/tech/sops/battery-handout" className="inline-flex h-11 items-center text-accent">
          Open handout
        </Link>
      </p>
      <form onSubmit={(event) => void submit(event)} className="grid gap-3">
        <label className="grid gap-1 text-sm">
          System
          <select
            value={systemVoltage}
            onChange={(event) => setSystemVoltage(Number(event.target.value))}
            className="h-12 rounded-md border border-border bg-surface px-3"
          >
            <option value={36}>36V</option>
            <option value={48}>48V</option>
            <option value={72}>72V</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Chemistry
          <select
            value={chemistry}
            onChange={(event) => setChemistry(event.target.value as "flooded" | "lifepo4")}
            className="h-12 rounded-md border border-border bg-surface px-3"
          >
            <option value="flooded">Flooded lead-acid</option>
            <option value="lifepo4">LiFePO4</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Battery volts
          <select
            value={batteryVolts}
            onChange={(event) => setBatteryVolts(Number(event.target.value))}
            className="h-12 rounded-md border border-border bg-surface px-3"
          >
            <option value={6}>6V</option>
            <option value={8}>8V</option>
            <option value={12}>12V</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="flex items-center justify-between gap-2">
            Pack voltage
            <Link
              href="/tech/sops/battery-handout?item=Pack%20voltage"
              className="flex size-11 items-center justify-center rounded-md border border-border text-sm font-semibold"
              aria-label="Open battery handout for pack voltage"
            >
              ?
            </Link>
          </span>
          <input
            value={packVolts}
            onChange={(event) => setPackVolts(event.target.value)}
            inputMode="decimal"
            className="h-12 rounded-md border border-border bg-surface px-3"
          />
        </label>
        <label className="grid gap-1 text-sm">
          Batteries in pack
          <input
            type="number"
            min={1}
            max={12}
            value={count}
            onChange={(event) => updateCount(Number(event.target.value) || 1)}
            className="h-12 rounded-md border border-border bg-surface px-3"
          />
        </label>
        {rows.map((row, index) => (
          <fieldset key={row.label} className="grid gap-2 rounded-xl border border-border bg-surface p-3">
            <legend className="px-1 font-semibold">{row.label}</legend>
            {(
              [
                ["manufacturedOn", "DOM (YYYY-MM)"],
                ["restingVolts", "Resting V"],
                ["loadVolts", "Load V"],
                ["specificGravity", "SG"],
                ["irMilliOhm", "IR mΩ"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="grid gap-1 text-sm">
                <span className="flex items-center justify-between gap-2">
                  {label}
                  <Link
                    href={`/tech/sops/battery-handout?item=${encodeURIComponent(`${row.label} ${label}`)}`}
                    className="flex size-11 items-center justify-center rounded-md border border-border text-sm font-semibold"
                    aria-label={`Open battery handout for ${row.label} ${label}`}
                  >
                    ?
                  </Link>
                </span>
                <input
                  value={row[key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    setReadings((current) =>
                      current.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item)),
                    );
                  }}
                  className="h-12 rounded-md border border-border bg-surface-2 px-3"
                />
              </label>
            ))}
          </fieldset>
        ))}
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className="min-h-20 rounded-md border border-border bg-surface p-3"
          placeholder="Optional tech notes"
        />
        <button type="submit" disabled={busy} className="h-12 rounded-md bg-accent font-semibold text-accent-ink disabled:opacity-50">
          {busy ? "Saving…" : "Save and write HCP note"}
        </button>
      </form>
      {result?.flags ? (
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="font-display text-2xl">Flags</h2>
          {result.flags.map((flag) => (
            <p key={flag.message} className="mt-2 text-sm">
              {FLAG_LABELS[flag.level] ?? flag.level}: {flag.message}
            </p>
          ))}
        </section>
      ) : null}
      {result?.note ? (
        <pre className="whitespace-pre-wrap rounded-xl border border-border bg-surface p-4 text-sm">{result.note}</pre>
      ) : null}
      {result?.error ? <p className="text-sm text-danger">{result.error}</p> : null}
    </TechShell>
  );
}
