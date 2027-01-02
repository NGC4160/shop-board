import { assignNgcNumbers } from "@/lib/stock/numbers";
import {
  createStockId,
  emptyStockDocument,
  type CrossRef,
  type StockDocument,
  type StockItem,
} from "@/lib/stock/schema";

function item(
  partial: Omit<StockItem, "id" | "ngcNumber" | "crossRefs" | "createdAt" | "updatedAt" | "deletedAt" | "qboItemId" | "photoUrl"> & {
    id?: string;
  },
  now: number,
): StockItem {
  return {
    id: partial.id ?? createStockId(),
    ngcNumber: "",
    kind: partial.kind,
    name: partial.name,
    partNumber: partial.partNumber,
    crossRefs: [],
    barcode: partial.barcode,
    location: partial.location,
    category: partial.category,
    vendor: partial.vendor,
    qtyOnHand: partial.qtyOnHand,
    minOnHand: partial.minOnHand,
    minOrderQty: partial.minOrderQty,
    unitCostCents: partial.unitCostCents,
    photoUrl: "",
    note: partial.note,
    qboItemId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

/** Made-up vendor lines: [vendor, part number, note, on hand]. */
const SAMPLE_REFS: Record<string, [string, string, string, number][]> = {
  "sample-fuse-10a": [
    ["Sample Electric", "SMP-FUSE-10", "OEM", 3],
    ["Example Parts Co", "EX-4410", "Aftermarket", 1],
  ],
  "sample-obrien-cable": [["O'Brien Supply", "OB-48-CBL", "", 3]],
  "sample-jose-filter": [["Sample Motors", "JS-AIR-1", "", 8]],
  "sample-zero-solenoid": [
    ["Sample Electric", "SMP-SOL-1", "OEM", 0],
    ["Sample Electric", "SMP-SOL-0", "Superseded", 0],
  ],
  "sample-degreaser": [["Sample Warehouse", "SMP-DEG-1", "", 5]],
};

/** SAMPLE rows only. Never real shop counts. Used on local, preview, and tests. */
export function sampleStockDocument(now = Date.now()): StockDocument {
  const items: StockItem[] = [
    item(
      {
        id: "sample-fuse-10a",
        kind: "part",
        name: "SAMPLE 10A fuse",
        partNumber: "SMP-FUSE-10",
        barcode: "012345678905",
        location: "Aisle 1 / Bay A / Level 2",
        category: "Electrical",
        vendor: "Sample Electric",
        qtyOnHand: 4,
        minOnHand: 6,
        minOrderQty: 10,
        unitCostCents: 85,
        note: "Test row — not a real count",
      },
      now,
    ),
    item(
      {
        id: "sample-obrien-cable",
        kind: "part",
        name: "O'Brien 48V charge cable 🔋",
        partNumber: "OB-48-CBL",
        barcode: "OB48CBL",
        location: "Aisle 2 / Bay C / Level 1",
        category: "Charging",
        vendor: "O'Brien Supply",
        qtyOnHand: 3,
        minOnHand: 2,
        minOrderQty: 2,
        unitCostCents: 2499,
        note: "Apostrophe, accent-ready name, emoji",
      },
      now,
    ),
    item(
      {
        id: "sample-jose-filter",
        kind: "part",
        name: "José air filter",
        partNumber: "JS-AIR-1",
        barcode: "",
        location: "Work bench",
        category: "Engine",
        vendor: "Sample Motors",
        qtyOnHand: 8,
        minOnHand: 3,
        minOrderQty: 4,
        unitCostCents: 1295,
        note: "",
      },
      now,
    ),
    item(
      {
        id: "sample-zero-solenoid",
        kind: "part",
        name: "SAMPLE solenoid",
        partNumber: "SMP-SOL-1",
        barcode: "SMPSOL1",
        location: "Blue totes",
        category: "Electrical",
        vendor: "Sample Electric",
        qtyOnHand: 0,
        minOnHand: 2,
        minOrderQty: 2,
        unitCostCents: 1875,
        note: "Out of stock sample",
      },
      now,
    ),
    item(
      {
        id: "sample-shop-towels",
        kind: "supply",
        name: "SAMPLE shop towels",
        partNumber: "",
        barcode: "SUPPLYTOWEL",
        location: "Supply closet",
        category: "Cleaning",
        vendor: "Sample Warehouse",
        qtyOnHand: 2,
        minOnHand: 4,
        minOrderQty: 6,
        unitCostCents: 799,
        note: "Expendable — not billed as a parts line",
      },
      now,
    ),
    item(
      {
        id: "sample-degreaser",
        kind: "supply",
        name: "SAMPLE degreaser gallon",
        partNumber: "SMP-DEG-1",
        barcode: "",
        location: "Supply closet",
        category: "Cleaning",
        vendor: "Sample Warehouse",
        qtyOnHand: 5,
        minOnHand: 2,
        minOrderQty: 2,
        unitCostCents: 1450,
        note: "",
      },
      now,
    ),
  ];
  return assignNgcNumbers({
    ...emptyStockDocument(now),
    revision: 1,
    items: items.map((row) => ({
      ...row,
      crossRefs: (SAMPLE_REFS[row.id] ?? []).map(
        ([vendor, partNumber, note, qty], index): CrossRef => ({ id: `${row.id}-ref-${index + 1}`, vendor, partNumber, note, qty, createdAt: now, updatedAt: now, deletedAt: null }),
      ),
    })),
    settings: { blindCount: true, recountAbsDiff: 3, recountPctDiff: 0.25, perVendorCounts: true },
  });
}

export const SAMPLE_IMPORT_CSV = `Location,Item Description,Original Qty,New Count,Min Order,Min On-hand,Part Number,Vendor,Unit Landed Cost,Notes
Aisle 3 / Bay A / Level 1,SAMPLE imported brake pad,0,7,4,2,SMP-BRK-1,Sample Brakes,6.50,Test import only
Aisle 3 / Bay A / Level 1,O'Brien SAMPLE clip,0,12,10,4,OB-CLIP,O'Brien Supply,0.40,Unicode import
`;

export const SAMPLE_SUPPLY_CSV = `Location,Item Description,Original Qty,New Count,Min Order,Min On-hand,Part Number,Vendor,Unit Landed Cost,Notes
Supply closet,SAMPLE imported gloves,0,20,10,8,SMP-GLV,Sample Warehouse,3.25,Expendable test import
`;
