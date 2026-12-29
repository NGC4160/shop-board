import type { Metadata, Viewport } from "next";
import "../manager/manager.css";

export const metadata: Metadata = {
  title: "NGC Office",
  description: "Office view of service manager threads for Neighborhood Golf Carts.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#182B6D",
  viewportFit: "cover",
};

export default function OfficeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="manager-app">
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-8 pt-4">{children}</div>
    </div>
  );
}
