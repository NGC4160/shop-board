import type { Metadata, Viewport } from "next";
import { Francois_One, Open_Sans, Saira } from "next/font/google";
import { TechFrame } from "@/components/tech/tech-frame";
import { ngcFontVariables } from "@/styles/ngc-fonts";
import "./tech.css";
import "@/styles/ngc-theme.css";
import "@/app/stock/stock.css";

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
  title: "NGC Tech",
  description: "Private technician app for Neighborhood Golf Carts.",
  robots: { index: false, follow: false },
  manifest: "/tech/manifest.webmanifest",
  appleWebApp: { capable: true, title: "NGC Tech", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#182B6D",
  viewportFit: "cover",
};

export default function TechLayout({ children }: { children: React.ReactNode }) {
  return (
    <TechFrame
      techClass={`tech-app ${openSans.variable} ${saira.variable} ${francois.variable}`}
      houseClass={`ngc-theme stock-app ${ngcFontVariables}`}
    >
      {children}
    </TechFrame>
  );
}
