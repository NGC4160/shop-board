import type { Metadata, Viewport } from "next";
import { Francois_One, Open_Sans, Saira } from "next/font/google";
import "./stock.css";
import { StockOfflineWatch } from "@/components/stock/stock-offline-watch";

const openSans = Open_Sans({
  variable: "--font-open-sans",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const saira = Saira({
  variable: "--font-saira",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const francois = Francois_One({
  variable: "--font-francois",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "NGC Stock",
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
  return (
    <div className={`stock-app ${openSans.variable} ${saira.variable} ${francois.variable}`}>
      <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 pb-10 pt-4 md:px-8">
        <StockOfflineWatch />
        {children}
      </div>
    </div>
  );
}
