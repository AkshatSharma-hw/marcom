/** The status word each outcome and position borrows its colour from. The pills and the filter cards both read these. */

import {
  SENT, SKIPPED_CONSENT, type LedgerOutcome, type PositionState,
} from "@/data/enterprise/orchestration";

/* A consent skip is a block, so it is red. A cap skip is the rule working and needs
   nobody, so it stays grey. */
export const OUTCOME_TONE: Record<LedgerOutcome, string> = {
  [SENT]: "Completed",
  [SKIPPED_CONSENT]: "Blocked",
  "Skipped: frequency cap": "Parked",
};

/* An account event is entered by a person, so a held profile is amber. */
export const POSITION_TONE: Record<PositionState, string> = {
  "In step": "In progress",
  "Waiting on event": "At risk",
  Completed: "Completed",
  Dropped: "Withdrawn",
  "Held out": "Planned",
};

