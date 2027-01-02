"use client";

import { useState } from "react";
import { newIdempotencyKey } from "@/components/stock/stock-shell";

/** Offers a reorder point worked out from use. Nothing changes until Apply. */
export function ReorderHint({ itemId, suggested, current, canApply, onApplied }: { itemId: string; suggested: number | null; current: number | null; canApply: boolean; onApplied: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (suggested == null || suggested === current) return null;

  async function apply() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/stock/items/${itemId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ minOnHand: suggested }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setError(body.error || "Could not save. Try again.");
        return;
      }
      await onApplied();
    } catch {
      setError("Could not save. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stock-subcard stock-stack-tight">
      <div className="stock-hint">
        <div className="stock-row-main">
          <p className="stock-strong stock-num">Suggested reorder point: {suggested}</p>
          <p className="stock-muted">{current == null ? "None set now." : `Now ${current}.`} Based on recent use.</p>
        </div>
        {canApply ? (
          <button type="button" disabled={busy} className="stock-btn stock-btn-secondary" aria-label={`Apply reorder point ${suggested}`} onClick={() => void apply()}>
            {busy ? "Saving…" : "Apply"}
          </button>
        ) : null}
      </div>
      {error ? (
        <p className="stock-muted stock-text-err" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
