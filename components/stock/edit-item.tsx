"use client";

import { useRef, useState } from "react";
import { CategoryPicker } from "@/components/stock/category-picker";
import { newIdempotencyKey } from "@/components/stock/stock-shell";
import { ErrorNotice } from "@/components/stock/stock-ui";
import { categoryProblem, cleanCategory } from "@/lib/stock/category-list";
import { costText, readCost, readQty } from "@/lib/stock/import-draft";
import { DEFAULT_LEAD_DAYS, isDays, MAX_DAYS } from "@/lib/stock/ordering";
import { LOCATION_MAX, NAME_MAX, NOTE_MAX } from "@/lib/stock/schema";

export type EditableItem = {
  id: string;
  name: string;
  location: string;
  category: string;
  note: string;
  minOnHand?: number | null;
  minOrderQty?: number | null;
  unitCostCents?: number | null;
  leadTimeDays?: number | null;
  orderUpTo?: number | null;
};

type Form = { name: string; location: string; category: string; reorderAt: string; minOrder: string; cost: string; note: string; leadTime: string; orderUpTo: string };

const text = (value: number | null | undefined) => (value == null ? "" : String(value));

export function itemForm(item: EditableItem): Form {
  return {
    name: item.name,
    location: item.location,
    category: item.category,
    reorderAt: text(item.minOnHand),
    minOrder: text(item.minOrderQty),
    cost: costText(item.unitCostCents ?? null),
    note: item.note,
    leadTime: text(item.leadTimeDays),
    orderUpTo: text(item.orderUpTo),
  };
}

/** Only the fields that changed, ready to save. */
export function itemPatch(before: Form, after: Form): { ok: true; patch: Record<string, unknown> } | { ok: false; error: string } {
  const patch: Record<string, unknown> = {};
  const changed = (field: keyof Form) => before[field].trim() !== after[field].trim();
  if (!after.name.trim()) return { ok: false, error: "Enter a name." };
  if (changed("category") && after.category.trim() && categoryProblem(after.category)) return { ok: false, error: categoryProblem(after.category) };
  for (const field of ["name", "location", "note"] as const) if (changed(field)) patch[field] = after[field].trim();
  if (changed("category")) patch.category = cleanCategory(after.category);
  const numbers = [
    ["reorderAt", "minOnHand", readQty(after.reorderAt, "Reorder at")],
    ["minOrder", "minOrderQty", readQty(after.minOrder, "Min order")],
    ["cost", "unitCostCents", readCost(after.cost)],
    ["orderUpTo", "orderUpTo", readQty(after.orderUpTo, "Order up to")],
  ] as const;
  for (const [field, key, parsed] of numbers) {
    if (!changed(field)) continue;
    if (!parsed.ok) return parsed;
    patch[key] = parsed.value;
  }
  if (changed("leadTime")) {
    const raw = after.leadTime.trim();
    const days = /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (raw && !isDays(days)) return { ok: false, error: `Lead time must be a whole number of days, 0 to ${MAX_DAYS}.` };
    patch.leadTimeDays = raw ? days : null;
  }
  return { ok: true, patch };
}

export function EditItemForm({
  item,
  categories,
  showCost,
  defaultLead = DEFAULT_LEAD_DAYS,
  onSaved,
  onCancel,
}: {
  item: EditableItem;
  categories: string[];
  showCost: boolean;
  defaultLead?: number;
  onSaved: (changed: boolean) => Promise<void>;
  onCancel: () => void;
}) {
  // Compared with what was on screen when editing began, so untouched fields are never sent.
  const [before] = useState(() => itemForm(item));
  const [form, setForm] = useState(before);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef({ body: "", key: "" });
  const set = (field: keyof Form, value: string) => setForm((current) => ({ ...current, [field]: value }));

  async function save() {
    if (busy) return;
    const result = itemPatch(before, form);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (Object.keys(result.patch).length === 0) {
      await onSaved(false);
      return;
    }
    setBusy(true);
    setError("");
    const payload = JSON.stringify(result.patch);
    if (attempt.current.body !== payload) attempt.current = { body: payload, key: newIdempotencyKey() };
    try {
      const response = await fetch(`/api/stock/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "Idempotency-Key": attempt.current.key },
        body: payload,
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error || "Could not save. Your changes are still on the screen.");
        return;
      }
      await onSaved(true);
    } catch {
      setError("Could not save. Check your signal and try again.");
    } finally {
      setBusy(false);
    }
  }

  const field = (key: keyof Form, label: string, extra: { numeric?: boolean; max?: number; hint?: string } = {}) => (
    <label className="stock-field">
      <span className="stock-label">{label}</span>
      <input className="stock-input" value={form[key]} onChange={(event) => set(key, event.target.value)} inputMode={extra.numeric ? "decimal" : undefined} maxLength={extra.max ?? 20} placeholder={extra.hint} autoComplete="off" />
    </label>
  );

  return (
    <form
      className="stock-card stock-card-focus stock-form stock-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2 className="stock-h2">Edit details</h2>
      {field("name", "Name", { max: NAME_MAX })}
      {field("location", "Shelf", { max: LOCATION_MAX })}
      <CategoryPicker id="edit-category" options={categories} value={form.category} onChange={(next) => set("category", next)} />
      <div className="stock-pair stock-pair-fields">
        {field("reorderAt", "Reorder at", { numeric: true })}
        {field("minOrder", "Min order", { numeric: true })}
      </div>
      <div className="stock-stack-tight">
        <div className="stock-pair stock-pair-fields">
          {field("leadTime", "Lead time (days)", { numeric: true, hint: String(defaultLead) })}
          {field("orderUpTo", "Order up to", { numeric: true, hint: "Auto" })}
        </div>
        <p className="stock-muted">Leave blank to use the shop lead time of {defaultLead} days and work out orders from recent use.</p>
      </div>
      {showCost ? field("cost", "Unit cost ($)", { numeric: true }) : null}
      <label className="stock-field">
        <span className="stock-label">Notes</span>
        <textarea className="stock-input stock-textarea stock-textarea-sm" rows={2} maxLength={NOTE_MAX} value={form.note} onChange={(event) => set("note", event.target.value)} />
      </label>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      <div className="stock-buttons">
        <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
          {busy ? "Saving…" : "Save changes"}
        </button>
        <button type="button" onClick={onCancel} className="stock-btn stock-btn-secondary">
          Cancel
        </button>
      </div>
    </form>
  );
}
