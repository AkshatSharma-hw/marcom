/** The status word each review and inbox state borrows its colour from. The pills and the filter cards both read these. */

import type { DisclosureReview, InboxState } from "@/data/enterprise/social";

/* Amber throughout: each of these waits on a person. */
export const REVIEW_TONE: Record<DisclosureReview, string> = {
  "Not needed": "Draft",
  "Awaiting review": "In Review",
  Cleared: "Approved",
  Returned: "Rework",
};

export const STATE_TONE: Record<InboxState, string> = { Open: "Requested", Replied: "Resolved", Escalated: "Escalated" };
