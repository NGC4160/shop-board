"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { GuardrailNote } from "@/components/manager/guardrail-note";
import { InventoryLink } from "@/components/shop/inventory-link";

type SessionPerson = { id: string; name: string; role: string };

export function ManagerShell({
  title,
  area,
  children,
  showGuardrail = false,
}: {
  title: string;
  area: "manager" | "office";
  children: React.ReactNode;
  showGuardrail?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [person, setPerson] = useState<SessionPerson | null>(null);

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => {
        const nextPerson = body.person ?? null;
        setPerson(nextPerson);
        if (!nextPerson) return;
        if (nextPerson.role === "tech") {
          router.replace("/tech");
          return;
        }
        if (area === "manager" && nextPerson.role === "office") router.replace("/office");
        if (area === "office" && nextPerson.role === "service_manager") router.replace("/manager");
      })
      .catch(() => undefined);
  }, [area, router]);

  async function signOut() {
    await fetch("/api/tech/session", { method: "DELETE" });
    router.push("/manager/login");
    router.refresh();
  }

  const home = area === "office" ? "/office" : "/manager";
  const admin = person?.role === "admin";

  return (
    <div className="flex min-h-full flex-col gap-4">
      <header className="manager-header -mx-4 -mt-4 flex items-center justify-between gap-3 px-4 py-3">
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
            <p className="text-xs uppercase tracking-[0.14em] text-[#8cf675]">
              {area === "office" ? "NGC Office" : "NGC Service Manager"}
            </p>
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
        {pathname === home ? <InventoryLink /> : null}
        {[
          { href: home, label: area === "office" ? "Threads" : "Board" },
          { href: `${home}/threads`, label: "Inbox" },
          ...(admin
            ? [
                { href: "/manager", label: "Manager" },
                { href: "/office", label: "Office" },
                { href: "/stock/people", label: "People" },
              ]
            : []),
        ].map((link) => {
          const active =
            pathname === link.href || (link.href !== home && pathname.startsWith(`${link.href}/`));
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
      {person ? (
        <p className="text-sm text-muted">
          Signed in as {person.name}
          {area === "office" ? " · office staff view" : " · service manager view"}
        </p>
      ) : null}
      {children}
      {showGuardrail ? <GuardrailNote /> : null}
    </div>
  );
}
