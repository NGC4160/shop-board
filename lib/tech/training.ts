export const TRAINER_MODULES = [
  "SP-00",
  "SP-01",
  "SP-02",
  "SP-03",
  "SP-04",
  "SP-05",
  "SP-06",
  "SP-07",
  "SP-08",
  "SP-09",
  "SP-10",
  "SP-11",
  "SP-12",
] as const;

export const CERTIFICATIONS = [
  "Battery diagnostic",
  "7-Point inspection",
  "Curtis scan",
  "Gas engine",
  "Motor electrical",
  "QC and wash",
] as const;

export const BLOCKED_TRAINER_DOCS = ["AP-20", "AP-22", "AP-31", "AP-99", "SP-13", "SP-14"] as const;

export const TRAINER_LESSONS: { id: (typeof TRAINER_MODULES)[number]; title: string; summary: string }[] = [
  { id: "SP-00", title: "Shop safety and bay rules", summary: "PPE, lift points, and how a tech clocks on before work starts." },
  { id: "SP-01", title: "Job intake", summary: "Read the complaint, confirm the cart, and write findings only." },
  { id: "SP-02", title: "Battery basics", summary: "Pack voltage, DOM, resting and load volts, SG, and IR. Use the Battery Diagnostic Handout." },
  { id: "SP-03", title: "7-Point inspection", summary: "Brakes, steering, tires, lights, battery cables, throttle, and chassis." },
  { id: "SP-04", title: "Curtis scan", summary: "Curtis carts need a before scan and an after scan. Non-Curtis carts skip that step." },
  { id: "SP-05", title: "Standard diagnosing", summary: "Verify the complaint, isolate the system, and record the result." },
  { id: "SP-06", title: "Motor electrical integrity", summary: "Follow the approved motor test and record readings in the job note." },
  { id: "SP-07", title: "Gas engine diagnostics", summary: "Use the approved gas checklist. No prices in the note." },
  { id: "SP-08", title: "Parts request", summary: "Check Actual Inventory qty, then request the part on the job." },
  { id: "SP-09", title: "Trimmed QC", summary: "Repair complete, road test, tools cleared, charge, and QC tag to Admin." },
  { id: "SP-10", title: "Pre-delivery wash", summary: "Wash the cart after QC and before pickup." },
  { id: "SP-11", title: "Customer handoff notes", summary: "Front Desk builds the estimate. Techs send findings only." },
  { id: "SP-12", title: "Ready for pickup", summary: "Clock off, confirm status, and leave the cart ready for the desk." },
];

export type SignOff = {
  personId: string;
  certification: string;
  signedBy: string;
  signedAt: number;
};

export type TrainingRecord = {
  personId: string;
  modulesDone: string[];
  retakesOwed: string[];
  safetyHold: boolean;
  nextMondayTest: string;
  signOffs: SignOff[];
};

export function isBlockedTrainerDoc(name: string): boolean {
  return BLOCKED_TRAINER_DOCS.some((code) => name.toUpperCase().includes(code)) || /answer key|pay band|payroll/i.test(name);
}

export function emptyTraining(personId: string): TrainingRecord {
  return {
    personId,
    modulesDone: [],
    retakesOwed: [],
    safetyHold: false,
    nextMondayTest: "",
    signOffs: [],
  };
}

export const MOCK_TRAINING: Record<string, TrainingRecord> = {
  "marlon-gray": {
    personId: "marlon-gray",
    modulesDone: ["SP-00", "SP-01", "SP-02", "SP-03"],
    retakesOwed: [],
    safetyHold: false,
    nextMondayTest: "SP-04",
    signOffs: [
      { personId: "marlon-gray", certification: "7-Point inspection", signedBy: "Ryan White", signedAt: Date.parse("2026-12-01") },
    ],
  },
  "hayden-silva": {
    personId: "hayden-silva",
    modulesDone: ["SP-00", "SP-01"],
    retakesOwed: ["SP-02"],
    safetyHold: false,
    nextMondayTest: "SP-02 retake",
    signOffs: [],
  },
};
