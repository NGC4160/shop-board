import { randomBytes } from "node:crypto";
import type { TechPerson, TechRole } from "@/lib/tech/roster";

export const THREAD_STATUSES = [
  "open",
  "waiting_on_front_desk",
  "waiting_on_service_manager",
  "resolved",
] as const;

export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export const THREAD_STATUS_LABELS: Record<ThreadStatus, string> = {
  open: "Open",
  waiting_on_front_desk: "Waiting on Front Desk",
  waiting_on_service_manager: "Waiting on Service Manager",
  resolved: "Resolved",
};

export const AUTHOR_KINDS = ["service_manager", "front_desk_bot", "office_staff"] as const;
export type AuthorKind = (typeof AUTHOR_KINDS)[number];

export const AUTHOR_KIND_LABELS: Record<AuthorKind, string> = {
  service_manager: "Service Manager",
  front_desk_bot: "Front Desk bot",
  office_staff: "office staff",
};

export const THREAD_KINDS = ["job", "estimate", "general"] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];

export type ThreadPhotoMeta = {
  id: string;
  contentType: string;
  createdAt: number;
};

export type ThreadMessage = {
  id: string;
  body: string;
  authorKind: AuthorKind;
  authorName: string;
  authorPersonId: string | null;
  createdAt: number;
  photos: ThreadPhotoMeta[];
};

export type ManagerThread = {
  id: string;
  kind: ThreadKind;
  hcpNumber: string | null;
  title: string;
  status: ThreadStatus;
  createdAt: number;
  updatedAt: number;
  createdByPersonId: string | null;
  messages: ThreadMessage[];
  lastReadAt: Record<string, number>;
  /** Epoch ms when Front Desk typing expires. Null when the bot is not typing. */
  frontDeskTypingUntil: number | null;
};

export type ThreadDocument = {
  version: 1;
  /** Write counter used to order cached copies. Missing on older documents. */
  revision?: number;
  threads: ManagerThread[];
};

export const GUARDRAIL_NOTE = "Customer sends, pricing and approvals still go through management.";
export const FRONT_DESK_TYPING_TTL_MS = 90_000;
export const FRONT_DESK_TYPING_LABEL = "Front Desk is typing…";

const HCP_NUMBER = /^\d{3,8}(?:-\d{1,3})?$/;

export function emptyThreadDocument(): ThreadDocument {
  return { version: 1, threads: [] };
}

export function isThreadStatus(value: unknown): value is ThreadStatus {
  return typeof value === "string" && (THREAD_STATUSES as readonly string[]).includes(value);
}

export function isThreadKind(value: unknown): value is ThreadKind {
  return typeof value === "string" && (THREAD_KINDS as readonly string[]).includes(value);
}

export function normalizeHcpNumber(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isHcpNumber(value: string): boolean {
  return HCP_NUMBER.test(value);
}

export function newId(): string {
  return randomBytes(12).toString("hex");
}

export function authorKindForPerson(person: Pick<TechPerson, "role">): AuthorKind {
  if (person.role === "office") return "office_staff";
  if (person.role === "admin") return "office_staff";
  return "service_manager";
}

export function authorKindForArea(
  person: Pick<TechPerson, "role">,
  area: "manager" | "office",
): AuthorKind {
  if (area === "office") return "office_staff";
  if (person.role === "admin") return "service_manager";
  return authorKindForPerson(person);
}

export function statusAfterAuthor(kind: AuthorKind): ThreadStatus {
  if (kind === "service_manager") return "waiting_on_front_desk";
  return "waiting_on_service_manager";
}

export function threadTitle(kind: ThreadKind, hcpNumber: string | null, title?: string): string {
  const custom = title?.trim() ?? "";
  if (custom) return custom.slice(0, 120);
  if (kind === "job" && hcpNumber) return `Job #${hcpNumber}`;
  if (kind === "estimate" && hcpNumber) return `Estimate #${hcpNumber}`;
  return "General discussion";
}

export function unreadCount(thread: ManagerThread, personId: string): number {
  const lastRead = thread.lastReadAt[personId] ?? 0;
  return thread.messages.filter(
    (message) => message.createdAt > lastRead && message.authorPersonId !== personId,
  ).length;
}

export function lastMessage(thread: ManagerThread): ThreadMessage | null {
  return thread.messages.at(-1) ?? null;
}

export function needsFrontDeskReply(thread: ManagerThread): boolean {
  if (thread.status === "resolved") return false;
  if (thread.status === "waiting_on_front_desk") return true;
  const last = lastMessage(thread);
  return thread.status === "open" && last?.authorKind === "service_manager";
}

export function publicThread(thread: ManagerThread, personId?: string) {
  return {
    id: thread.id,
    kind: thread.kind,
    hcpNumber: thread.hcpNumber,
    title: thread.title,
    status: thread.status,
    statusLabel: THREAD_STATUS_LABELS[thread.status],
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    unreadCount: personId ? unreadCount(thread, personId) : 0,
    lastMessage: lastMessage(thread)
      ? {
          body: lastMessage(thread)!.body,
          authorKind: lastMessage(thread)!.authorKind,
          authorLabel: AUTHOR_KIND_LABELS[lastMessage(thread)!.authorKind],
          authorName: lastMessage(thread)!.authorName,
          createdAt: lastMessage(thread)!.createdAt,
        }
      : null,
    messages: thread.messages.map((message) => ({
      ...message,
      authorLabel: AUTHOR_KIND_LABELS[message.authorKind],
    })),
    typing: isFrontDeskTyping(thread),
    typingLabel: isFrontDeskTyping(thread) ? FRONT_DESK_TYPING_LABEL : null,
    typingUntil: isFrontDeskTyping(thread) ? thread.frontDeskTypingUntil : null,
  };
}

export function isFrontDeskTyping(thread: Pick<ManagerThread, "frontDeskTypingUntil">, now = Date.now()): boolean {
  return typeof thread.frontDeskTypingUntil === "number" && thread.frontDeskTypingUntil > now;
}

export function setFrontDeskTyping(thread: ManagerThread, typing: boolean, now = Date.now()): ManagerThread {
  return {
    ...thread,
    frontDeskTypingUntil: typing ? now + FRONT_DESK_TYPING_TTL_MS : null,
  };
}

export function clearFrontDeskTyping(thread: ManagerThread): ManagerThread {
  if (thread.frontDeskTypingUntil == null) return thread;
  return { ...thread, frontDeskTypingUntil: null };
}

export function sortThreads(threads: ManagerThread[]): ManagerThread[] {
  return [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
}

export type CreateThreadInput = {
  kind: unknown;
  hcpNumber?: unknown;
  title?: unknown;
  body?: unknown;
};

export function parseCreateThread(input: CreateThreadInput):
  | { ok: true; kind: ThreadKind; hcpNumber: string | null; title: string; body: string }
  | { ok: false; error: string } {
  if (!isThreadKind(input.kind)) return { ok: false, error: "Choose job, estimate, or general" };
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) return { ok: false, error: "Message is required" };
  if (body.length > 4000) return { ok: false, error: "Message is too long" };
  const title = typeof input.title === "string" ? input.title : "";
  if (input.kind === "general") {
    return { ok: true, kind: "general", hcpNumber: null, title: threadTitle("general", null, title), body };
  }
  const hcpNumber = normalizeHcpNumber(input.hcpNumber);
  if (!isHcpNumber(hcpNumber)) {
    return { ok: false, error: "A Housecall Pro job or estimate number is required" };
  }
  return {
    ok: true,
    kind: input.kind,
    hcpNumber,
    title: threadTitle(input.kind, hcpNumber, title),
    body,
  };
}

export function createThreadRecord(
  parsed: { kind: ThreadKind; hcpNumber: string | null; title: string; body: string },
  author: { kind: AuthorKind; name: string; personId: string | null },
  now = Date.now(),
): ManagerThread {
  const threadId = newId();
  const message: ThreadMessage = {
    id: newId(),
    body: parsed.body,
    authorKind: author.kind,
    authorName: author.name,
    authorPersonId: author.personId,
    createdAt: now,
    photos: [],
  };
  return {
    id: threadId,
    kind: parsed.kind,
    hcpNumber: parsed.hcpNumber,
    title: parsed.title,
    status: statusAfterAuthor(author.kind),
    createdAt: now,
    updatedAt: now,
    createdByPersonId: author.personId,
    messages: [message],
    lastReadAt: author.personId ? { [author.personId]: now } : {},
    frontDeskTypingUntil: null,
  };
}

export function appendMessage(
  thread: ManagerThread,
  input: {
    body: string;
    authorKind: AuthorKind;
    authorName: string;
    authorPersonId: string | null;
    photos?: ThreadPhotoMeta[];
  },
  now = Date.now(),
): ManagerThread | string {
  const body = input.body.trim();
  if (!body && !(input.photos && input.photos.length > 0)) return "Message is required";
  if (body.length > 4000) return "Message is too long";
  const message: ThreadMessage = {
    id: newId(),
    body,
    authorKind: input.authorKind,
    authorName: input.authorName,
    authorPersonId: input.authorPersonId,
    createdAt: now,
    photos: input.photos ?? [],
  };
  const lastReadAt = { ...thread.lastReadAt };
  if (input.authorPersonId) lastReadAt[input.authorPersonId] = now;
  return {
    ...thread,
    status: thread.status === "resolved" ? statusAfterAuthor(input.authorKind) : statusAfterAuthor(input.authorKind),
    updatedAt: now,
    messages: [...thread.messages, message],
    lastReadAt,
    frontDeskTypingUntil:
      input.authorKind === "front_desk_bot" ? null : (thread.frontDeskTypingUntil ?? null),
  };
}

export function setThreadStatus(thread: ManagerThread, status: unknown, now = Date.now()): ManagerThread | string {
  if (!isThreadStatus(status)) return "That did not work. Reload the page and try again.";
  return { ...thread, status, updatedAt: now };
}

export function markThreadRead(thread: ManagerThread, personId: string, now = Date.now()): ManagerThread {
  return {
    ...thread,
    lastReadAt: { ...thread.lastReadAt, [personId]: now },
  };
}

export function findThread(doc: ThreadDocument, id: string): ManagerThread | null {
  return doc.threads.find((thread) => thread.id === id) ?? null;
}

export function replaceThread(doc: ThreadDocument, next: ManagerThread): ThreadDocument {
  return {
    ...doc,
    threads: doc.threads.map((thread) => (thread.id === next.id ? next : thread)),
  };
}

export function roleLabel(role: TechRole): string {
  if (role === "service_manager") return "Service Manager";
  if (role === "office") return "office staff";
  if (role === "admin") return "Admin";
  return "Tech";
}
