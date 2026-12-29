import { scrubOfficeBleed } from "@/lib/tech/scrub";

export type SopDoc = {
  id: string;
  title: string;
  section: string;
  body: string;
  driveFileId: string;
  checklistKeys: string[];
};

export const BLOCKED_SOP =
  /\b(archived|archive|hiring|markup|estimate|pay|payroll|wage|salary|hr\b|answer key|ap-20|ap-22|ap-31|ap-99|sp-13|sp-14)\b/i;

export const APPROVED_SOP_MATCHERS: { id: string; section: string; pattern: RegExp; checklistKeys: string[] }[] = [
  { id: "tech-sop", section: "Technician SOP", pattern: /technician[_\s-]*sop/i, checklistKeys: ["tech-sop"] },
  { id: "battery-handout", section: "Battery Diagnostic Handout", pattern: /battery diagnostic handout/i, checklistKeys: ["battery", "dom", "ir", "sg"] },
  { id: "seven-point", section: "7-Point Inspection", pattern: /forms[_\s-]*checklists|7[-\s]?point/i, checklistKeys: ["brakes", "steering", "tires", "lights", "battery", "throttle", "chassis"] },
  { id: "qc", section: "Trimmed QC", pattern: /pre-delivery qc|trimmed qc/i, checklistKeys: ["repair", "road", "tools", "charge", "tag"] },
  { id: "motor", section: "Motor Electrical Integrity Test", pattern: /motor electrical integrity/i, checklistKeys: ["motor"] },
  { id: "gas", section: "Gas Engine Diagnostics", pattern: /gas engine diagnostics/i, checklistKeys: ["gas"] },
  { id: "diagnose", section: "Standard Diagnosing Test Process", pattern: /standard diagnosing/i, checklistKeys: ["diagnose"] },
  { id: "wash", section: "Pre-Delivery Wash", pattern: /pre-delivery wash/i, checklistKeys: ["wash"] },
];

export function sopIdForChecklistItem(field: "inspection" | "qc" | "battery", itemId: string): string {
  if (field === "qc") return "qc";
  if (field === "battery") return "battery-handout";
  if (itemId === "battery") return "seven-point";
  return "seven-point";
}

export const MOCK_SOPS: SopDoc[] = [
  {
    id: "tech-sop",
    title: "NGC Technician SOP",
    section: "Technician SOP",
    body: "SAMPLE SOP. Confirm the complaint, record findings, and write a job note. Do not quote prices.",
    driveFileId: "",
    checklistKeys: ["tech-sop"],
  },
  {
    id: "battery-handout",
    title: "NGC Technician Battery Diagnostic Handout",
    section: "Battery Diagnostic Handout",
    body: "SAMPLE handout. Record pack voltage, each battery DOM, resting and load voltage, SG, and IR. Flag DOM spread over 12 months and IR spread over 0.5 mOhm.",
    driveFileId: "",
    checklistKeys: ["battery", "dom", "ir", "sg"],
  },
  {
    id: "seven-point",
    title: "NGC 7-Point Inspection",
    section: "7-Point Inspection",
    body: "SAMPLE 7-point. Check brakes, steering, tires, lights, battery cables, throttle return, and chassis. Record whether the steering is straight.",
    driveFileId: "",
    checklistKeys: ["brakes", "steering", "tires", "lights", "battery", "throttle", "chassis"],
  },
  {
    id: "qc",
    title: "NGC Trimmed QC",
    section: "Trimmed QC",
    body: "SAMPLE QC. Confirm the repair, road test, cleared tools, charge, and that the QC tag went to Admin.",
    driveFileId: "",
    checklistKeys: ["repair", "road", "tools", "charge", "tag"],
  },
  {
    id: "motor",
    title: "Motor Electrical Integrity Test",
    section: "Motor Electrical Integrity Test",
    body: "SAMPLE motor test. Follow the approved motor electrical integrity procedure and record readings in the job note.",
    driveFileId: "",
    checklistKeys: ["motor"],
  },
  {
    id: "gas",
    title: "Gas Engine Diagnostics Checklist",
    section: "Gas Engine Diagnostics",
    body: "SAMPLE gas checklist. Use the approved gas engine diagnostic steps. No prices.",
    driveFileId: "",
    checklistKeys: ["gas"],
  },
  {
    id: "diagnose",
    title: "Standard Diagnosing Test Process",
    section: "Standard Diagnosing Test Process",
    body: "SAMPLE diagnose process. Verify the complaint, isolate the system, and record the result.",
    driveFileId: "",
    checklistKeys: ["diagnose"],
  },
  {
    id: "wash",
    title: "Pre-Delivery Wash",
    section: "Pre-Delivery Wash",
    body: "SAMPLE wash. Clean the cart before pickup after QC is complete.",
    driveFileId: "",
    checklistKeys: ["wash"],
  },
];

export function isBlockedSopName(name: string): boolean {
  return BLOCKED_SOP.test(name);
}

export function matchApprovedSop(name: string) {
  if (isBlockedSopName(name)) return null;
  return APPROVED_SOP_MATCHERS.find((row) => row.pattern.test(name)) ?? null;
}

export function searchSops(docs: SopDoc[], query: string): SopDoc[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return docs;
  return docs.filter((doc) => `${doc.title} ${doc.section} ${doc.body}`.toLowerCase().includes(needle));
}

export function sopForChecklistKey(docs: SopDoc[], key: string): SopDoc | null {
  return docs.find((doc) => doc.checklistKeys.includes(key)) ?? null;
}

export function cleanSopBody(body: string): string {
  return scrubOfficeBleed(body).slice(0, 12000);
}
