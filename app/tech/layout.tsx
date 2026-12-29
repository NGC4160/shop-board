import type { Metadata, Viewport } from "next";
import { Francois_One, Open_Sans, Saira } from "next/font/google";
import "./tech.css";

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
    <div className={`tech-app ${openSans.variable} ${saira.variable} ${francois.variable}`}>
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-8 pt-4">{children}</div>
    </div>
  );
}
