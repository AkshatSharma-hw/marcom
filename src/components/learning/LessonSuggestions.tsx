import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  LEARNING_COLLECTIONS, canSeeBrand, getLearningSeed, learningAccess, suggestForCampaign,
  type CampaignSetup, type LearningReview,
} from "@/data/enterprise/learning";
import { useLiveDB, useHeldCollection } from "@/data/useLiveDB";
import { fmtDate } from "@/lib/format";
import { useRole } from "@/lib/rbac";

/**
 * FR-9.3.02 in campaign setup. Reads `learning.reviews` live and matches on
 * whichever of brand, channel and focus area the draft has.
 */
export function LessonSuggestions(setup: CampaignSetup) {
  const reviews = useHeldCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, getLearningSeed().reviews).records;
  const db = useLiveDB();
  const { role } = useRole();
  const [openId, setOpenId] = useState<string | null>(null);
  const access = learningAccess(db, role);
  const suggestions = suggestForCampaign(reviews.filter((r) => canSeeBrand(access, r.brandId)), setup);

  return (
    <section className="space-y-2 self-start rounded-md border p-3" aria-label="Lessons from past reviews">
      <h3 className="text-sm font-medium">Lessons from past reviews</h3>
      {suggestions.length === 0 ? (
        <p className="text-xs text-muted-foreground">No past review matches this campaign yet.</p>
      ) : (
        <ul className="space-y-1">
          {suggestions.map((review) => (
            <li key={review.id} className="text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  {review.title} <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(review.completedOn)}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0"
                  aria-expanded={openId === review.id}
                  onClick={() => setOpenId(openId === review.id ? null : review.id)}
                >
                  {openId === review.id ? "Hide" : "Lessons"}
                </Button>
              </div>
              {openId === review.id && (
                <ul className="mt-1 list-disc space-y-0.5 rounded-md bg-muted p-2 pl-6 text-xs">
                  {review.lessons.map((lesson) => <li key={lesson}>{lesson}</li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
