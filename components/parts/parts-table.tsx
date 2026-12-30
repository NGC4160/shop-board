"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import {
  PART_CARRIERS,
  PART_STATUS_CHIP,
  PART_STATUSES,
  destinationLabel,
  trackingUrl,
  type PartLine,
} from "@/lib/parts";
import { DESTINATION_TYPES, type DestinationType } from "@/lib/validate-parts";
import {
  expectedDateUrgency,
  formatExpectedDate,
  normalizeExpectedDate,
} from "@/lib/parts-expected-date";
import { cn } from "@/lib/utils";

type PartsTableProps = {
  parts: PartLine[];
  onChange: (id: string, patch: Partial<PartLine>) => boolean;
  onRemove: (part: PartLine) => void;
};

export function PartsTable({ parts, onChange, onRemove }: PartsTableProps) {
  return (
    <table className="parts-sheet text-left">
      <colgroup>
        <col className="parts-col-index" />
        <col className="parts-col-destination" />
        <col className="parts-col-job" />
        <col className="parts-col-part" />
        <col className="parts-col-vendor" />
        <col className="parts-col-status" />
        <col className="parts-col-tracking" />
        <col className="parts-col-date" />
        <col className="parts-col-note" />
      </colgroup>
      <thead className="text-sm">
        <tr>
          <th scope="col" className="board-sticky-index-head border-b border-r border-border px-0 py-1">
            <span className="inline-flex h-9 w-full items-center justify-center text-xs font-semibold tracking-wide text-muted">
              #
            </span>
          </th>
          <th className="board-sticky-head border-b border-r border-border px-1 py-1">
            <ColumnLabel>Destination</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-r border-border px-1 py-1">
            <ColumnLabel>Job number</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-r border-border px-1 py-1">
            <ColumnLabel>Part</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-border px-1 py-1">
            <ColumnLabel>Vendor</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-border px-1 py-1">
            <ColumnLabel>Status</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-border px-1 py-1">
            <ColumnLabel>Tracking</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-border px-1 py-1">
            <ColumnLabel>Expected</ColumnLabel>
          </th>
          <th className="board-sticky-head border-b border-border px-1 py-1">
            <ColumnLabel>Note</ColumnLabel>
          </th>
        </tr>
      </thead>
      <tbody>
        {parts.map((part, index) => {
          const rowNumber = index + 1;
          return (
            <tr key={part.id} className="align-top" data-part-id={part.id} data-board-row={rowNumber}>
              <td className="board-sticky-index border-r border-b border-border px-0 py-1">
                <span className="board-row-index" aria-label={`Parts row ${rowNumber}`}>
                  {rowNumber}
                </span>
              </td>
              <td className="border-r border-b border-border px-1 py-1">
                <div className="flex min-w-0 items-start gap-1">
                  <DestinationField part={part} onChange={onChange} />
                  <button
                    type="button"
                    onClick={() => onRemove(part)}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-sm text-subtle hover:bg-surface-3 hover:text-danger"
                    title="Remove from parts board"
                    aria-label={`Remove ${destinationLabel(part) || "part"} from the parts board`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </td>
              <td className="border-r border-b border-border px-1 py-1">
                <TextField
                  label="Job number"
                  value={part.jobNumber}
                  placeholder="Job #"
                  className="font-mono"
                  onCommit={(jobNumber) => onChange(part.id, { jobNumber })}
                />
              </td>
              <td className="border-r border-b border-border px-1 py-1">
                <TextField
                  label="Part description"
                  value={part.partDescription}
                  placeholder="Part"
                  multiline
                  onCommit={(partDescription) => onChange(part.id, { partDescription })}
                />
              </td>
              <td className="border-b border-border px-1 py-1">
                <TextField
                  label="Vendor"
                  value={part.vendor}
                  placeholder="Vendor"
                  onCommit={(vendor) => onChange(part.id, { vendor })}
                />
              </td>
              <td className="border-b border-border px-1 py-1">
                <select
                  aria-label="Status"
                  value={part.status}
                  onChange={(event) => onChange(part.id, { status: event.target.value as PartLine["status"] })}
                  className={cn(
                    "board-select h-11 w-full min-w-0 rounded-sm border border-border bg-background px-2.5 text-base font-semibold",
                    PART_STATUS_CHIP[part.status],
                  )}
                >
                  {PART_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </td>
              <td className="border-b border-border px-1 py-1">
                <TrackingField part={part} onChange={onChange} />
              </td>
              <td className="border-b border-border px-1 py-1">
                <ExpectedDateField part={part} onChange={onChange} />
              </td>
              <td className="border-b border-border px-1 py-1">
                <TextField
                  label="Note"
                  value={part.note}
                  placeholder="Note"
                  onCommit={(note) => onChange(part.id, { note })}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function DestinationField({
  part,
  onChange,
}: {
  part: PartLine;
  onChange: (id: string, patch: Partial<PartLine>) => boolean;
}) {
  const [type, setType] = useState<DestinationType>(part.destinationType);
  const [name, setName] = useState(part.destinationName);
  const [seenType, setSeenType] = useState(part.destinationType);
  const [seenName, setSeenName] = useState(part.destinationName);

  if (part.destinationType !== seenType || part.destinationName !== seenName) {
    setSeenType(part.destinationType);
    setSeenName(part.destinationName);
    setType(part.destinationType);
    setName(part.destinationName);
  }

  const commitType = (nextType: DestinationType) => {
    setType(nextType);
    if (nextType === "Inventory") {
      setName("");
      onChange(part.id, {
        destinationType: "Inventory",
        destinationName: "",
        customerName: "Inventory",
      });
      return;
    }
    const trimmed = name.replace(/\s+/g, " ").trim();
    if (!trimmed) return;
    onChange(part.id, {
      destinationType: nextType,
      destinationName: trimmed,
      customerName: trimmed,
    });
  };

  const commitName = (raw: string) => {
    const next = raw.replace(/\s+/g, " ").trim();
    if (!next || type === "Inventory") {
      setName(part.destinationName);
      return;
    }
    setName(next);
    if (next === part.destinationName && type === part.destinationType) return;
    onChange(part.id, {
      destinationType: type,
      destinationName: next,
      customerName: next,
    });
  };

  const named = type === "Customer" || type === "Other";

  return (
    <div className="grid min-w-0 flex-1 gap-1">
      <select
        aria-label="Destination type"
        value={type}
        onChange={(event) => commitType(event.target.value as DestinationType)}
        className="board-select h-11 w-full min-w-0 rounded-sm border border-border bg-background px-2.5 text-base font-semibold"
      >
        {DESTINATION_TYPES.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {named ? (
        <TextField
          label="Destination name"
          value={name}
          placeholder={type === "Customer" ? "Customer" : "Name"}
          className="font-semibold"
          onCommit={commitName}
        />
      ) : null}
    </div>
  );
}

function ColumnLabel({ children }: { children: string }) {
  return (
    <span className="flex min-h-9 w-full items-center px-1.5">
      <span className="min-w-0 whitespace-normal text-xs font-semibold leading-tight tracking-wide text-muted uppercase">
        {children}
      </span>
    </span>
  );
}

function TextField({
  label,
  value,
  placeholder,
  className,
  multiline = false,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder: string;
  className?: string;
  multiline?: boolean;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const areaRef = useRef<HTMLTextAreaElement>(null);

  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    if (typeof CSS !== "undefined" && CSS.supports("field-sizing", "content")) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  }, [draft]);

  const commit = (raw: string) => {
    const next = raw.replace(/\s+/g, " ").trim();
    setDraft(next);
    if (next !== value) onCommit(next);
  };

  if (multiline) {
    return (
      <textarea
        ref={areaRef}
        aria-label={label}
        value={draft}
        placeholder={placeholder}
        rows={1}
        autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(event.currentTarget.value);
            event.currentTarget.blur();
          }
        }}
        className={cn(
          "parts-description min-w-0 w-full rounded-sm border border-border bg-background px-2.5 py-2.5 text-base text-foreground",
          className,
        )}
      />
    );
  }

  return (
    <input
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      autoComplete="off"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => commit(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          commit(event.currentTarget.value);
          event.currentTarget.blur();
        }
      }}
      className={cn(
        "h-11 min-w-0 w-full rounded-sm border border-border bg-background px-2.5 text-base text-foreground",
        className,
      )}
    />
  );
}

function TrackingField({
  part,
  onChange,
}: {
  part: PartLine;
  onChange: (id: string, patch: Partial<PartLine>) => boolean;
}) {
  const href = trackingUrl(part.carrier, part.trackingNumber);

  return (
    <div className="grid min-w-0 gap-1">
      <select
        aria-label="Carrier"
        value={part.carrier}
        onChange={(event) => onChange(part.id, { carrier: event.target.value as PartLine["carrier"] })}
        className="board-select h-11 w-full min-w-0 rounded-sm border border-border bg-background px-2.5 text-base text-foreground"
      >
        <option value="">Carrier</option>
        {PART_CARRIERS.map((carrier) => (
          <option key={carrier} value={carrier}>
            {carrier}
          </option>
        ))}
      </select>
      <TextField
        label="Tracking number"
        value={part.trackingNumber}
        placeholder="Tracking #"
        className="font-mono"
        onCommit={(trackingNumber) => onChange(part.id, { trackingNumber })}
      />
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="truncate px-1 text-sm font-semibold text-accent underline-offset-2 hover:underline"
        >
          Track {part.carrier || "package"}
        </a>
      ) : null}
    </div>
  );
}

function ExpectedDateField({
  part,
  onChange,
}: {
  part: PartLine;
  onChange: (id: string, patch: Partial<PartLine>) => boolean;
}) {
  const iso = normalizeExpectedDate(part.expectedDate);
  const readable = formatExpectedDate(iso);
  const urgency = expectedDateUrgency({ status: part.status, expectedDate: iso });
  const urgencyLabel = urgency === "overdue" ? "Overdue" : urgency === "due-today" ? "Due today" : "";

  return (
    <div className="parts-expected grid min-w-0 gap-1">
      {readable ? (
        <p
          className={cn(
            "parts-expected-label px-0.5 text-sm font-semibold leading-tight",
            urgency === "overdue" && "text-danger",
            urgency === "due-today" && "text-accent",
          )}
        >
          {readable}
          {urgencyLabel ? ` · ${urgencyLabel}` : ""}
        </p>
      ) : null}
      <div className="flex min-w-0 items-center gap-1">
        <input
          type="date"
          aria-label="Expected date"
          title={readable || "Expected date"}
          value={iso}
          onChange={(event) => onChange(part.id, { expectedDate: event.target.value })}
          className={cn(
            "board-date parts-expected-input h-11 w-full rounded-sm border bg-background px-2 text-base",
            urgency === "overdue"
              ? "border-danger"
              : urgency === "due-today"
                ? "border-accent"
                : "border-border",
          )}
        />
        {iso ? (
          <button
            type="button"
            onClick={() => onChange(part.id, { expectedDate: "" })}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-sm border border-border"
            title="Clear expected date"
          >
            <X className="size-4" />
            <span className="sr-only">Clear expected date</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
