export const TECH_JOB_STATUSES = [
  "In Progress",
  "Waiting on Parts",
  "Ready for QC",
  "Ready for Pickup",
] as const;

export type TechJobStatus = (typeof TECH_JOB_STATUSES)[number];

export const PHOTO_KINDS = [
  "diagnostic",
  "curtis-before",
  "curtis-after",
  "inspection",
  "qc",
] as const;

export type PhotoKind = (typeof PHOTO_KINDS)[number];

export const SEVEN_POINT_ITEMS = [
  { id: "brakes", title: "Brakes hold and stop the cart" },
  { id: "steering", title: "Is the steering straight?" },
  { id: "tires", title: "Tires and wheels are safe" },
  { id: "lights", title: "Lights, horn, and signals work" },
  { id: "battery", title: "Battery and cables are safe" },
  { id: "throttle", title: "Throttle and pedal return" },
  { id: "chassis", title: "Seat, frame, and safety items" },
] as const;

export const QC_ITEMS = [
  { id: "repair", title: "Complaint repair is complete" },
  { id: "road", title: "Road test passed" },
  { id: "tools", title: "Tools and old parts cleared" },
  { id: "charge", title: "Cart left charged or fueled as required" },
  { id: "tag", title: "QC tag turned in to Admin" },
] as const;

export type CheckResult = "pass" | "fail" | "na" | "";

export type ChecklistAnswer = {
  id: string;
  result: CheckResult;
  note: string;
  photoIds: string[];
};

export type ClockSession = {
  personId: string;
  personName: string;
  startedAt: number;
  endedAt: number | null;
};

export type TechPhotoMeta = {
  id: string;
  kind: PhotoKind;
  itemId: string;
  contentType: string;
  createdAt: number;
  personName: string;
};

export type TechJobRecord = {
  jobNumber: string;
  curtisEquipped: boolean | null;
  oemLithium: boolean;
  status: TechJobStatus;
  clock: ClockSession[];
  photos: TechPhotoMeta[];
  inspection: ChecklistAnswer[];
  qc: ChecklistAnswer[];
  updatedAt: number;
};

export function isTechJobStatus(value: string): value is TechJobStatus {
  return (TECH_JOB_STATUSES as readonly string[]).includes(value);
}

export function isPhotoKind(value: string): value is PhotoKind {
  return (PHOTO_KINDS as readonly string[]).includes(value);
}

export function emptyChecklist(items: readonly { id: string }[]): ChecklistAnswer[] {
  return items.map((item) => ({ id: item.id, result: "", note: "", photoIds: [] }));
}

export function emptyJobRecord(jobNumber: string, now = Date.now()): TechJobRecord {
  return {
    jobNumber,
    curtisEquipped: null,
    oemLithium: false,
    status: "In Progress",
    clock: [],
    photos: [],
    inspection: emptyChecklist(SEVEN_POINT_ITEMS),
    qc: emptyChecklist(QC_ITEMS),
    updatedAt: now,
  };
}

export function looksLikeOemLithium(text: string): boolean {
  return /\b(oem\s+lithium|lg\s*chem|factory\s+lithium)\b/i.test(text) || /\btempo\b.*\blithium\b/i.test(text);
}

export function lastNameFromCustomer(customerName: string): string {
  const parts = customerName.trim().split(/\s+/).filter(Boolean);
  return parts.at(-1) ?? "";
}

export function cartScopeUrl(customerName: string, jobNumber: string): string {
  const url = new URL("https://cart-scope.vercel.app/");
  const lastName = lastNameFromCustomer(customerName);
  if (lastName) url.searchParams.set("lastName", lastName);
  if (jobNumber) url.searchParams.set("job", jobNumber);
  return url.toString();
}

export function laborElapsedMs(sessions: ClockSession[], now = Date.now()): number {
  return sessions.reduce((sum, session) => {
    const end = session.endedAt ?? now;
    return sum + Math.max(0, end - session.startedAt);
  }, 0);
}

export function laborMinutes(sessions: ClockSession[], now = Date.now()): number {
  const ms = laborElapsedMs(sessions, now);
  if (ms <= 0) return 0;
  return Math.max(1, Math.round(ms / 60000));
}

export function openSession(sessions: ClockSession[], personId?: string): ClockSession | null {
  return (
    sessions.find((session) => session.endedAt == null && (!personId || session.personId === personId)) ?? null
  );
}

export function curtisPickupBlock(record: TechJobRecord): string | null {
  if (record.curtisEquipped == null) return "Answer whether this cart has a Curtis controller.";
  if (!record.curtisEquipped) return null;
  const kinds = new Set(record.photos.map((photo) => photo.kind));
  if (!kinds.has("curtis-before") || !kinds.has("curtis-after")) {
    return "Curtis carts need a before scan and an after scan before Ready for Pickup.";
  }
  return null;
}

export function formatLaborHours(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}

/** Live clock display. Seconds show only while a session is still open. */
export function formatLaborClock(sessions: ClockSession[], now = Date.now()): string {
  const open = sessions.some((session) => session.endedAt == null);
  if (!open) return formatLaborHours(laborMinutes(sessions, now));
  const totalSec = Math.floor(laborElapsedMs(sessions, now) / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

function answerLine(
  items: readonly { id: string; title: string }[],
  answers: ChecklistAnswer[],
): string[] {
  return items.map((item) => {
    const answer = answers.find((row) => row.id === item.id);
    const result = answer?.result ? answer.result.toUpperCase() : "OPEN";
    const note = answer?.note?.trim() ? ` — ${answer.note.trim()}` : "";
    const photos = answer?.photoIds.length ? ` (${answer.photoIds.length} photo)` : "";
    return `- ${item.title}: ${result}${note}${photos}`;
  });
}

export function formatFindingsNote(input: {
  jobNumber: string;
  customerName: string;
  techName: string;
  record: TechJobRecord;
}): string {
  const lines = [
    "FRONT DESK — build estimate",
    `Job: ${input.jobNumber}`,
    `Customer: ${input.customerName}`,
    `Tech: ${input.techName}`,
    "Group all 7-point findings into one estimate option.",
    "",
    "7-Point Safety Inspection:",
    ...answerLine(SEVEN_POINT_ITEMS, input.record.inspection),
    "",
    "Trimmed QC:",
    ...answerLine(QC_ITEMS, input.record.qc),
  ];
  if (input.record.curtisEquipped) {
    lines.push("", "Curtis cart: before and after scans are required.");
  }
  lines.push("", "This note has no prices. Front Desk builds the estimate.");
  return lines.join("\n");
}

export function formatClockNote(input: {
  jobNumber: string;
  techName: string;
  record: TechJobRecord;
  now?: number;
}): string {
  const minutes = laborMinutes(input.record.clock, input.now);
  return [
    "NGC Tech time summary",
    `Job: ${input.jobNumber}`,
    `Tech: ${input.techName}`,
    `Status: ${input.record.status}`,
    `Labor: ${formatLaborHours(minutes)}`,
    "This note has no prices or pay.",
  ].join("\n");
}

export type BoardTechFeedRow = {
  jobNumber: string;
  status: TechJobStatus;
  laborMinutes: number;
  clockedOn: boolean;
};

export function boardFeedFromRecords(records: TechJobRecord[], now = Date.now()): BoardTechFeedRow[] {
  return records.map((record) => ({
    jobNumber: record.jobNumber,
    status: record.status,
    laborMinutes: laborMinutes(record.clock, now),
    clockedOn: record.clock.some((session) => session.endedAt == null),
  }));
}
