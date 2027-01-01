"use client";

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
    <div>
      <label htmlFor={inputId} className="text-base font-semibold text-[#182b6d]">
        {label}
      </label>
      <div className="stock-qty mt-2">
        <button
          type="button"
          aria-label="Decrease quantity"
          className="stock-step"
          onClick={() => onChange(String(Math.max(0, safe - 1)))}
        >
          −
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
          className="stock-qty-input"
        />
        <button
          type="button"
          aria-label="Increase quantity"
          className="stock-step"
          onClick={() => onChange(String(safe + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}
