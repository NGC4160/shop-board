"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type MouseEvent } from "react";
import { focusInPlace } from "@/lib/stock/count-flow";

/** Keeps focus, and so the phone keyboard, in the number field when a button is tapped. */
export function keepFocus(event: MouseEvent) {
  event.preventDefault();
}

export function QtyPad({
  value,
  onChange,
  label,
  inputId,
  onEnter,
  focusKey,
  steady = false,
  manual = false,
  holdFocus = false,
  describedBy,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  inputId: string;
  onEnter?: () => void;
  focusKey?: string | number;
  /** Never move the page on focus unless the field is offscreen. */
  steady?: boolean;
  /** One field among several: no automatic focus, and Enter submits the form as usual. */
  manual?: boolean;
  /** Leave focus where it is when the pad appears. */
  holdFocus?: boolean;
  describedBy?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const current = Number(value);
  const safe = Number.isFinite(current) ? current : 0;

  useEffect(() => {
    const input = inputRef.current;
    if (!input || steady || manual || holdFocus) return;
    input.focus();
    input.select();
  }, [focusKey, inputId, steady, manual, holdFocus]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (input && steady) focusInPlace(input, window, document.activeElement, input.closest("form"));
  }, [focusKey, inputId, steady]);

  const hold = steady ? keepFocus : undefined;

  return (
    <div className="stock-field">
      <label htmlFor={inputId} className="stock-label">
        {label}
      </label>
      <div className="stock-qty">
        <button type="button" aria-label="Decrease quantity" className="stock-step" onMouseDown={hold} onClick={() => onChange(String(Math.max(0, safe - 1)))}>
          <Minus size={24} strokeWidth={2.5} aria-hidden />
        </button>
        <input
          ref={inputRef}
          id={inputId}
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint={steady ? "next" : undefined}
          aria-describedby={describedBy}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !manual) {
              event.preventDefault();
              onEnter?.();
            }
          }}
          className="stock-input stock-qty-input"
        />
        <button type="button" aria-label="Increase quantity" className="stock-step" onMouseDown={hold} onClick={() => onChange(String(safe + 1))}>
          <Plus size={24} strokeWidth={2.5} aria-hidden />
        </button>
      </div>
    </div>
  );
}
