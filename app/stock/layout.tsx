import type { Metadata, Viewport } from "next";
import { STOCK_INSTALL } from "@/lib/stock/app-install";
import { STOCK_APP_NAME } from "@/lib/stock/display";
import { ngcFontVariables } from "@/styles/ngc-fonts";
import "@/styles/ngc-theme.css";
import "./stock.css";

export const metadata: Metadata = {
  title: STOCK_APP_NAME,
  ...STOCK_INSTALL,
  description: "Phone and computer parts and shop-supply counts for Neighborhood Golf Carts.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#182B6D",
  viewportFit: "cover",
};

export default function StockLayout({ children }: { children: React.ReactNode }) {
  return <div className={`ngc-theme stock-app ${ngcFontVariables}`}>{children}</div>;
}
