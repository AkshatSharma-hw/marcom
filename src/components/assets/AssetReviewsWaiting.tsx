/**
 * WF-004. Asset approvals waiting on the signed-in person, listed in their Approvals
 * queue. The decision itself stays where the asset is reviewed (/dam > Approval), so
 * each row links there rather than deciding a second way.
 */

import { Link } from "react-router-dom";
import { ImageIcon } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { WaitingChip } from "@/components/approvals/WaitingChip";
import { reviewDueAt, reviewsWaitingOn } from "@/data/enterprise/assetRegister";
import { useRole } from "@/lib/rbac";
import { fmtDateShort } from "@/lib/format";
import { useAssetRegister } from "./useAssetRegister";

export function AssetReviewsWaiting() {
  const { userId } = useRole();
  const { register, reviews, ctx } = useAssetRegister();
  const waiting = reviewsWaitingOn(userId, reviews, register, ctx.people);
  if (waiting.length === 0) return null;
  const personName = (id: string) => ctx.people.find((p) => p.id === id)?.name ?? id;
  return (
    <Card data-testid="asset-reviews-waiting">
      <CardContent className="space-y-2 p-4">
        <p className="flex items-center gap-2 text-sm font-medium">
          <ImageIcon className="h-4 w-4 text-info" aria-hidden="true" />
          Assets waiting on your approval
          <span className="ml-auto"><WaitingChip count={waiting.length} /></span>
        </p>
        <ul className="space-y-1.5">
          {waiting.map(({ review, asset }) => (
            <li key={review.id} className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{asset.name}</span>{" "}
                <span className="font-mono text-xs text-muted-foreground">{asset.id}</span>
                <span className="block text-xs text-muted-foreground">
                  From {personName(review.submittedByStakeholderId)} · due {fmtDateShort(reviewDueAt(review))}
                </span>
              </span>
              <Link to="/dam?tab=approval" className="text-info hover:underline" aria-label={`Decide ${asset.id} in Asset operations`}>
                Decide in Asset operations
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
