/** Small pieces the tabs of the social page share. Colour follows docs/STATE_TAXONOMY.md. */

import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { Badge } from "@/components/ui/badge";
import type { ResponseTimer, Sentiment } from "@/data/enterprise/listening";
import type { RuleRecord } from "@/data/enterprise/guardrails";
import { prohibitedWordingFlag, type DisclosureReview, type InboxState, type PostStatus, type SocialPost } from "@/data/enterprise/social";
import { cn } from "@/lib/utils";
import { REVIEW_TONE, STATE_TONE } from "./tones";

/** `label` reads the approval into the status (WF-009): "Approved, scheduled for Nov 5, 09:30 UTC". */
export function PostStatusBadge({ status, label }: { status: PostStatus; label?: string }) {
  return <StatusBadge status={label === "Approved" ? "Approved" : status}>{label ?? status}</StatusBadge>;
}

/** SOC-005: a saved draft with blocked wording says so wherever it is shown. */
export function WordingFlag({ post, rules }: { post: Pick<SocialPost, "copy" | "brandId" | "status">; rules: readonly RuleRecord[] }) {
  const flag = prohibitedWordingFlag(post, rules);
  return flag ? <StatusBadge status="Blocked">{flag}</StatusBadge> : null;
}

export function ReviewBadge({ review }: { review: DisclosureReview }) {
  return <StatusBadge status={REVIEW_TONE[review]}>{review}</StatusBadge>;
}

export function InboxStateBadge({ state }: { state: InboxState }) {
  return <StatusBadge status={STATE_TONE[state]}>{state}</StatusBadge>;
}

/* A tag, not a state: negative sentiment is not a breach, so it stays out of the status colours. */
export function SentimentTag({ sentiment }: { sentiment: Sentiment }) {
  return <Badge variant="outline" className="font-normal capitalize">{sentiment}</Badge>;
}

export function TimerText({ timer, className }: { timer: ResponseTimer; className?: string }) {
  return (
    <span className={cn("tabular-nums", timer.red && "text-destructive", className)} data-testid="inbox-timer" data-red={timer.red}>
      {timer.label}
    </span>
  );
}
