import type { TechJobDetail, TechJobSummary } from "@/lib/tech/hcp-adapter";
import type { TechStockItem } from "@/lib/tech/inventory";

export const MOCK_JOBS: TechJobSummary[] = [
  {
    hcpId: "mock-job-marlon",
    jobNumber: "173901",
    customerName: "SAMPLE Rivera",
    cart: "Club Car Precedent 48V",
    complaint: "Loses speed on the hill after 9 holes.",
    status: "In Progress",
    assignedTo: ["Marlon Gray"],
    scheduledStart: "2026-12-29T14:00:00.000Z",
  },
  {
    hcpId: "mock-job-hayden",
    jobNumber: "173902",
    customerName: "SAMPLE Chen",
    cart: "EZGO TXT 36V",
    complaint: "No crank. Lights dim.",
    status: "Scheduled",
    assignedTo: ["Hayden Silva"],
    scheduledStart: "2026-12-29T15:30:00.000Z",
  },
  {
    hcpId: "mock-job-unassigned",
    jobNumber: "173903",
    customerName: "SAMPLE Shop Queue",
    cart: "Yamaha Drive 48V",
    complaint: "Charge port is loose.",
    status: "Shop Queue",
    assignedTo: [],
    scheduledStart: null,
  },
];

export const MOCK_JOB_DETAILS: Record<string, TechJobDetail> = {
  "173901": {
    ...MOCK_JOBS[0]!,
    fredNotes: [
      "Fred Tomaro: pack is original 2022. Check DOM and IR before quoting. Gate code SAMPLE should never show.",
    ],
    otherNotes: ["Customer said the cart sat for two weeks."],
    checklist: [
      { id: "c1", title: "Verify pack voltage", done: false },
      { id: "c2", title: "Record battery DOM and IR", done: false },
      { id: "c3", title: "Road test after repair", done: false },
    ],
    approvedWork: true,
  },
  "173902": {
    ...MOCK_JOBS[1]!,
    fredNotes: ["Fred Tomaro: confirm 36V vs 48V before any battery work."],
    otherNotes: [],
    checklist: [{ id: "c4", title: "Load-test the pack", done: false }],
    approvedWork: false,
  },
  "173903": {
    ...MOCK_JOBS[2]!,
    fredNotes: [],
    otherNotes: ["Unassigned shop-queue cart."],
    checklist: [],
    approvedWork: false,
  },
};

export const MOCK_STOCK: TechStockItem[] = [
  { name: "Club Car Precedent brake cable, 39in", location: "Aisle 2- Bay 1", qtyOnHand: 4, partNumber: "CBL-092" },
  { name: "18x8.50-8 tire", location: "Aisle 1- Bay 1- Level 1", qtyOnHand: 2, partNumber: "" },
  { name: "48V solenoid 400A", location: "Aisle 3- Bay 2", qtyOnHand: 1, partNumber: "" },
  { name: "SAMPLE 10A fuse", location: "Aisle 4- Bay 1", qtyOnHand: 0, partNumber: "FUSE-10" },
];
