"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { sentChangesLabel, takeSentNotice, waitingCount, watchWaitingSaves } from "@/components/stock/stock-queue";
import { StockOfflineWatch } from "@/components/stock/stock-offline-watch";
import { Notice, StockFooter } from "@/components/stock/stock-ui";
import type { PermissionSet } from "@/lib/people/permissions";
import { STOCK_APP_NAME } from "@/lib/stock/display";

const LINKS = [
  { href: "/stock", label: "Home" },
  { href: "/stock/parts", label: "Parts" },
  { href: "/stock/supplies", label: "Supplies" },
  { href: "/stock/low", label: "Low" },
];

export function StockShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [allowed, setAllowed] = useState<Partial<PermissionSet>>({});
  const [name, setName] = useState("");
  const [waiting, setWaiting] = useState(0);
  const [sent, setSent] = useState<{ text: string } | null>(null);

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => {
        setAllowed(body.person?.permissions ?? {});
        setName(body.person?.name ?? "");
      })
      .catch(() => undefined);
    const refresh = () => {
      const count = waitingCount();
      setWaiting(count);
      if (count > 0) setSent(null);
    };
    const showSent = () => {
      const count = takeSentNotice();
      if (count) setSent({ text: sentChangesLabel(count) });
    };
    refresh();
    showSent();
    window.addEventListener("ngc-stock-queue", refresh);
    window.addEventListener("ngc-stock-sent", showSent);
    const stop = watchWaitingSaves();
    return () => {
      stop();
      window.removeEventListener("ngc-stock-queue", refresh);
      window.removeEventListener("ngc-stock-sent", showSent);
    };
  }, []);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), 8000);
    return () => window.clearTimeout(timer);
  }, [sent]);

  async function signOut() {
    await fetch("/api/tech/session", { method: "DELETE" });
    router.push("/tech/login?next=/stock");
    router.refresh();
  }

  return (
    <div className="stock-shell">
      <a href="#stock-main" className="stock-skip">
        Skip to content
      </a>
      <header className="stock-header">
        <div className="stock-frame stock-header-inner">
          <Image src="/brand/logo-white-transparent.png" alt="Neighborhood Golf Carts" width={48} height={48} className="stock-logo" priority />
          <div className="stock-header-text">
            {/* Home uses the app name as its title, so it shows once there. */}
            {title === STOCK_APP_NAME ? null : <p className="stock-eyebrow">{STOCK_APP_NAME}</p>}
            <h1 className="stock-title">{title}</h1>
            {name ? <p className="stock-who">{name}</p> : null}
            {waiting > 0 ? <p className="stock-chip stock-chip-warn stock-wait">{waiting === 1 ? "1 waiting to send" : `${waiting} waiting to send`}</p> : null}
          </div>
          <button type="button" onClick={() => void signOut()} className="stock-btn stock-signout">
            Sign out
          </button>
        </div>
      </header>
      <div className="stock-frame stock-body">
        <StockOfflineWatch />
        {sent ? (
          <Notice tone="ok">
            <p className="stock-strong">{sent.text}</p>
          </Notice>
        ) : null}
        <nav className="stock-nav" aria-label={STOCK_APP_NAME}>
          {LINKS.map((link) => {
            const active =
              pathname === link.href || (link.href !== "/stock" && pathname.startsWith(`${link.href}/`));
            return (
              <Link key={link.href} href={link.href} aria-current={active ? "page" : undefined} className="stock-nav-link">
                {link.label}
              </Link>
            );
          })}
        </nav>
        <div className="stock-subnav">
          <Link href="/stock/history" className="stock-link">
            All history
          </Link>
          {allowed.importStock ? (
            <Link href="/stock/import" className="stock-link">
              Import a starting list
            </Link>
          ) : null}
          {allowed.changeSettings ? (
            <Link href="/stock/settings" className="stock-link">
              Settings
            </Link>
          ) : null}
          {allowed.managePeople ? (
            <Link href="/stock/people" className="stock-link">
              People
            </Link>
          ) : null}
        </div>
        <main id="stock-main" className="stock-main">
          {children}
        </main>
        <StockFooter />
      </div>
    </div>
  );
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `idemp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
