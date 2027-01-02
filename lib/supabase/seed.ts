import { createItem, type ItemDraft } from "@/lib/stock/catalog";
import { migrateStockDocument } from "@/lib/stock/migrations";
import { sampleStockDocument } from "@/lib/stock/sample";
import { lineLabel, ngcCounters, withCrossRefs } from "@/lib/stock/numbers";
import { emptyStockDocument, type NgcCounters, type StockDocument, type StockKind } from "@/lib/stock/schema";
import { DOC_KEYS, openTarget, storedDoc, writeOrFail, type Doc, type Log } from "@/lib/supabase/cli";
import { countDoc, verifyStored } from "@/lib/supabase/import";
import { docChecksum } from "@/lib/supabase/json";

type Row = [kind: StockKind, name: string, category: string, bin: string, qty: number, reorder: number, order: number, cents: number];

const ROWS: Row[] = [
  ["part", "10A blade fuse", "Electrical", "TEST Bin A1", 4, 10, 25, 85],
  ["part", "48V solenoid", "Electrical", "TEST Bin A2", 3, 2, 2, 2450],
  ["part", "Micro switch", "Electrical", "TEST Bin A3", 0, 3, 5, 975],
  ["part", "Battery cable 6 gauge", "Electrical", "TEST Bin A4", 12, 6, 10, 640],
  ["part", "Charge receptacle", "Charging", "TEST Bin B1", 2, 2, 2, 3895],
  ["part", "Brake shoe set", "Brakes", "TEST Bin B2", 5, 3, 4, 3200],
  ["part", "Tie rod end", "Steering", "TEST Bin B3", 6, 4, 4, 1875],
  ["part", "Air filter", "Engine", "TEST Bin C1", 8, 4, 6, 1295],
  ["part", "Spark plug", "Engine", "TEST Bin C2", 15, 8, 12, 425],
  ["part", "Drive belt", "Engine", "TEST Bin C3", 1, 2, 3, 4650],
  ["supply", "Shop towels", "Cleaning", "TEST Shelf S1", 3, 6, 12, 799],
  ["supply", "Degreaser gallon", "Cleaning", "TEST Shelf S1", 4, 2, 2, 1450],
  ["supply", "Nitrile gloves box", "Safety", "TEST Shelf S2", 7, 5, 10, 1150],
  ["supply", "Zip ties bag", "Hardware", "TEST Shelf S2", 9, 4, 5, 550],
  ["supply", "Dielectric grease tube", "Lubricants", "TEST Shelf S3", 2, 3, 6, 625],
];

const actor = { id: "seed-test-stock", name: "TEST seed script", role: "admin" };
const number = (index: number) => String(index + 1).padStart(2, "0");

/** Fifteen made-up items. Every name, part number, barcode, and bin says TEST. */
export function testStockDocument(now = Date.now(), startRevision = 0, counters: NgcCounters = { part: 0, supply: 0 }): StockDocument {
  let doc: StockDocument = { ...emptyStockDocument(now), revision: startRevision, ngcCounters: counters };
  ROWS.forEach(([kind, name, category, location, qtyOnHand, minOnHand, minOrderQty, unitCostCents], index) => {
    const id = `test-item-${number(index)}`;
    const draft: ItemDraft = {
      kind,
      name: `TEST ${name}`,
      partNumber: `TEST-${number(index)}`,
      barcode: `TEST${number(index)}`,
      location,
      category,
      vendor: "TEST Vendor",
      // The first part and the first supply carry a second vendor number.
      crossRefs: index === 0 || index === 10 ? [{ vendor: "TEST Alternate Vendor", partNumber: `TEST-ALT-${number(index)}`, note: "Aftermarket" }] : [],
      qtyOnHand,
      minOnHand,
      minOrderQty,
      unitCostCents,
      note: "TEST data. Not a real item or count.",
    };
    const created = createItem(doc, draft, actor, `seed-${id}`, now);
    if (!created.ok) throw new Error(created.error);
    doc = {
      ...created.doc,
      items: created.doc.items.map((item) =>
        item.id === created.value.id
          ? withCrossRefs(
              { ...item, id },
              // Split the stock across both vendor lines when there are two.
              item.crossRefs.map((ref, n, all) => ({ ...ref, id: `${id}-ref-${n + 1}`, qty: all.length > 1 ? (n === 0 ? qtyOnHand - 1 : 1) : ref.qty })),
            )
          : item,
      ),
      movements: created.doc.movements.map((row) => {
        if (row.itemId !== created.value.id) return row;
        const { lineChanges, ...rest } = row;
        const split = created.value.crossRefs.length > 1;
        const changes = split
          ? created.value.crossRefs.map((ref, n) => ({ lineId: `${id}-ref-${n + 1}`, label: lineLabel(ref), before: 0, after: n === 0 ? qtyOnHand - 1 : 1 }))
          : lineChanges?.map((change) => ({ ...change, lineId: `${id}-ref-1` }));
        return { ...rest, id: `test-move-${number(index)}`, itemId: id, ...(changes ? { lineChanges: changes } : {}) };
      }),
    };
  });
  return { ...doc, revision: startRevision + 1 };
}

/** True for a catalog holding only TEST items or the built-in preview samples. */
function isDisposable(doc: StockDocument): boolean {
  const samples = new Set(sampleStockDocument(0).items.map((item) => item.id));
  return doc.items.every((item) => item.id.startsWith("test-item-") || samples.has(item.id));
}

export async function seedTestStock(
  env: Record<string, string | undefined>,
  options: { target?: string; reset?: boolean; dryRun?: boolean; log?: Log } = {},
): Promise<StockDocument> {
  const { target = "test", reset = false, dryRun = false, log = () => {} } = options;
  if (target !== "test") throw new Error("Refusing to run: TEST stock can only be seeded into the test project");
  if (env.VERCEL_ENV?.trim() === "production") throw new Error("Refusing to run: this is a production environment");
  // Refuses the live project by ref, then again if the database is marked live.
  const store = await openTarget("test", env);
  if (storedDoc(await store.read(DOC_KEYS.stock))) {
    throw new Error(`Refusing to run: this project holds ${DOC_KEYS.stock}, which only production writes`);
  }

  const key = DOC_KEYS.testStock;
  const current = await store.read(key);
  const stored = storedDoc(current);
  let revision = 0;
  let counters: NgcCounters | undefined;
  if (stored) {
    const migrated = migrateStockDocument(stored);
    if (!migrated.ok) throw new Error(`${key}: ${migrated.error}`);
    revision = migrated.doc.revision;
    if (!reset && !isDisposable(migrated.doc)) {
      throw new Error(`${key} holds items that are not TEST or sample items. Pass --reset to replace them`);
    }
    // Replacing other items continues the numbering. Reseeding TEST items repeats theirs.
    if (!isDisposable(migrated.doc)) counters = ngcCounters(migrated.doc);
  }
  const doc = testStockDocument(Date.now(), revision, counters);
  if (dryRun) {
    log(`Dry run: would seed ${doc.items.length} TEST items into ${key} on ${store.ref}`);
    return doc;
  }
  const body = doc as unknown as Doc;
  await writeOrFail(store, key, body, current.revision, "seed");
  await verifyStored(store, key, { kind: "stock", counts: countDoc("stock", body), checksum: docChecksum(body) });
  log(`Seeded ${doc.items.length} TEST items into ${key} on ${store.ref}`);
  return doc;
}
