/** The status word each trigger and SLA state borrows its colour from. The pills and the filter cards both read these. */

import type { SlaState, TriggerStatus } from "@/data/enterprise/automation";

/* `Active` is the crisis word in the shared tone map, so a running trigger
   borrows the green status and keeps its own label. */
export const TRIGGER_TONE: Record<TriggerStatus, string> = { Active: "On track", Paused: "Paused" };

/* Waiting on the sales owner is a person's bottleneck, so a running timer is
   amber and only a breach is red. A late answer has nothing left to do. */
export const SLA_TONE: Record<SlaState, string> = {
  Breached: "SLA breached",
  "Inside target": "At risk",
  "Not routed": "At risk",
  Answered: "Completed",
  "Answered late": "Archived",
};
