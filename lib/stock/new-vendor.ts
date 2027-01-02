import { findSameLine, parseNgcNumber, type NewVendor, type ShownRef } from "@/lib/stock/numbers";
import { parseQty } from "@/lib/stock/schema";

/** The "+ New vendor" choice on the Receive and Count forms. */

export const NEW_VENDOR_NOTES = ["OEM", "Aftermarket"];

export type NewVendorDraft = NewVendor & { otherNote: boolean };

export const EMPTY_NEW_VENDOR: NewVendorDraft = { vendor: "", partNumber: "", note: "", otherNote: false };

export type NewVendorCheck =
  | { kind: "new"; vendor: NewVendor }
  | { kind: "existing"; line: ShownRef }
  | { kind: "invalid"; error: string };

export function cleanNewVendor(draft: NewVendor): NewVendor {
  return { vendor: draft.vendor.trim(), partNumber: draft.partNumber.trim(), note: draft.note.trim() };
}

export function checkNewVendor(draft: NewVendor, lines: readonly ShownRef[], action: "receive" | "count", qty: string): NewVendorCheck {
  const vendor = cleanNewVendor(draft);
  if (!vendor.vendor) return { kind: "invalid", error: "Enter the vendor name." };
  const line = findSameLine(lines, vendor.vendor, vendor.partNumber);
  if (line) return { kind: "existing", line };
  if (parseNgcNumber(vendor.partNumber)) return { kind: "invalid", error: "That is an NGC number. Enter the vendor's part number." };
  const amount = parseQty(qty);
  if (action === "receive" && (amount == null || amount <= 0)) return { kind: "invalid", error: "Receive quantity must be greater than zero" };
  if (action === "count" && amount == null) return { kind: "invalid", error: "Counted quantity must be zero or more" };
  return { kind: "new", vendor };
}
