/**
 * The tone each market status takes. StatusBadge has no word for two of these, so
 * each borrows the status whose meaning it shares. It lives outside the component
 * files so the status pill and the timeline bar of one task always agree.
 */

import type { MarketStatus } from "@/data/enterprise/localization";

export const STATUS_TONE: Record<MarketStatus, string> = {
  "Not started": "Planned",
  "In translation": "Drafting",
  "In review": "In review",
  Approved: "Approved",
  Published: "Published",
};
