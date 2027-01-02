"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { InventoryLink } from "@/components/shop/inventory-link";

export function TechShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => setAdmin(body.person?.role === "admin"))
      .catch(() => undefined);
  }, []);

  async function signOut() {
    await fetch("/api/tech/session", { method: "DELETE" });
    router.push("/tech/login");
    router.refresh();
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      <header className="tech-header -mx-4 -mt-4 flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src="/brand/logo-white-transparent.png"
            alt="Neighborhood Golf Carts"
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 object-contain"
            priority
          />
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.14em] text-[#8cf675]">NGC Tech</p>
            <h1 className="font-display text-3xl leading-none text-white">{title}</h1>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="h-11 shrink-0 rounded-md border border-[#8cf675] px-3 text-sm text-white"
        >
          Sign out
        </button>
      </header>
      <nav className="grid grid-cols-2 gap-2">
        {pathname === "/tech" ? <InventoryLink /> : null}
        {[
          { href: "/tech", label: "Jobs" },
          { href: "/tech/parts", label: "Parts" },
          { href: "/tech/sops", label: "SOPs" },
          { href: "/tech/training", label: "Training" },
          ...(admin ? [{ href: "/stock/people", label: "People" }] : []),
        ].map((link) => {
          const active = pathname === link.href || (link.href !== "/tech" && pathname.startsWith(`${link.href}/`));
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex h-12 items-center justify-center rounded-md border text-base ${
                active ? "border-[#182b6d] bg-[#8cf675] text-[#182b6d]" : "border-[#182b6d] bg-white text-[#182b6d]"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
