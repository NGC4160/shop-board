"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { categoryProblem, cleanCategory, findCategory, NO_CATEGORY } from "@/lib/stock/category-list";
import { CATEGORY_MAX } from "@/lib/stock/schema";

/** Choose a category from the list, or type a new one. */
export function CategoryPicker({
  id,
  label = "Category",
  options,
  value,
  onChange,
  blankLabel = NO_CATEGORY,
  startOpen = false,
  changed = false,
  describedBy,
  saveWord = "save",
}: {
  id: string;
  label?: string;
  options: readonly string[];
  value: string;
  onChange: (next: string) => void;
  blankLabel?: string;
  startOpen?: boolean;
  changed?: boolean;
  describedBy?: string;
  saveWord?: string;
}) {
  const [open, setOpen] = useState(startOpen);
  const [typing, setTyping] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const known = findCategory(options, value);
  // A name that is not on the list yet, such as one from an import, stays selectable.
  const extra = !typing && value.trim() && !known ? cleanCategory(value) : "";
  const current = known ?? extra;
  const problem = typing && value.trim() ? categoryProblem(value) : "";

  const choice = (name: string, text: string) => {
    const on = !typing && current === name;
    return (
      <li key={name}>
        <button
          type="button"
          className="stock-choice"
          aria-pressed={on}
          onClick={() => {
            setTyping(false);
            setOpen(false);
            onChange(name);
            toggle.current?.focus();
          }}
        >
          <span>{text}</span>
          {on ? <Check size={18} strokeWidth={3} aria-hidden /> : null}
        </button>
      </li>
    );
  };

  return (
    <div
      className="stock-field"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        toggle.current?.focus();
      }}
    >
      <label className="stock-label" htmlFor={id} id={`${id}-label`}>
        {label}
      </label>
      <button
        ref={toggle}
        id={id}
        type="button"
        className={changed ? "stock-input stock-input-changed stock-chooser" : "stock-input stock-chooser"}
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-describedby={describedBy}
        onClick={() => setOpen(!open)}
      >
        <span id={`${id}-value`}>{typing ? "New category" : extra ? `${extra} (new)` : current || blankLabel}</span>
        <ChevronDown size={20} aria-hidden />
      </button>
      {open ? (
        <div id={`${id}-list`} className="stock-choices" role="group" aria-labelledby={`${id}-label`}>
          <ul>
            {choice("", blankLabel)}
            {options.map((name) => choice(name, name))}
            {extra ? choice(extra, `${extra} (new)`) : null}
          </ul>
          <button
            type="button"
            className="stock-choice stock-choice-new"
            onClick={() => {
              setTyping(true);
              setOpen(false);
              onChange("");
            }}
          >
            <Plus size={18} strokeWidth={3} aria-hidden />
            New category
          </button>
        </div>
      ) : null}
      {typing ? (
        <>
          <input
            aria-label="New category name"
            className="stock-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="New category name"
            maxLength={CATEGORY_MAX}
            autoComplete="off"
            autoCapitalize="sentences"
            aria-invalid={problem ? true : undefined}
            autoFocus
          />
          <p className={problem ? "stock-muted stock-text-err" : "stock-muted"}>
            {problem || (known ? `${known} is already on the list and will be used.` : `It is added to the list when you ${saveWord}.`)}
          </p>
        </>
      ) : null}
    </div>
  );
}
