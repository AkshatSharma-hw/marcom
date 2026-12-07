/** The status word each AdTech state borrows its colour from. The pills, the filter cards and the timeline all read these. */

import type { InvoiceStatus, MediaLineStatus, PaceState } from "@/data/enterprise/adtech";

/* `Active` is the crisis word in the shared tone map, so a running line borrows the
   green status and keeps its own label. */
export const LINE_TONE: Record<MediaLineStatus, string> = { Draft: "Draft", Active: "On track", Paused: "Paused" };

export const INVOICE_TONE: Record<InvoiceStatus, string> = { "Awaiting review": "In review", Reviewed: "Completed", Queried: "Escalated" };

/* Off pace waits on a buyer's decision, so it is amber whichever way it is off. */
export const PACE_TONE: Record<PaceState, string> = {
  "Over pace": "At risk",
  "Under pace": "At risk",
  "On pace": "On track",
  "Not started": "Planned",
};
