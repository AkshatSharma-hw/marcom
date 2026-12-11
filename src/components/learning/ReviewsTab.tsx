import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { EmptyState } from "@/components/marcomm/EmptyState";
import { StatusBadge } from "@/components/marcomm/StatusBadge";
import { WorkflowPreview, type WorkflowStep } from "@/components/platform/WorkflowPreview";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  ROLE_MAPPING_NOTE, TAG_KINDS, TAG_KIND_LABEL, approveReview, canDeleteReview, canEditReview, rejectReview, requestReviewChanges, reviewDecidedNotice,
  reviewDecisionBlock, reviewStatusLine,
  canShareEnterpriseWide, canWriteReview, currentVersion, draftFromReview, emptyReviewDraft, lessonSourcesFor, newestFirst, reviewTagRefs, searchReviews, tagFacets,
  visiblePlaybooks, visibleReviews,
  type LearningReview, type ReviewDraft, type ReviewStatus,
} from "@/data/enterprise/learning";
import { routablePeople } from "@/data/enterprise/access";
import { DEMO_NOW_ISO } from "@/data/selectors/campaignSelectors";
import { fmtDate, plural } from "@/lib/format";
import { canReachPath } from "@/lib/rbac";
import { LearningList, type Column } from "./LearningList";
import { ReviewForm } from "./ReviewForm";
import { TagChip } from "./shared";
import type { Learning } from "./useLearning";
import { useListView } from "./useListView";

/** StatusBadge's fixed colours: a submitted review waits on marketing operations. */
const REVIEW_TONE: Record<ReviewStatus, string> = { Draft: "Draft", Submitted: "In Review", Approved: "Approved", Rejected: "Rejected" };

const ALL = "all";

/**
 * Where a review stands, from its own status and dates. A submitted review
 * waits on marketing operations, so that step is the current one until
 * somebody approves it.
 */
function reviewStage(review: LearningReview, personName: (id: string) => string): WorkflowStep[] {
  const { status } = review;
  return [
    {
      id: "draft",
      label: "Draft",
      state: status === "Draft" ? "current" : "done",
      owner: personName(review.ownerStakeholderId),
    },
    {
      id: "submitted",
      label: "Submitted",
      state: status === "Draft" ? "upcoming" : "done",
      meta: status !== "Draft" && review.completedOn ? fmtDate(review.completedOn) : undefined,
    },
    {
      id: "approved",
      label: "Approved",
      state: status === "Approved" ? "done" : status === "Submitted" ? "current" : "upcoming",
      owner: status === "Approved"
        ? personName(review.approvedBy ?? "")
        : status === "Submitted"
          ? review.approverStakeholderId ? personName(review.approverStakeholderId) : "Marketing operations"
          : undefined,
      meta: status === "Approved" && review.approvedOn ? fmtDate(review.approvedOn) : status === "Submitted" ? "Waiting" : undefined,
    },
  ];
}

/** FR-7.1.05. A close-out link opens the form already pointed at its campaign. */
function draftForCampaign(l: Learning, campaignId: string | null | undefined): ReviewDraft | null {
  const campaign = l.db.campaigns.find((c) => c.id === campaignId);
  if (!campaign || !canWriteReview(l.role)) return null;
  return {
    ...emptyReviewDraft(campaign.brandId, l.me?.id ?? "", l.edb),
    campaignId: campaign.id,
    title: `${campaign.name} post-launch review`,
  };
}

/**
 * LRN-001. A close-out link for a role that cannot file a review shows that campaign's
 * reviews, and says who files them.
 */
function readOnlyCampaign(l: Learning, campaignId: string | null | undefined): string | null {
  if (canWriteReview(l.role)) return null;
  return l.db.campaigns.some((c) => c.id === campaignId) ? (campaignId as string) : null;
}

/**
 * LRN-006. Where a new review starts: the active scope's brand, else the writer's only
 * brand. Enterprise-wide stays a choice for the CMO and the Head of Brand.
 */
function startingBrand(l: Learning): string {
  if (l.scope.brandId) return l.scope.brandId;
  return l.me && l.me.brandIds.length === 1 && !canShareEnterpriseWide(l.me, routablePeople()) ? l.me.brandIds[0] : "";
}

export function ReviewsTab({ l, campaignId }: { l: Learning; campaignId?: string | null }) {
  const list = useListView("reviews", ["campaign"]);
  const [form, setForm] = useState<ReviewDraft | null>(() => draftForCampaign(l, campaignId));
  const [onlyCampaign, setOnlyCampaign] = useState<string | null>(() => readOnlyCampaign(l, campaignId));
  const viewedCampaign = l.db.campaigns.find((c) => c.id === onlyCampaign);
  const [openId, setOpenId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<LearningReview | null>(null);
  const { view, change } = list;

  const rows = visibleReviews(l.reviews.records, l.access, l.scope)
    .filter((r) => !onlyCampaign || r.campaignId === onlyCampaign)
    .sort(newestFirst);
  const facets = tagFacets(rows, l.options);
  const lookup = { options: l.options, db: l.db };
  const opened = rows.find((r) => r.id === openId);
  const addTag = (ref: string) => { if (!view.tags.includes(ref)) change({ tags: [...view.tags, ref] }); };
  const campaignName = (r: LearningReview) => l.db.campaigns.find((c) => c.id === r.campaignId)?.name ?? "";
  const startNew = () => setForm(emptyReviewDraft(startingBrand(l), l.me?.id ?? "", l.edb));

  /* LRN-003: the routed approver decides, and the author is told either way. */
  const [returning, setReturning] = useState<LearningReview | null>(null);
  const tellAuthor = (review: LearningReview, decision: "Approved" | "Changes requested" | "Rejected", note: string) => {
    const notice = reviewDecidedNotice(review, decision, { id: l.me?.id ?? "", name: l.me?.name ?? l.role }, note, DEMO_NOW_ISO);
    if (notice) l.notifications.createIn(notice);
  };
  const approve = (review: LearningReview) => {
    const result = approveReview(review, l.role, l.me?.id ?? "");
    if (result.ok === false) return void toast.error(result.error);
    l.reviews.updateIn(review.id, result.patch);
    tellAuthor(review, "Approved", "");
    toast.success(`Approved ${review.id}`);
  };
  const sendBack = (review: LearningReview, note: string) => {
    const result = requestReviewChanges(review, l.role, l.me?.id ?? "", note);
    if (result.ok === false) return void toast.error(result.error);
    l.reviews.updateIn(review.id, result.patch);
    tellAuthor(review, "Changes requested", note);
    toast.success(`${review.id} sent back`);
  };
  /* Report R39: a review can be rejected outright, with a reason. */
  const [rejecting, setRejecting] = useState<LearningReview | null>(null);
  const reject = (review: LearningReview, note: string) => {
    const result = rejectReview(review, l.role, l.me?.id ?? "", note);
    if (result.ok === false) return void toast.error(result.error);
    l.reviews.updateIn(review.id, result.patch);
    tellAuthor(review, "Rejected", note);
    toast.success(`${review.id} rejected`);
  };
  const mayDecide = (review: LearningReview) => reviewDecisionBlock(review, l.role, l.me?.id ?? "") === null;

  const columns: Column<LearningReview>[] = [
    { key: "title", label: "Review", sort: (r) => r.title, csv: (r) => r.title, cell: (r) => <button type="button" className="min-w-48 text-left font-medium text-info hover:underline" onClick={() => setOpenId(r.id)}>{r.title}</button> },
    { key: "brand", label: "Brand", sort: (r) => l.brandName(r.brandId), csv: (r) => l.brandName(r.brandId), cell: (r) => <span className="text-sm">{l.brandName(r.brandId)}</span> },
    { key: "campaign", label: "Campaign", sort: campaignName, csv: campaignName, cell: (r) => <span className="text-sm">{campaignName(r)}</span> },
    { key: "source", label: "Learned from", sort: (r) => r.learnedFrom, csv: (r) => r.learnedFrom, cell: (r) => <span className="text-sm">{r.learnedFrom}</span> },
    {
      key: "tags",
      label: "Tags",
      csv: (r) => reviewTagRefs(r).map(l.labelOf).join("; "),
      cell: (r) => (
        <div className="flex w-64 flex-wrap gap-1">
          {reviewTagRefs(r).map((ref) => <TagChip key={ref} label={l.labelOf(ref)} onClick={() => addTag(ref)} />)}
        </div>
      ),
    },
    { key: "lessons", label: "Lessons", right: true, sort: (r) => r.lessons.length, csv: (r) => r.lessons.join("; "), cell: (r) => r.lessons.length },
    { key: "owner", label: "Owner", sort: (r) => l.personName(r.ownerStakeholderId), csv: (r) => l.personName(r.ownerStakeholderId), cell: (r) => <span className="text-sm">{l.personName(r.ownerStakeholderId)}</span> },
    { key: "completed", label: "Completed", sort: (r) => r.completedOn, csv: (r) => r.completedOn, cell: (r) => <span className="whitespace-nowrap text-sm">{r.completedOn ? fmtDate(r.completedOn) : "Not submitted"}</span> },
    { key: "status", label: "Status", sort: (r) => r.status, csv: (r) => r.status, cell: (r) => <StatusBadge status={REVIEW_TONE[r.status]}>{r.status}</StatusBadge> },
    {
      key: "open",
      label: "Open",
      right: true,
      cell: (r) => (
        <button
          type="button"
          aria-label={`Open review ${r.id}`}
          onClick={() => setOpenId(r.id)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  /* What the opened review feeds: the playbooks in view whose current version was built from it. */
  const builtFromOpened = opened
    ? visiblePlaybooks(l.playbooks.records, l.access, l.scope).filter((p) => currentVersion(p).sourceReviewIds.includes(opened.id))
    : [];
  const openedCampaign = opened ? l.db.campaigns.find((c) => c.id === opened.campaignId) : undefined;

  const writer = canWriteReview(l.role);
  return (
    <div className="space-y-2">
      {!writer && !viewedCampaign && <p className="text-xs text-muted-foreground">Every role can search. {ROLE_MAPPING_NOTE}</p>}
      {viewedCampaign && (
        <p className="text-xs text-muted-foreground" data-testid="review-view-only">
          View only: the post-launch review for {viewedCampaign.name} is filed by {l.personName(viewedCampaign.ownerStakeholderId)}.{" "}
          <button type="button" className="text-info underline" onClick={() => setOnlyCampaign(null)}>Show all reviews</button>
        </p>
      )}
      <LearningList
        list={list}
        rows={rows}
        columns={columns}
        statusOf={(r) => r.status}
        searchLabel="Search reviews and tags"
        filter={(all, v) => searchReviews(all, { query: v.search, status: v.status, learnedFrom: v.source, tags: v.tags }, lookup)}
        empty={
          <EmptyState
            icon={BookOpen}
            title={viewedCampaign ? `No post-launch review filed yet for ${viewedCampaign.name}.` : "No reviews in this scope"}
            hint="Post-launch reviews hold what worked, what slipped and what to change, so the next plan starts from them."
            action={writer ? { label: "New review", onClick: startNew } : undefined}
          />
        }
        filters={
          <>
            <Select value={view.source || ALL} onValueChange={(v) => change({ source: v === ALL ? "" : v })}>
              <SelectTrigger className="h-8 w-36" aria-label="Filter by learned from"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Learned from any</SelectItem>
                {lessonSourcesFor("", l.edb).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value="" onValueChange={addTag}>
              <SelectTrigger className="h-8 w-40" aria-label="Filter by tag"><SelectValue placeholder="Filter by tag" /></SelectTrigger>
              <SelectContent>
                {TAG_KINDS.filter((kind) => facets.some((f) => f.kind === kind)).map((kind) => (
                  <SelectGroup key={kind}>
                    <SelectLabel>{TAG_KIND_LABEL[kind]}</SelectLabel>
                    {facets.filter((f) => f.kind === kind).map((f) => <SelectItem key={f.ref} value={f.ref}>{f.label} ({f.count})</SelectItem>)}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </>
        }
        below={
          view.tags.length > 0 && (
            <div role="group" className="flex flex-wrap items-center gap-1" aria-label="Chosen tags">
              <span className="text-xs text-muted-foreground">Carrying:</span>
              {view.tags.map((ref) => <TagChip key={ref} label={l.labelOf(ref)} onRemove={() => change({ tags: view.tags.filter((t) => t !== ref) })} />)}
            </div>
          )
        }
        actions={writer && <Button size="sm" onClick={startNew}><Plus className="mr-1 h-3 w-3" /> New review</Button>}
      />

      {form && <ReviewForm l={l} initial={form} onClose={() => setForm(null)} />}

      <Sheet open={!!opened} onOpenChange={(open) => !open && setOpenId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {opened && (
            <>
              <SheetHeader>
                <SheetTitle>{opened.title}</SheetTitle>
                <SheetDescription>
                  {opened.id}, {l.brandName(opened.brandId)}, owned by {l.personName(opened.ownerStakeholderId)}
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <StatusBadge status={REVIEW_TONE[opened.status]}>{opened.status}</StatusBadge>
                  {opened.status === "Submitted" && <span className="text-xs text-muted-foreground" data-testid="review-status-line">{reviewStatusLine(opened, l.personName)}</span>}
                  {opened.status === "Draft" && opened.changesRequested && (
                    <span className="text-xs" data-testid="review-changes-note">Sent back by {l.personName(opened.changesRequested.by)}: {opened.changesRequested.note}</span>
                  )}
                  {opened.approvedOn && <span className="text-xs text-muted-foreground">Approved {fmtDate(opened.approvedOn)} by {l.personName(opened.approvedBy ?? "")}</span>}
                </div>
                <WorkflowPreview label="Review stage" steps={reviewStage(opened, l.personName)} className="rounded-md border p-3" />
                <dl className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted-foreground">Campaign</dt>
                    <dd>
                      {!openedCampaign ? (
                        "None linked"
                      ) : canReachPath(l.role, "/campaigns") ? (
                        <Link to={`/campaigns/${openedCampaign.id}`} className="text-info hover:underline">{openedCampaign.name}</Link>
                      ) : (
                        openedCampaign.name
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Completed</dt>
                    <dd>{opened.completedOn ? fmtDate(opened.completedOn) : "Not submitted"}</dd>
                  </div>
                </dl>
                <p><span className="text-muted-foreground">Learned from: </span>{opened.learnedFrom}</p>
                <p><span className="text-muted-foreground">What worked: </span>{opened.whatWorked || "Not written yet"}</p>
                <p><span className="text-muted-foreground">What slipped: </span>{opened.whatSlipped || "Not written yet"}</p>
                <p><span className="text-muted-foreground">What to change: </span>{opened.whatToChange || "Not written yet"}</p>
                <div>
                  <p className="text-muted-foreground">{plural(opened.lessons.length, "lesson")}</p>
                  <ul className="list-disc pl-5">{opened.lessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>
                </div>
                <div className="flex flex-wrap gap-1">{reviewTagRefs(opened).map((ref) => <TagChip key={ref} label={l.labelOf(ref)} />)}</div>
                <div>
                  <p className="text-muted-foreground">
                    {builtFromOpened.length === 0 ? "No playbook is built from this review yet." : `Built into ${plural(builtFromOpened.length, "playbook")}`}
                  </p>
                  <ul className="list-disc pl-5">
                    {builtFromOpened.map((p) => (
                      <li key={p.id}>
                        {currentVersion(p).title} <span className="font-mono text-xs text-muted-foreground">{p.id}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  {canEditReview(opened, l.role) && <Button size="sm" variant="outline" onClick={() => { setOpenId(null); setForm(draftFromReview(opened)); }}>{opened.status === "Draft" ? "Continue" : "Edit"}</Button>}
                  {mayDecide(opened) && <Button size="sm" onClick={() => approve(opened)}>Approve</Button>}
                  {mayDecide(opened) && <Button size="sm" variant="outline" onClick={() => setReturning(opened)}>Request changes</Button>}
                  {mayDecide(opened) && <Button size="sm" variant="outline" onClick={() => setRejecting(opened)}>Reject</Button>}
                  {canDeleteReview(opened, l.role) && <Button size="sm" variant="ghost" onClick={() => setToDelete(opened)}>Delete draft</Button>}
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <DecisionConfirm
        open={returning !== null}
        verb="Request changes"
        object={returning?.id ?? ""}
        consequence={`${returning?.id ?? "The review"} goes back to its author as a draft, with your note. It stays out of the learning base until approved.`}
        reasonRequired
        onConfirm={(note) => {
          const was = returning;
          setReturning(null);
          if (was) sendBack(was, note);
        }}
        onCancel={() => setReturning(null)}
      />
      <DecisionConfirm
        open={rejecting !== null}
        verb="Reject"
        object={rejecting?.id ?? ""}
        consequence={`${rejecting?.id ?? "The review"} is rejected and stays out of the learning base. Its author reads your reason.`}
        onConfirm={(note) => {
          const was = rejecting;
          setRejecting(null);
          if (was) reject(was, note);
        }}
        onCancel={() => setRejecting(null)}
      />

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this draft?</AlertDialogTitle>
            <AlertDialogDescription>{toDelete?.title} will be removed. Nothing links to a draft.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (!toDelete) return;
              l.reviews.removeFrom(toDelete.id);
              toast.success(`Deleted ${toDelete.id}`);
              setToDelete(null);
              setOpenId(null);
            }}>Delete draft</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
