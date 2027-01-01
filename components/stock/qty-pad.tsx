"use client";

export function QtyPad({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
}) {
  const current = Number(value);
  const safe = Number.isFinite(current) ? current : 0;
  return (
    <div>
      <p className="text-sm text-[#31427a]">{label}</p>
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          className="h-16 w-16 rounded-xl border-2 border-[#182b6d] bg-white text-3xl"
          onClick={() => onChange(String(Math.max(0, safe - 1)))}
        >
          −
        </button>
        <input
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-16 flex-1 rounded-xl px-3 text-center text-3xl font-semibold"
        />
        <button
          type="button"
          className="h-16 w-16 rounded-xl border-2 border-[#182b6d] bg-white text-3xl"
          onClick={() => onChange(String(safe + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}
