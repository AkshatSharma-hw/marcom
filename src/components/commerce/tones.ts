/** The status word each commerce state borrows its colour from. The pills and the filter cards both read these. */

import type { ReconState } from "@/data/enterprise/commerce";
import type { ConnectorStatus } from "@/data/enterprise/customerData";

/* A flag waits on a person, so it is amber. A missing report is inert here: the red
   sits on the failed feed that caused it. */
export const RECON_TONE: Record<ReconState, string> = {
  "Within tolerance": "On track",
  "Flagged for review": "At risk",
  Reviewed: "Completed",
  "Awaiting report": "No data yet",
};

/* As the connector pill has it: a late feed is a machine's problem, so it is not amber. */
export const FEED_TONE: Record<ConnectorStatus, string> = { Healthy: "On track", Delayed: "In progress", Failed: "Failed" };
