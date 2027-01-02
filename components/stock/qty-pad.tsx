"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef } from "react";

export function QtyPad({
  value,
  onChange,
  label,
  inputId,
  onEnter,
  focusKey,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  inputId: string;
  onEnter?: () => void;
  focusKey?: string | number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const current = Number(value);
  const safe = Number.isFinite(current) ? current : 0;

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [focusKey, inputId]);

  return (
    <div className="stock-field">
      <label htmlFor={inputId} className="stock-label">
        {label}
      </label>
      <div className="stock-qty">
        <button type="button" aria-label="Decrease quantity" className="stock-step" onClick={() => onChange(String(Math.max(0, safe - 1)))}>
          <Minus size={24} strokeWidth={2.5} aria-hidden />
        </button>
        <input
          ref={inputRef}
          id={inputId}
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onEnter?.();
            }
          }}
          className="stock-input stock-qty-input"
        />
        <button type="button" aria-label="Increase quantity" className="stock-step" onClick={() => onChange(String(safe + 1))}>
          <Plus size={24} strokeWidth={2.5} aria-hidden />
        </button>
      </div>
    </div>
  );
}
