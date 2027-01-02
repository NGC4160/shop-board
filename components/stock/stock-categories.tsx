"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { newIdempotencyKey, StockShell } from "@/components/stock/stock-shell";
import { Empty, ErrorNotice, Loading, Notice } from "@/components/stock/stock-ui";
import { useStockPoll } from "@/components/stock/use-stock-poll";
import { categoryProblem, NO_CATEGORY, type CategoryRow } from "@/lib/stock/category-list";
import { CATEGORY_MAX, type StockKind } from "@/lib/stock/schema";

type Lists = Record<StockKind, { rows: CategoryRow[]; suggested: boolean }>;
type Open = { name: string; mode: "rename" | "remove"; to: string } | null;

const count = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

export function CategoryList({
  rows,
  open,
  busy,
  error,
  onOpen,
  onRename,
  onRemove,
}: {
  rows: CategoryRow[];
  open: Open;
  busy: boolean;
  error: string;
  onOpen: (next: Open) => void;
  onRename: (name: string, to: string) => void;
  onRemove: (name: string) => void;
}) {
  if (rows.length === 0) return <Empty title="No categories yet.">Add the first one above.</Empty>;
  return (
    <ul className="stock-count-list">
      {rows.map((row) => {
        const mine = open?.name === row.name ? open : null;
        if (!mine) {
          return (
            <li key={row.name} className="stock-category-row">
              <div className="stock-row-main">
                <p className="stock-strong">{row.name}</p>
                <span className="stock-muted stock-num">{count(row.count)}</span>
              </div>
              <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Rename ${row.name}`} onClick={() => onOpen({ name: row.name, mode: "rename", to: row.name })}>
                Rename
              </button>
              <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Remove ${row.name}`} onClick={() => onOpen({ name: row.name, mode: "remove", to: "" })}>
                Remove
              </button>
            </li>
          );
        }
        return (
          <li key={row.name} className="stock-category-open stock-stack-tight">
            <div className="stock-line-head">
              <p className="stock-row-main stock-strong">{row.name}</p>
              <span className="stock-muted stock-num">{count(row.count)}</span>
            </div>
            {mine.mode === "rename" ? (
              <form
                className="stock-stack-tight"
                onSubmit={(event) => {
                  event.preventDefault();
                  onRename(row.name, mine.to);
                }}
              >
                <label className="stock-field">
                  <span className="stock-label">New name</span>
                  <input className="stock-input" value={mine.to} maxLength={CATEGORY_MAX} autoComplete="off" autoFocus onChange={(event) => onOpen({ ...mine, to: event.target.value })} />
                </label>
                {row.count > 0 ? <p className="stock-muted">This renames it on {count(row.count)}.</p> : null}
                {error ? <ErrorNotice>{error}</ErrorNotice> : null}
                <div className="stock-pair">
                  <button type="submit" disabled={busy} className="stock-btn stock-btn-primary">
                    {busy ? "Saving…" : "Save name"}
                  </button>
                  <button type="button" className="stock-btn stock-btn-secondary" onClick={() => onOpen(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className="stock-text stock-text-warn">
                  Remove {row.name}? {row.count > 0 ? `${count(row.count)} will move to ${NO_CATEGORY}. ` : ""}History keeps a record.
                </p>
                {error ? <ErrorNotice>{error}</ErrorNotice> : null}
                <div className="stock-pair">
                  <button type="button" disabled={busy} className="stock-btn stock-btn-primary" onClick={() => onRemove(row.name)}>
                    {busy ? "Removing…" : "Yes, remove"}
                  </button>
                  <button type="button" className="stock-btn stock-btn-secondary" onClick={() => onOpen(null)}>
                    Keep it
                  </button>
                </div>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Categories() {
  const params = useSearchParams();
  const [kind, setKind] = useState<StockKind>(params.get("kind") === "supply" ? "supply" : "part");
  const [lists, setLists] = useState<Lists | null>(null);
  const [revision, setRevision] = useState<number | null>(null);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState("");
  const [open, setOpenState] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/stock/categories", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setLoadError(response.status === 403 ? "You do not have permission to manage categories." : body.error || "Could not load categories.");
        return;
      }
      setLoadError("");
      setLists(body.lists);
      setRevision(body.revision ?? null);
    } catch {
      setLoadError("Could not load categories. Check your signal and try again.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useStockPoll(load, revision);

  function setOpen(next: Open) {
    if (next?.name !== open?.name || next?.mode !== open?.mode) {
      setError("");
      setSaved("");
    }
    setOpenState(next);
  }

  async function send(body: Record<string, string>, message: (result: { name: string; moved: number }) => string) {
    if (busy) return;
    const typed = body.action === "add" ? body.name : body.action === "rename" ? body.to : null;
    const problem = typed == null ? "" : categoryProblem(typed);
    setError(problem);
    setSaved("");
    if (problem) return;
    setBusy(true);
    try {
      const response = await fetch("/api/stock/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({ kind, ...body }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Could not save that category.");
        if (response.status === 404) {
          setOpenState(null);
          await load();
        }
        return;
      }
      setLists(result.lists);
      setRevision(result.revision ?? null);
      setOpenState(null);
      if (body.action === "add") setName("");
      setSaved(message(result));
    } catch {
      setError("Could not save that category. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  const list = lists?.[kind];
  return (
    <StockShell title="Categories">
      <div className="stock-form stock-stack">
        {loadError ? <ErrorNotice onRetry={() => void load()}>{loadError}</ErrorNotice> : null}
        {!list && !loadError ? <Loading label="Loading categories…" /> : null}
        {list ? (
          <>
            <div className="stock-segment" role="group" aria-label="Category list">
              {(["part", "supply"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={kind === key}
                  className="stock-nav-link"
                  onClick={() => {
                    setKind(key);
                    setOpen(null);
                    setError("");
                    setSaved("");
                  }}
                >
                  {key === "part" ? "Parts" : "Shop supplies"}
                </button>
              ))}
            </div>
            {list.suggested ? (
              <Notice
                tone="info"
                action={
                  <button type="button" disabled={busy} className="stock-btn stock-btn-secondary stock-btn-fit" onClick={() => void send({ action: "keep-suggested" }, () => "Categories saved.")}>
                    Keep these
                  </button>
                }
              >
                <p>Here are some suggested categories to start with. Rename or remove any of them.</p>
              </Notice>
            ) : null}
            <form
              className="stock-field"
              onSubmit={(event) => {
                event.preventDefault();
                setOpenState(null);
                void send({ action: "add", name }, (result) => `Added ${result.name}.`);
              }}
            >
              <label className="stock-label" htmlFor="category-new">
                New category
              </label>
              <div className="stock-inline">
                <input id="category-new" className="stock-input" value={name} maxLength={CATEGORY_MAX} autoComplete="off" onChange={(event) => setName(event.target.value)} />
                <button type="submit" disabled={busy} className="stock-btn stock-btn-primary">
                  Add
                </button>
              </div>
            </form>
            {error && !open ? <ErrorNotice>{error}</ErrorNotice> : null}
            {saved ? (
              <Notice tone="ok">
                <p>{saved}</p>
              </Notice>
            ) : null}
            <CategoryList
              rows={list.rows}
              open={open}
              busy={busy}
              error={error}
              onOpen={setOpen}
              onRename={(from, to) => void send({ action: "rename", name: from, to }, (result) => `Renamed to ${result.name}${result.moved ? ` on ${count(result.moved)}` : ""}.`)}
              onRemove={(from) => void send({ action: "remove", name: from }, (result) => `Removed ${result.name}.${result.moved ? ` ${count(result.moved)} moved to ${NO_CATEGORY}.` : ""}`)}
            />
          </>
        ) : null}
        <Link href={kind === "supply" ? "/stock/supplies" : "/stock/parts"} className="stock-link">
          {kind === "supply" ? "Back to shop supplies" : "Back to parts"}
        </Link>
      </div>
    </StockShell>
  );
}

export function StockCategories() {
  return (
    <Suspense
      fallback={
        <div className="stock-frame stock-body">
          <Loading label="Loading categories…" rows={1} />
        </div>
      }
    >
      <Categories />
    </Suspense>
  );
}
