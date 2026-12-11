/** One post, and the keyboard route for rescheduling it: the same gate a drop goes through. */

import { useState } from "react";
import { toast } from "sonner";

import { LeadReviewBadge } from "@/components/approvals/LeadReviewBadge";
import { Field, SimulatedChip } from "@/components/programs/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  atTime, awaitsAccountManager, canDraftPost, canEditCalendar, channelOf, dayOf, decidePost, disclosureLabel, disclosureRequired, kindLabel,
  managesSlot, postDecisionBlock, postFreezeRefusal, postIsLocked, postStatusLabel, publishBlock, publishPost, reschedule, timeOf, withFreshId,
  type SocialPost,
} from "@/data/enterprise/social";
import { fmtStamp } from "@/lib/format";
import { claimProblems } from "@/data/enterprise/socialClaims";
import { mediaOf } from "./media";
import { MediaList } from "./PostMedia";
import { PostStatusBadge, ReviewBadge, WordingFlag } from "./shared";
import type { SocialEnv } from "./useSocialEnv";
import type { Notification } from "@/data/types";

interface PostDialogProps {
  env: SocialEnv;
  post: SocialPost;
  onClose: () => void;
  onEdit: (postId: string) => void;
}

export function PostDialog({ env, post, onClose, onEdit }: PostDialogProps) {
  const [date, setDate] = useState(dayOf(post.scheduledAt));
  const [time, setTime] = useState(timeOf(post.scheduledAt));
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const channel = channelOf(post.channelId);
  const media = mediaOf(post.assetIds, env.assets.records);
  const account = env.accounts.records.find((a) => a.id === post.accountId);
  /* SOC-008: the manager assigned the account moves or unschedules its scheduled posts too. */
  const slotManager = managesSlot(post, env.actor);
  const editable = (post.status !== "Published" && canEditCalendar(env.actor, post.brandId)) || slotManager;
  const unschedulable = post.status === "Scheduled" && editable;
  const reworkable = editable || (Boolean(env.agency) && !postIsLocked(post, env.agency))
    || (post.status === "Draft" && canDraftPost(env.actor, post.brandId) && post.leadReview?.state !== "Waiting");
  const mayDecide = postDecisionBlock(post, env.actor) === null;
  const mayPublish = publishBlock(post, env.actor, env.freeze) === null;
  /* R08: why a crisis freeze holds this post, shown on it. */
  const frozen = postFreezeRefusal(post, env.freeze);
  /* SOC-004: the approver reads the same claim check the writer did. */
  const claimFlags = post.status === "Published" ? [] : claimProblems(post.copy, post.brandId, post.regionId, env.claims.records);
  /* SOC-009: where the approval stands, in words; the drag rule belongs to the calendar. */
  const approvalLine = post.leadReview?.state === "Waiting"
    ? `With ${env.personName(post.leadReview.leadStakeholderId)} for approval`
    : awaitsAccountManager(post, env.actor) ? "Waiting for your approval" : "";

  /* WF-009: each step tells the person it hands to. */
  const tell = (notices: readonly Notification[] = []) => {
    for (const notice of notices) env.notifications.createIn(withFreshId(notice, env.notifications.records));
  };

  const decide = (decision: "Approved" | "Changes requested") => {
    const outcome = decidePost(post, decision, env.actor, note);
    if (outcome.ok === false) return setError(outcome.error);
    env.posts.updateIn(post.id, outcome.patch);
    tell(outcome.notices);
    toast.success(decision === "Approved" ? "Post approved" : "Changes requested");
    onClose();
  };

  const publish = () => {
    const outcome = publishPost(post, env.actor, undefined, undefined, env.freeze);
    if (outcome.ok === false) return setError(outcome.error);
    env.posts.updateIn(post.id, outcome.patch);
    tell(outcome.notices);
    toast.success(`${outcome.patch.status === "Published" ? "Published" : "Scheduled"}. Simulated: nothing is posted.`);
    onClose();
  };

  const unschedule = () => {
    env.posts.updateIn(post.id, { status: "Draft" });
    toast.success("Unscheduled. The post is back in drafts.");
    onClose();
  };

  const move = () => {
    const result = reschedule(post, atTime(date, time), env.assets.records);
    if (result.ok === false) {
      setError(result.message);
      return;
    }
    env.posts.updateIn(post.id, { scheduledAt: result.scheduledAt });
    toast.success(`Moved to ${fmtStamp(result.scheduledAt)} UTC. Simulated: nothing is posted.`);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{env.brandName(post.brandId)}, {channel.label.toLowerCase()}</DialogTitle>
          <DialogDescription>{account?.handle ?? post.accountId}, {fmtStamp(post.scheduledAt)} UTC</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <PostStatusBadge status={post.status} label={postStatusLabel(post, env.freeze)} />
            {disclosureRequired(post.kind) && <ReviewBadge review={post.disclosureReview} />}
            {post.leadReview && <LeadReviewBadge review={post.leadReview} personName={env.personName} />}
            <WordingFlag post={post} rules={env.rules.records} />
            <SimulatedChip />
          </div>
          <p className="rounded-md bg-muted/40 p-2.5" dir="auto">{post.copy}</p>
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <div><dt className="text-muted-foreground">Kind</dt><dd>{kindLabel(post.kind)}</dd></div>
            <div><dt className="text-muted-foreground">Disclosure tag</dt><dd>{post.disclosureTag ? disclosureLabel(post.disclosureTag) : "None"}</dd></div>
            <div><dt className="text-muted-foreground">Market</dt><dd>{env.regionName(post.regionId)}</dd></div>
            <div><dt className="text-muted-foreground">Media</dt><dd>{post.assetIds.length}</dd></div>
          </dl>
          {media.length > 0 && <MediaList media={media} />}
          {post.reviewNote && <p className="text-xs">Legal note: {post.reviewNote}</p>}
          {post.leadReview?.note && <p className="text-xs">Reviewer note: {post.leadReview.note}</p>}
          {approvalLine && <p className="text-xs" data-testid="post-approval-line">{approvalLine}</p>}
          {frozen && post.status !== "Published" && (
            <p className="text-xs text-destructive" data-testid="post-freeze">{frozen}</p>
          )}
          {claimFlags.length > 0 && (
            <p className="text-xs text-destructive" data-testid="post-claim-check">Claim check: {claimFlags.join(" ")}</p>
          )}
          {mayDecide && (
            <Field id="post-decision-note" label="Note" error={error} hint="Required to request changes.">
              <Input id="post-decision-note" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          )}
          {!mayDecide && !editable && error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          {editable ? (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Move this post. The time is UTC.</p>
              <div className="grid grid-cols-2 gap-3">
                <Field id="move-date" label="New date" error={error}>
                  <Input id="move-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field id="move-time" label="New time">
                  <Input id="move-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </Field>
              </div>
            </div>
          ) : post.status === "Published" ? (
            <p className="text-xs text-muted-foreground">A published post stays where it is.</p>
          ) : post.leadReview?.state === "Approved" && !mayPublish ? (
            <p className="text-xs text-muted-foreground">This post is approved. The Social Media Manager publishes it.</p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {reworkable && <Button variant="outline" onClick={() => onEdit(post.id)}>Open in composer</Button>}
          {unschedulable && <Button variant="outline" onClick={unschedule}>Unschedule</Button>}
          {editable && <Button onClick={move}>{slotManager && !canEditCalendar(env.actor, post.brandId) ? "Edit time" : "Move post"}</Button>}
          {mayDecide && <Button variant="outline" onClick={() => decide("Changes requested")}>Request changes</Button>}
          {mayDecide && <Button onClick={() => decide("Approved")}>Approve post</Button>}
          {mayPublish && <Button onClick={publish}>Publish post</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
