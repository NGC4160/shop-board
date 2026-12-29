import type { Metadata, Viewport } from "next";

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
  themeColor: "#0c0e0a",
  viewportFit: "cover",
};

export default function TechLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-4 pb-8 pt-4">{children}</div>;
}
