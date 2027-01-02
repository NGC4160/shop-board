"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";

type Snap = {
  title: string;
  takenAtLabel: string;
  takenByName: string;
  inventoryAssetCompareLabel: string;
  inventoryAssetCompareCents: number;
  suppliesValueLabel: string;
  suppliesValueCents: number;
  totalValueLabel: string;
  lines: {
    itemId: string;
    name: string;
    expectedQty: number;
    countedQty: number;
    difference: number;
    kind: string;
    finalQty?: number;
    netAfterCount?: number;
    changeNote?: string | null;
  }[];
};

export function MonthlySummary({ id }: { id: string }) {
  const [snap, setSnap] = useState<Snap | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetch(`/api/stock/snapshots/${id}`, { cache: "no-store" })
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok) {
            setError(body.error || "Could not open that summary");
            return;
          }
          setSnap(body.snapshot);
        })
        .catch(() => setError("Could not open that summary"));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [id]);

  return (
    <StockShell title="Month-end summary">
      {error ? <p className="text-sm text-[#9b1c1c]">{error}</p> : null}
      {snap ? (
        <>
          <p className="font-display text-2xl">{snap.title}</p>
          <p className="text-sm text-[#31427a]">
            Finished by {snap.takenByName} · {snap.takenAtLabel}
          </p>
          {snap.inventoryAssetCompareLabel ? (
            <div className="rounded-xl border-2 border-[#182b6d] bg-white p-4">
              <p className="text-sm">Parts value for the books</p>
              <p className="text-3xl font-semibold">{snap.inventoryAssetCompareLabel}</p>
              <p className="text-sm text-[#31427a]">{snap.inventoryAssetCompareCents.toLocaleString("en-US")} cents</p>
              <p className="mt-2 text-sm text-[#31427a]">
                Phase 2 will compare this total to the QuickBooks Inventory Asset account. Nothing is posted from here.
              </p>
              {snap.suppliesValueLabel ? (
                <p className="mt-2 text-sm">
                  Shop supplies {snap.suppliesValueLabel} · {snap.suppliesValueCents.toLocaleString("en-US")} cents
                </p>
              ) : null}
            </div>
          ) : null}
          {(["part", "supply"] as const).map((kind) => {
            const rows = snap.lines.filter((line) => line.kind === kind);
            if (rows.length === 0) return null;
            return (
              <section key={kind} className="grid gap-2">
                <h2 className="text-xl">{kind === "supply" ? "Shop supplies" : "Parts"}</h2>
                {rows.map((line) => (
                  <div key={line.itemId} className="rounded-lg border border-[#c5d0e6] bg-white p-3 text-base">
                    <p className="font-semibold">{line.name}</p>
                    <p>
                      At start {line.expectedQty} · counted {line.countedQty}
                      {line.finalQty != null && line.finalQty !== line.countedQty ? ` · on hand ${line.finalQty}` : ""} · difference{" "}
                      {line.difference}
                    </p>
                    {line.changeNote ? <p className="mt-1 font-semibold text-[#9a3412]">{line.changeNote}</p> : null}
                  </div>
                ))}
              </section>
            );
          })}
        </>
      ) : !error ? (
        <p className="text-sm text-[#31427a]">Loading the summary…</p>
      ) : null}
      <Link href="/stock" className="text-sm underline">
        Back to home
      </Link>
    </StockShell>
  );
}
