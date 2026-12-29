import type { Metadata, Viewport } from "next";
import "./manager.css";

export const metadata: Metadata = {
  title: "NGC Service Manager",
  description: "Service manager and office threads for Neighborhood Golf Carts.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#182B6D",
  viewportFit: "cover",
};

export default function ManagerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="manager-app">
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 pb-8 pt-4">{children}</div>
    </div>
  );
}
