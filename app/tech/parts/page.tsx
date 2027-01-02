"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TechShell } from "@/components/tech/tech-shell";

type StockItem = { name: string; location: string; qtyOnHand: number; partNumber: string };

type ActionState = {
  approvedWork: boolean;
  approvalReason: string;
  findingsPath: string;
  canPull: boolean;
  onHand: boolean;
  pullBlockedReason: string;
  canOrder: boolean;
  showFindings: boolean;
  ambiguous: boolean;
  stock: { name: string; qtyOnHand: number; stocked: boolean } | null;
};

function PartsLookup() {
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<StockItem[]>([]);
  const [mock, setMock] = useState(false);
  const [jobNumber, setJobNumber] = useState(params.get("job") ?? "");
  const [part, setPart] = useState("");
  const [qty, setQty] = useState("1");
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionResult, setActionResult] = useState<(ActionState & { key: string }) | null>(null);
  const actionKey = `${jobNumber.trim()}::${part.trim()}`;
  const actions = actionResult?.key === actionKey ? actionResult : null;

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tech/inventory?q=${encodeURIComponent(query)}`)
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setLoadError(body.error || "Could not load stock");
          setItems([]);
          return;
        }
        setLoadError("");
        setItems(body.items ?? []);
        setMock(Boolean(body.mock));
      })
      .catch(() => {
        if (!cancelled) setLoadError("Could not load stock");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  useEffect(() => {
    if (!jobNumber.trim() || !part.trim()) return;
    let cancelled = false;
    const key = `${jobNumber.trim()}::${part.trim()}`;
    void fetch(
      `/api/tech/parts-request?jobNumber=${encodeURIComponent(jobNumber.trim())}&part=${encodeURIComponent(part.trim())}`,
    )
      .then((response) => response.json())
      .then((body) => {
        if (cancelled) return;
        if (!body.ok) {
          setMessage(body.error || "Could not check this part");
          return;
        }
        setActionResult({
          key,
          approvedWork: Boolean(body.approvedWork),
          approvalReason: body.approvalReason || "",
          findingsPath: body.findingsPath || `/tech/jobs/${jobNumber.trim()}/inspect`,
          canPull: Boolean(body.canPull),
          onHand: Boolean(body.onHand),
          pullBlockedReason: body.pullBlockedReason || "",
          canOrder: Boolean(body.canOrder),
          showFindings: Boolean(body.showFindings),
          ambiguous: Boolean(body.ambiguous),
          stock: body.stock ?? null,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [jobNumber, part]);

  async function submit(action: "pull" | "order") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/tech/parts-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          jobNumber,
          partDescription: part,
          quantity: Number(qty) || 1,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        setMessage(body.error || "Request failed");
        return;
      }
      setMessage(
        action === "pull"
          ? "Pulled from stock. Job note posted and the parts board will deduct inventory."
          : "Needs ordering is on the parts board as Requested.",
      );
    } catch {
      setMessage("Request failed");
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
  }

  return (
    <TechShell title="Parts">
      {mock ? <p className="text-sm text-accent">Showing sample stock. The inventory sheet is not connected. Costs stay hidden.</p> : null}
      {loading ? <p className="text-sm text-muted">Loading stock…</p> : null}
      {loadError ? <p className="text-sm text-danger">{loadError}</p> : null}
      {!loading && !loadError && items.length === 0 ? <p className="text-sm text-muted">No matching stock.</p> : null}
      <input
        value={query}
        onChange={(event) => {
          setLoading(true);
          setQuery(event.target.value);
        }}
        placeholder="Search part name"
        className="h-12 rounded-md border border-border bg-surface px-3"
      />
      <ul className="grid gap-2">
        {items.map((item) => (
          <li key={`${item.name}-${item.location}`} className="rounded-xl border border-border bg-surface p-3">
            <p className="font-semibold">{item.name}</p>
            <p className="text-sm text-muted">
              {item.location || "No bin"} · qty {item.qtyOnHand}
              {item.partNumber ? ` · ${item.partNumber}` : ""}
            </p>
            <button
              type="button"
              className="mt-2 h-11 rounded-md border border-border px-3 text-sm"
              onClick={() => {
                setPart(item.name);
                setMessage("");
              }}
            >
              Use this part
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={onSubmit} className="grid gap-2 rounded-xl border border-border bg-surface p-4">
        <h2 className="font-display text-2xl">Parts for this job</h2>
        <input
          value={jobNumber}
          onChange={(event) => setJobNumber(event.target.value)}
          placeholder="HCP job number"
          className="h-12 rounded-md border border-border bg-surface-2 px-3"
        />
        <input
          value={part}
          onChange={(event) => setPart(event.target.value)}
          placeholder="Part name"
          className="h-12 rounded-md border border-border bg-surface-2 px-3"
        />
        <label className="grid gap-1 text-sm text-muted">
          Quantity
          <input
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            inputMode="numeric"
            className="h-12 rounded-md border border-border bg-surface-2 px-3 text-foreground"
          />
        </label>
        {actions?.onHand ? (
          <div className="grid gap-2">
            <button
              type="button"
              className="h-12 rounded-md bg-accent font-semibold text-accent-ink disabled:opacity-50"
              disabled={busy || !actions.canPull}
              onClick={() => {
                if (!actions.canPull) return;
                void submit("pull");
              }}
            >
              Pull from stock
            </button>
            {!actions.canPull ? (
              <p className="text-sm text-muted">
                {actions.pullBlockedReason || "This job has no approved work. Send findings to Front Desk."}
              </p>
            ) : null}
          </div>
        ) : null}
        {actions?.canOrder ? (
          <button
            type="button"
            className="h-12 rounded-md border border-border font-semibold disabled:opacity-50"
            disabled={busy}
            onClick={() => void submit("order")}
          >
            Needs ordering
          </button>
        ) : null}
        {actions?.ambiguous ? (
          <p className="text-sm text-muted">Several stocked parts match. Pick the exact part from the list.</p>
        ) : null}
        {actions?.showFindings ? (
          <div className="grid gap-2 rounded-md border border-border bg-surface-2 p-3">
            <p className="text-sm">
              This job has no approved work, so a part cannot be ordered yet. Send findings to Front Desk.
            </p>
            <Link
              href={actions.findingsPath}
              className="flex h-12 items-center justify-center rounded-md bg-accent font-semibold text-accent-ink"
            >
              Findings to Front Desk
            </Link>
          </div>
        ) : null}
        {actions && !actions.onHand && !actions.canOrder && !actions.showFindings && part.trim() && jobNumber.trim() ? (
          <p className="text-sm text-muted">Enter a job and part to see Pull from stock or Needs ordering.</p>
        ) : null}
        {message ? <p className="text-sm text-muted">{message}</p> : null}
      </form>
    </TechShell>
  );
}

export default function TechPartsPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading parts…</p>}>
      <PartsLookup />
    </Suspense>
  );
}
