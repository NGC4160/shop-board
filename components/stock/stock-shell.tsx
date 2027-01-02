"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  flushWaitingSaves,
  markSentNoticeShown,
  readSentNotice,
  sentChangesLabel,
  waitingCount,
  watchWaitingSaves,
} from "@/components/stock/stock-queue";
import { StockOfflineWatch } from "@/components/stock/stock-offline-watch";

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
  const [admin, setAdmin] = useState(false);
  const [name, setName] = useState("");
  const [waiting, setWaiting] = useState(0);
  const [sent, setSent] = useState("");

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => {
        setAdmin(body.person?.role === "admin");
        setName(body.person?.name ?? "");
      })
      .catch(() => undefined);
    const refresh = () => setWaiting(waitingCount());
    const showSent = () => {
      if (waitingCount() > 0) {
        setSent("");
        return;
      }
      const notice = readSentNotice();
      if (!notice) return;
      const onItem = window.location.pathname.startsWith("/stock/items/");
      if (onItem && window.sessionStorage.getItem("ngc-stock-item-ready") !== String(notice.at)) return;
      markSentNoticeShown();
      setSent(sentChangesLabel(notice.count));
    };
    refresh();
    showSent();
    const stop = watchWaitingSaves();
    window.addEventListener("ngc-stock-queue", refresh);
    window.addEventListener("ngc-stock-queue", showSent);
    window.addEventListener("ngc-stock-sent", showSent);
    window.addEventListener("ngc-stock-item-ready", showSent);
    void flushWaitingSaves().then(() => {
      refresh();
      showSent();
    });
    return () => {
      stop();
      window.removeEventListener("ngc-stock-queue", refresh);
      window.removeEventListener("ngc-stock-queue", showSent);
      window.removeEventListener("ngc-stock-sent", showSent);
      window.removeEventListener("ngc-stock-item-ready", showSent);
    };
  }, []);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(""), 8000);
    return () => window.clearTimeout(timer);
  }, [sent]);

  async function signOut() {
    await fetch("/api/tech/session", { method: "DELETE" });
    router.push("/tech/login?next=/stock");
    router.refresh();
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      <a href="#stock-main" className="stock-skip">
        Skip to content
      </a>
      <header className="stock-header -mx-4 -mt-4 flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src="/brand/logo-white-transparent.png"
            alt="Neighborhood Golf Carts"
            width={52}
            height={52}
            className="h-12 w-12 shrink-0 object-contain"
            priority
          />
          <div className="min-w-0">
            <p className="text-sm uppercase tracking-[0.14em] text-[#8cf675]">NGC Stock</p>
            <h1 className="font-display text-2xl leading-tight text-white sm:text-3xl">{title}</h1>
            {name ? <p className="mt-1 text-sm text-white/80">{name}</p> : null}
            {waiting > 0 ? (
              <p className="stock-wait mt-2">{waiting === 1 ? "1 waiting to send" : `${waiting} waiting to send`}</p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="h-12 shrink-0 rounded-md border-2 border-[#8cf675] px-3 text-sm text-white"
        >
          Sign out
        </button>
      </header>
      <StockOfflineWatch />
      {sent ? <p className="stock-success rounded-md p-3 text-base font-semibold">{sent}</p> : null}
      <nav className="grid grid-cols-4 gap-2">
        {LINKS.map((link) => {
          const active =
            pathname === link.href || (link.href !== "/stock" && pathname.startsWith(`${link.href}/`));
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`stock-tap flex h-12 items-center justify-center rounded-md border-2 text-sm ${
                active ? "border-[#182b6d] bg-[#8cf675] text-[#182b6d]" : "border-[#182b6d] bg-white text-[#182b6d]"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
      <div className="stock-shell-links flex flex-wrap gap-3">
        {admin ? (
          <Link href="/stock/import" className="stock-link">
            Import a starting list
          </Link>
        ) : null}
        <Link href="/stock/history" className="stock-link">
          All history
        </Link>
      </div>
      <div id="stock-main" className="stock-main">{children}</div>
    </div>
  );
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `idemp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function stockStatus(qty: number, low: boolean): { label: string; className: string } {
  if (qty <= 0) return { label: "Out of stock", className: "stock-chip-out" };
  if (low) return { label: "Low stock", className: "stock-chip-low" };
  return { label: "On the shelf", className: "stock-chip-ok" };
}

export function statusClass(className: string): string {
  return `stock-chip ${className}`;
}
