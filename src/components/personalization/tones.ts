/** The status word each variant state and simulated outcome borrows its colour from. The pills and the filter cards both read these. */

import type { DecisionOutcome, VariantStatus } from "@/data/enterprise/personalization";

/* `Active` is the crisis word in the shared tone map, so a healthy variant borrows
   the green status and keeps its own label. A paused variant is held, so it stays blue. */
export const VARIANT_TONE: Record<VariantStatus, string> = { Draft: "Draft", Active: "On track", Paused: "Paused" };

export const OUTCOME_TONE: Record<DecisionOutcome, string> = {
  Personalised: "On track",
  Fallback: "Draft",
  "Nothing to serve": "Blocked",
};
