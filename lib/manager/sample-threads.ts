import type { ManagerThread, ThreadDocument } from "@/lib/manager/threads";

const SAMPLE_NOW = Date.parse("2026-12-29T15:00:00.000Z");

function sampleThread(partial: ManagerThread): ManagerThread {
  return partial;
}

/** SAMPLE threads for local and preview. No real customer names. */
export function sampleThreadDocument(): ThreadDocument {
  const jobThread = sampleThread({
    id: "sample-thread-job-173901",
    kind: "job",
    hcpNumber: "173901",
    title: "Job #173901",
    status: "waiting_on_front_desk",
    createdAt: SAMPLE_NOW - 3_600_000,
    updatedAt: SAMPLE_NOW - 600_000,
    createdByPersonId: "service-manager",
    lastReadAt: { "service-manager": SAMPLE_NOW - 600_000 },
    frontDeskTypingUntil: null,
    messages: [
      {
        id: "sample-msg-1",
        body: "SAMPLE: pack looks original. Can Front Desk confirm whether the customer wants the estimate conversation held until management reviews?",
        authorKind: "service_manager",
        authorName: "Service Manager",
        authorPersonId: "service-manager",
        createdAt: SAMPLE_NOW - 3_600_000,
        photos: [],
      },
      {
        id: "sample-msg-2",
        body: "SAMPLE: Front Desk bot drafted a hold note. Office staff still needs management before any customer send.",
        authorKind: "front_desk_bot",
        authorName: "Front Desk bot",
        authorPersonId: null,
        createdAt: SAMPLE_NOW - 1_800_000,
        photos: [],
      },
      {
        id: "sample-msg-3",
        body: "SAMPLE: Holding the customer send. Please add the battery DOM photo when you have it.",
        authorKind: "office_staff",
        authorName: "Christine White",
        authorPersonId: "christine-white",
        createdAt: SAMPLE_NOW - 600_000,
        photos: [],
      },
    ],
  });

  const estimateThread = sampleThread({
    id: "sample-thread-estimate-3258",
    kind: "estimate",
    hcpNumber: "3258",
    title: "Estimate #3258",
    status: "waiting_on_service_manager",
    createdAt: SAMPLE_NOW - 7_200_000,
    updatedAt: SAMPLE_NOW - 300_000,
    createdByPersonId: "service-manager",
    lastReadAt: {},
    frontDeskTypingUntil: null,
    messages: [
      {
        id: "sample-msg-4",
        body: "SAMPLE: estimate 3258 is ready for a shop-side look. No prices in this thread.",
        authorKind: "service_manager",
        authorName: "Service Manager",
        authorPersonId: "service-manager",
        createdAt: SAMPLE_NOW - 7_200_000,
        photos: [],
      },
      {
        id: "sample-msg-5",
        body: "SAMPLE: Front Desk bot needs the service manager to confirm which option the shop recommends. Approvals stay with management.",
        authorKind: "front_desk_bot",
        authorName: "Front Desk bot",
        authorPersonId: null,
        createdAt: SAMPLE_NOW - 300_000,
        photos: [],
      },
    ],
  });

  const generalThread = sampleThread({
    id: "sample-thread-general",
    kind: "general",
    hcpNumber: null,
    title: "Morning shop questions",
    status: "open",
    createdAt: SAMPLE_NOW - 10_800_000,
    updatedAt: SAMPLE_NOW - 10_800_000,
    createdByPersonId: "office-staff",
    lastReadAt: { "office-staff": SAMPLE_NOW - 10_800_000 },
    frontDeskTypingUntil: null,
    messages: [
      {
        id: "sample-msg-6",
        body: "SAMPLE: any carts that should stay off the afternoon pickup list?",
        authorKind: "office_staff",
        authorName: "Office Staff",
        authorPersonId: "office-staff",
        createdAt: SAMPLE_NOW - 10_800_000,
        photos: [],
      },
    ],
  });

  return { version: 1, threads: [jobThread, estimateThread, generalThread] };
}

export function shouldSeedSampleThreads(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.MANAGER_SAMPLE_THREADS === "0") return false;
  if (env.MANAGER_SAMPLE_THREADS === "1") return true;
  if (env.TECH_APP_MOCK === "1") return true;
  if (env.VERCEL_ENV === "preview") return true;
  if (env.VERCEL !== "1") return true;
  return false;
}
