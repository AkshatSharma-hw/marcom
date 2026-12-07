/** Legal's queue: every paid and creator post not yet out, with its disclosure tag. */

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { FilteredEmpty } from "@/components/automation/detailKit";
import { filterTone } from "@/components/platform/tones";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { StatusFilterCards } from "@/components/platform/StatusFilterCards";
import { DataList, type Column } from "@/components/programs/DataList";
import { Field } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  canClearDisclosure, canReviewDisclosure, channelOf, clearDisclosure, disclosureLabel, disclosureQueue, kindLabel,
  returnDisclosure,
  type DisclosureReview, type SocialPost,
} from "@/data/enterprise/social";
import { fmtStamp } from "@/lib/format";
import { mediaOf } from "./media";
import { MediaThumbs } from "./PostMedia";
import { PostStatusBadge, ReviewBadge } from "./shared";
import { REVIEW_TONE } from "./tones";
import type { SocialEnv } from "./useSocialEnv";

function ReturnDialog({ env, post, onClose }: { env: SocialEnv; post: SocialPost; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const submit = () => {
    if (!note.trim()) {
      setError("Say what has to change.");
      return;
    }
    env.posts.updateIn(post.id, returnDisclosure(env.actor.id, note));
    toast.success("Returned to draft");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Return {post.id}</DialogTitle>
          <DialogDescription>The post goes back to draft, off the schedule, until it passes the gate again.</DialogDescription>
        </DialogHeader>
        <Field id="return-note" label="What has to change" error={error}>
          <Textarea id="return-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit}>Return to draft</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* Legal's work first: what waits on a review, then what has been decided. */
const REVIEWS: readonly DisclosureReview[] = ["Awaiting review", "Returned", "Cleared", "Not needed"];
type ReviewFilter = "all" | DisclosureReview;

export function DisclosuresTab({ env, onOpenCalendar }: { env: SocialEnv; onOpenCalendar: () => void }) {
  const [returning, setReturning] = useState("");
  const [review, setReview] = useState<ReviewFilter>("all");
  const rows = disclosureQueue(env.scopedPosts);
  /* A state with nothing in it and nothing to say stays off the row of cards. */
  const present = REVIEWS.filter((value) => value !== "Not needed" || rows.some((p) => p.disclosureReview === value));
  const shown = review === "all" ? rows : rows.filter((p) => p.disclosureReview === review);
  const target = env.posts.records.find((p) => p.id === returning);

  const clear = (post: SocialPost) => {
    env.posts.updateIn(post.id, clearDisclosure(env.actor.id));
    toast.success("Disclosure cleared");
  };

  const columns: Column<SocialPost>[] = [
    { key: "when", label: "Slot, UTC", cell: (p) => fmtStamp(p.scheduledAt), sort: (p) => p.scheduledAt, csv: (p) => p.scheduledAt },
    { key: "brand", label: "Brand", cell: (p) => env.brandName(p.brandId), sort: (p) => env.brandName(p.brandId), csv: (p) => env.brandName(p.brandId) },
    { key: "channel", label: "Channel", cell: (p) => channelOf(p.channelId).label, sort: (p) => channelOf(p.channelId).label, csv: (p) => channelOf(p.channelId).label },
    { key: "kind", label: "Kind", cell: (p) => kindLabel(p.kind), sort: (p) => p.kind, csv: (p) => kindLabel(p.kind) },
    {
      key: "tag",
      label: "Disclosure tag",
      cell: (p) => (p.disclosureTag ? disclosureLabel(p.disclosureTag) : <StatusBadge status="Blocked">No tag</StatusBadge>),
      sort: (p) => p.disclosureTag,
      csv: (p) => (p.disclosureTag ? disclosureLabel(p.disclosureTag) : "No tag"),
    },
    { key: "copy", label: "Copy", cell: (p) => <span className="line-clamp-2 max-w-sm" dir="auto">{p.copy}</span>, csv: (p) => p.copy },
    { key: "media", label: "Media", cell: (p) => <MediaThumbs media={mediaOf(p.assetIds, env.assets.records)} />, sort: (p) => p.assetIds.length },
    { key: "status", label: "Post", cell: (p) => <PostStatusBadge status={p.status} />, sort: (p) => p.status, csv: (p) => p.status },
    { key: "review", label: "Review", cell: (p) => <ReviewBadge review={p.disclosureReview} />, sort: (p) => p.disclosureReview, csv: (p) => p.disclosureReview },
    {
      key: "actions",
      label: "Legal",
      cell: (p) => canReviewDisclosure(env.actor, p.brandId) ? (
        <div className="flex gap-1">
          <Button size="sm" disabled={!canClearDisclosure(p)} onClick={() => clear(p)} aria-label={`Clear disclosure on ${p.id}`}>Clear</Button>
          <Button size="sm" variant="outline" onClick={() => setReturning(p.id)} aria-label={`Return ${p.id}`}>Return</Button>
        </div>
      ) : <span className="text-xs text-muted-foreground">Legal only</span>,
    },
  ];

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        A paid or creator post cannot be scheduled without a tag. Legal then reviews the tag on every post here.
      </p>
      {rows.length > 0 && (
        <StatusFilterCards<ReviewFilter>
          label="Filter posts by disclosure review"
          value={review}
          onChange={setReview}
          options={[
            { value: "all", label: "All in the queue", count: rows.length },
            ...present.map((value) => ({
              value,
              label: value,
              count: rows.filter((p) => p.disclosureReview === value).length,
              // The card takes the colour of the review pill in the grid.
              tone: filterTone(REVIEW_TONE[value]),
            })),
          ]}
        />
      )}
      <DataList
        id="social-disclosures"
        rows={shown}
        outside={{ total: rows.length, active: review !== "all", onClear: () => setReview("all") }}
        columns={columns}
        text={(p) => `${p.copy} ${env.brandName(p.brandId)}`}
        statusOf={(p) => p.disclosureReview}
        statusLabel="reviews"
        empty={
          rows.length > 0 ? (
            <FilteredEmpty onClear={() => setReview("all")}>No post in the queue has that review state.</FilteredEmpty>
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="No disclosures to review"
              hint="This list holds the paid and creator posts in the active scope that are not yet out."
              action={{ label: "Back to the calendar", onClick: onOpenCalendar }}
            />
          )
        }
      />
      {target && <ReturnDialog key={target.id} env={env} post={target} onClose={() => setReturning("")} />}
    </div>
  );
}
