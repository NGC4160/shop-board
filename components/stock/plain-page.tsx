import Image from "next/image";
import type { ReactNode } from "react";
import { StockFooter } from "@/components/stock/stock-ui";

/** Header and one narrow column for the sign-in pages. */
export function PlainPage({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <div className="stock-shell">
      <header className="stock-header">
        <div className="stock-frame stock-plain stock-plain-head">
          <Image src="/brand/logo-white-transparent.png" alt="Neighborhood Golf Carts" width={64} height={64} className="stock-plain-logo" priority />
          <div className="stock-header-text">
            <h1 className="stock-title">{title}</h1>
          </div>
          {intro ? <p className="stock-plain-intro">{intro}</p> : null}
        </div>
      </header>
      <div className="stock-frame stock-body stock-plain">
        <main className="stock-main">{children}</main>
        <StockFooter />
      </div>
    </div>
  );
}
