export const SYSTEM_VOLTAGES = [36, 48, 72] as const;
export type SystemVoltage = (typeof SYSTEM_VOLTAGES)[number];

export const BATTERY_CHEMISTRIES = ["flooded", "lifepo4"] as const;
export type BatteryChemistry = (typeof BATTERY_CHEMISTRIES)[number];

export type BatteryReading = {
  label: string;
  manufacturedOn: string;
  restingVolts: number | null;
  loadVolts: number | null;
  specificGravity: number | null;
  irMilliOhm: number | null;
};

export type BatteryTestInput = {
  jobNumber: string;
  customerName: string;
  systemVoltage: SystemVoltage;
  chemistry: BatteryChemistry;
  batteryVolts: 6 | 8 | 12;
  packVolts: number | null;
  readings: BatteryReading[];
  notes: string;
};

export type BatteryFlag = {
  level: "ok" | "watch" | "fail";
  code: string;
  message: string;
};

const MONTH_MS = 30.4375 * 24 * 60 * 60 * 1000;

function parseDom(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const iso = Date.parse(trimmed.length === 7 ? `${trimmed}-01` : trimmed);
  return Number.isFinite(iso) ? iso : null;
}

function spread(values: number[]): number | null {
  if (values.length < 2) return null;
  return Math.max(...values) - Math.min(...values);
}

function leadAcidBand(volts: number, batteryVolts: 6 | 8 | 12): BatteryFlag | null {
  if (batteryVolts === 12) {
    if (volts < 10.5) {
      return { level: "fail", code: "la-12-low", message: `${volts.toFixed(2)} V is below the 12 V recovery floor.` };
    }
    return null;
  }
  const six = batteryVolts === 6;
  if (volts < 4) {
    return {
      level: "fail",
      code: "la-extreme",
      message: `${volts.toFixed(2)} V is below 4.00 V — probable severe cell damage (Handout).`,
    };
  }
  if ((six && volts < 5.0) || (!six && volts < 6.7)) {
    return {
      level: "fail",
      code: "la-condemn",
      message: `${volts.toFixed(2)} V is in the replace-rather-than-revive band after charge (Handout).`,
    };
  }
  if ((six && volts < 5.75) || (!six && volts < 7.67)) {
    return {
      level: "watch",
      code: "la-deep",
      message: `${volts.toFixed(2)} V is severely discharged. Controlled recovery only.`,
    };
  }
  return null;
}

function lithiumPackBand(packVolts: number, systemVoltage: SystemVoltage): BatteryFlag | null {
  if (systemVoltage === 72) return null;
  const condemn = systemVoltage === 48 ? 29.6 : 22.2;
  const watch = systemVoltage === 48 ? 36.8 : 27.6;
  if (packVolts < condemn) {
    return {
      level: "fail",
      code: "li-pack-low",
      message: `Pack ${packVolts.toFixed(1)} V is in the likely permanent-damage zone (Handout). Cell voltages are still required.`,
    };
  }
  if (packVolts < watch) {
    return {
      level: "watch",
      code: "li-pack-deep",
      message: `Pack ${packVolts.toFixed(1)} V is deeply discharged. Read every cell before a recovery decision.`,
    };
  }
  return null;
}

/** NGC matched-pack + Handout flags. Does not invent missing readings. */
export function flagBatteryTest(input: BatteryTestInput, now = Date.now()): BatteryFlag[] {
  const flags: BatteryFlag[] = [];
  const readings = input.readings.filter((row) => row.label.trim());

  const doms = readings.map((row) => parseDom(row.manufacturedOn)).filter((value): value is number => value != null);
  if (doms.length >= 2) {
    const months = (Math.max(...doms) - Math.min(...doms)) / MONTH_MS;
    if (months > 12) {
      flags.push({
        level: "fail",
        code: "dom-spread",
        message: `DOM spread is ${months.toFixed(1)} months. NGC matched-pack standard is 12 months.`,
      });
    }
  }
  for (const row of readings) {
    const dom = parseDom(row.manufacturedOn);
    if (dom != null && (now - dom) / MONTH_MS > 12) {
      flags.push({
        level: "watch",
        code: "dom-age",
        message: `${row.label} DOM is older than 12 months.`,
      });
    }
  }

  const irs = readings.map((row) => row.irMilliOhm).filter((value): value is number => value != null);
  const irSpread = spread(irs);
  if (irSpread != null && irSpread > 0.5) {
    flags.push({
      level: "fail",
      code: "ir-spread",
      message: `IR spread is ${irSpread.toFixed(2)} mΩ. NGC matched-pack standard is 0.5 mΩ.`,
    });
  }

  if (input.chemistry === "flooded") {
    for (const row of readings) {
      if (row.restingVolts != null) {
        const band = leadAcidBand(row.restingVolts, input.batteryVolts);
        if (band) flags.push({ ...band, message: `${row.label}: ${band.message}` });
      }
      if (row.specificGravity != null && row.specificGravity < 1.225) {
        flags.push({
          level: "watch",
          code: "sg-low",
          message: `${row.label} SG ${row.specificGravity.toFixed(3)} is below 1.225.`,
        });
      }
    }
    const sgs = readings.map((row) => row.specificGravity).filter((value): value is number => value != null);
    const sgSpread = spread(sgs);
    if (sgSpread != null && sgSpread > 0.05) {
      flags.push({
        level: "fail",
        code: "sg-spread",
        message: `SG spread is ${sgSpread.toFixed(3)}. Crown replace guidance is more than 0.050.`,
      });
    }
    const rest = readings.map((row) => row.restingVolts).filter((value): value is number => value != null);
    const restSpread = spread(rest);
    if (restSpread != null && restSpread > 0.3) {
      flags.push({
        level: "watch",
        code: "ocv-spread",
        message: `Resting voltage spread is ${restSpread.toFixed(2)} V. Trojan flags more than 0.3 V after rest.`,
      });
    }
  } else if (input.packVolts != null) {
    const band = lithiumPackBand(input.packVolts, input.systemVoltage);
    if (band) flags.push(band);
  }

  if (flags.length === 0) {
    flags.push({
      level: "ok",
      code: "in-spec",
      message: "No NGC matched-pack or Handout flag on the readings entered.",
    });
  }
  return flags;
}

export function formatBatteryNote(input: BatteryTestInput, flags: BatteryFlag[], techName: string): string {
  const lines = [
    "NGC Battery Test Summary",
    `Job: ${input.jobNumber}`,
    `Customer: ${input.customerName}`,
    `Tech: ${techName}`,
    `System: ${input.systemVoltage} V ${input.chemistry === "lifepo4" ? "LiFePO4" : "flooded lead-acid"}`,
    input.packVolts != null ? `Pack voltage: ${input.packVolts.toFixed(2)} V` : "Pack voltage: —",
    "",
    "Readings:",
  ];
  for (const row of input.readings) {
    lines.push(
      [
        row.label,
        row.manufacturedOn ? `DOM ${row.manufacturedOn}` : "DOM —",
        row.restingVolts != null ? `rest ${row.restingVolts.toFixed(2)} V` : "rest —",
        row.loadVolts != null ? `load ${row.loadVolts.toFixed(2)} V` : "load —",
        row.specificGravity != null ? `SG ${row.specificGravity.toFixed(3)}` : null,
        row.irMilliOhm != null ? `IR ${row.irMilliOhm.toFixed(2)} mΩ` : "IR —",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  lines.push("", "Flags:");
  for (const flag of flags) {
    lines.push(`- [${flag.level}] ${flag.message}`);
  }
  if (input.notes.trim()) {
    lines.push("", `Tech notes: ${input.notes.trim()}`);
  }
  lines.push("", "Front Desk: use these measurements in the battery estimate summary. Quote lead-acid and lithium options with the right deposit. This note has no prices.");
  return lines.join("\n");
}
