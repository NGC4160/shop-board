import type { Metadata } from "next";
import { STOCK_APP_NAME } from "@/lib/stock/display";

/** Name and icon used when NGC Inventory is added to a home screen. */
export const STOCK_INSTALL: Metadata = {
  applicationName: STOCK_APP_NAME,
  manifest: "/ngc-inventory.webmanifest",
  appleWebApp: { capable: true, title: STOCK_APP_NAME, statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/brand/ngc-inventory-icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/brand/ngc-inventory-icon-180.png", sizes: "180x180", type: "image/png" }],
  },
};
