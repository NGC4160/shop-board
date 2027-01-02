import { Boxes, ChevronRight } from "lucide-react";

/** Full-width way into NGC Inventory. A plain link, so the router never reuses an old redirect to sign-in. */
export function InventoryLink() {
  return (
    <a
      href="/stock"
      className="col-span-2 flex min-h-14 items-center gap-3 rounded-md border border-[#182b6d] bg-[#182b6d] px-4 py-2 text-lg text-white hover:bg-[#22398a]"
    >
      <Boxes className="size-6 shrink-0 text-[#8cf675]" aria-hidden />
      <span className="flex-1">NGC Inventory</span>
      <ChevronRight className="size-6 shrink-0 text-[#8cf675]" aria-hidden />
    </a>
  );
}
