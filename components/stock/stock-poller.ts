"use client";

import { createStockPoller } from "@/lib/stock/poll";

/** Shared by every stock screen in this tab. */
export const stockPoller = createStockPoller();
