/** Where a submission stands with the lead it went to. */

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import type { LeadReview } from "@/data/enterprise/orgApproval";

const LABEL: Readonly<Record<LeadReview["state"], string>> = {
  Waiting: "With",
  Approved: "Cleared by",
  "Changes requested": "Sent back by",
};

/** `next` names who the item waits on once the lead has cleared it (APPR-004: "waiting on CMO"). */
export function LeadReviewBadge({ review, personName, next }: { review: LeadReview; personName: (id: string) => string; next?: string }) {
  return (
    <StatusBadge status={review.state === "Waiting" ? "Requested" : review.state}>
      {/* PLAN-005: a request sent back and resubmitted says so. */}
      {review.state === "Waiting" && review.resubmittedAt ? "Resubmitted to" : LABEL[review.state]} {personName(review.leadStakeholderId)}
      {review.state === "Approved" && next ? `, waiting on ${next}` : ""}
    </StatusBadge>
  );
}
