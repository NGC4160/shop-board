"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { newIdempotencyKey, StockShell } from "@/components/stock/stock-shell";
import { ErrorNotice, Loading, Notice } from "@/components/stock/stock-ui";
import { DEFAULT_COVER_DAYS, DEFAULT_LEAD_DAYS, isDays, MAX_DAYS } from "@/lib/stock/ordering";

type Settings = { leadTimeDays: number; coverDays: number; blindCount: boolean; perVendorCounts: boolean };

export function readDays(text: string): number | null {
  const value = /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;
  return isDays(value) ? value : null;
}

export function SettingsForm({ start, onSave }: { start: Settings; onSave: (next: Settings) => Promise<string> }) {
  const [lead, setLead] = useState(String(start.leadTimeDays));
  const [cover, setCover] = useState(String(start.coverDays));
  const [blind, setBlind] = useState(start.blindCount);
  const [perVendor, setPerVendor] = useState(start.perVendorCounts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const touch = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setSaved(false);
  };

  async function save() {
    if (busy) return;
    const leadTimeDays = readDays(lead);
    const coverDays = readDays(cover);
    if (leadTimeDays == null || coverDays == null) {
      setError(`${leadTimeDays == null ? "Lead time" : "Days of cover"} must be a whole number of days, 0 to ${MAX_DAYS}.`);
      return;
    }
    setBusy(true);
    setError("");
    const problem = await onSave({ leadTimeDays, coverDays, blindCount: blind, perVendorCounts: perVendor });
    setError(problem);
    setSaved(!problem);
    setBusy(false);
  }

  const days = (id: string, label: string, value: string, set: (v: string) => void, help: string) => (
    <div className="stock-field">
      <label className="stock-label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="stock-input" inputMode="numeric" autoComplete="off" maxLength={3} value={value} aria-describedby={`${id}-help`} onChange={(event) => touch(set)(event.target.value)} />
      <p id={`${id}-help`} className="stock-muted">
        {help}
      </p>
    </div>
  );

  return (
    <form
      className="stock-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <section className="stock-card stock-stack">
        <h2 className="stock-h2">Ordering</h2>
        <p className="stock-text">Suggested orders use the last 90 days of use to cover the lead time plus the days of cover.</p>
        {days("set-lead", "Default lead time (days)", lead, setLead, `How long a delivery usually takes. Starts at ${DEFAULT_LEAD_DAYS}. Each item can have its own.`)}
        {days("set-cover", "Days of cover", cover, setCover, `How long stock should last after it arrives. Starts at ${DEFAULT_COVER_DAYS}.`)}
      </section>
      <section className="stock-card stock-stack-tight">
        <h2 className="stock-h2">Counting</h2>
        <div className="stock-checks">
          <label className="stock-check">
            <input type="checkbox" checked={blind} onChange={(event) => touch(setBlind)(event.target.checked)} />
            Hide the expected number while counting
          </label>
          <label className="stock-check">
            <input type="checkbox" checked={perVendor} onChange={(event) => touch(setPerVendor)(event.target.checked)} />
            Count each vendor separately everywhere
          </label>
        </div>
      </section>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      {saved ? (
        <Notice tone="ok">
          <p>Settings saved.</p>
        </Notice>
      ) : null}
      <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
        {busy ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}

export function StockSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/stock/settings", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) return setError(body.error || "Could not load settings.");
      if (!body.canEdit) return setError("You do not have permission to change settings.");
      setError("");
      setSettings({ ...body.settings, perVendorCounts: body.settings.perVendorCounts !== false });
    } catch {
      setError("Could not load settings. Check your signal and try again.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function save(next: Settings): Promise<string> {
    try {
      const response = await fetch("/api/stock/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify(next),
      });
      if (response.ok) return "";
      return (await response.json().catch(() => ({}))).error || "Could not save settings.";
    } catch {
      return "Could not save settings. Check your signal and try again.";
    }
  }

  return (
    <StockShell title="Settings">
      <div className="stock-form stock-stack">
        {error ? <ErrorNotice onRetry={() => void load()}>{error}</ErrorNotice> : settings ? <SettingsForm start={settings} onSave={save} /> : <Loading label="Loading settings…" rows={2} />}
        <Link href="/stock/low" className="stock-link">
          Go to low stock
        </Link>
      </div>
    </StockShell>
  );
}
