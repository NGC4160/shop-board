"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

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
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">NGC Tech</p>
          <h1 className="font-display text-3xl leading-none">{title}</h1>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="h-11 rounded-md border border-border px-3 text-sm text-muted"
        >
          Sign out
        </button>
      </header>
      <nav className="grid grid-cols-2 gap-2">
        {[
          { href: "/tech", label: "Jobs" },
          { href: "/tech/parts", label: "Parts" },
          { href: "/tech/sops", label: "SOPs" },
          { href: "/tech/training", label: "Training" },
          ...(admin ? [{ href: "/tech/admin", label: "Admin" }] : []),
        ].map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={`flex h-11 items-center justify-center rounded-md border text-sm font-semibold ${
              pathname === link.href || (link.href !== "/tech" && pathname.startsWith(`${link.href}/`))
                ? "border-accent/50 bg-surface-3 text-accent"
                : "border-border text-muted"
            }`}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
