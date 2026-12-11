/**
 * What the document routes to a lead or a VP, on the approvals page: a specialist's
 * submission waiting on its lead, and a configuration change waiting on a VP. Each
 * record stays in its own module. This is where the person it reached decides it.
 */

import { DecisionConfirm } from "@/components/marcomm/DecisionConfirm";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { WaitingChip } from "@/components/approvals/WaitingChip";
import { Button } from "@/components/ui/button";
import { CardHeading } from "@/components/platform/CardHeading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { businessModelOf, getEnterpriseDB } from "@/data/enterprise";
import { fmtMoney } from "@/data/enterprise/accounts";
import { brandLabel } from "@/data/enterprise/accessUsers";
import {
  ADTECH_COLLECTIONS, budgetChangeWaitsOn, budgetRequestText, decideBudgetChange, getAdtechSeed,
  type BudgetChange, type MediaLine,
} from "@/data/enterprise/adtech";
import { BRAND_COLLECTIONS, getBrandMarketSeed, type TargetSegment } from "@/data/enterprise/brandMarket";
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ChannelRegisterEntry } from "@/data/enterprise/channelCreative";
import {
  BLANK_SIGNOFF, CHANGED_AFTER_SUBMISSION, CHANNEL_COLLECTIONS, approveChannelBudget, canApproveAboveLimit, getChannelsSeed,
  reserveQueue, reserveQueueTitle, splitChangeText, visibleBrandIds,
  type ChannelLine, type ChannelSignoff, type ChannelSplit, type ReserveLimit, type ReserveQueueItem,
} from "@/data/enterprise/channels";
import { AUTOMATION_COLLECTIONS, getAutomationSeed } from "@/data/enterprise/automation";
import { BRIEF_COLLECTIONS, getCreativeSeed, type CreativeBrief } from "@/data/enterprise/creative";
import { briefReviewDecisionNotice, copyDeckDecisionNotice } from "@/data/enterprise/creativeNotices";
import {
  LEARNING_COLLECTIONS, approveReview, getLearningSeed, requestReviewChanges, reviewDecidedNotice, type LearningReview,
} from "@/data/enterprise/learning";
import { CUSTOMER_COLLECTIONS, getCustomersSeed } from "@/data/enterprise/customers";
import {
  CLAIM_ROUTE, claimDecisionBlock, claimRouteStatus, claimStepLabel, type ClaimRequest,
} from "@/data/enterprise/guardrailRequests";
import { useClaimRequests } from "@/components/guardrails/useClaimRequests";
import { PlanQueue } from "@/components/planning/PlanQueue";
import { useDxpEnv } from "@/components/dxp/useDxpEnv";
import { useLocalizationEnv } from "@/components/localization/useLocalizationEnv";
import { checksOutstanding, checksOwnedBy } from "@/data/enterprise/localization";
import { routablePeople } from "@/data/enterprise/access";
import { entryReviewQueue, reviewHold } from "@/data/enterprise/dxp";
import { usePlanFlow } from "@/components/planning/usePlanFlow";
import { DATA_COLLECTIONS, getCustomerDataSeed } from "@/data/enterprise/customerData";
import {
  CONFIG_APPROVER_ROLES, CONFIG_CHANGE_COLLECTION, configApprovedNotices, configRecordOwner, configRejectedNotice, decideConfigChange, decideLeadReview, leadDecisionBlock,
  type ConfigChange, type LeadReview,
} from "@/data/enterprise/orgApproval";
import { getPlanningSeed, planningRights, unitOfFocusArea, type PlanRequest, type WeightSet } from "@/data/enterprise/planning";
import { decideStudySetup, getResearchSeed, studySetupTitle, type ResearchStudy } from "@/data/enterprise/research";
import {
  WORKFLOW_CHANGE_COLLECTION, canApproveWorkflowChange, decideWorkflowChange, proposalMessage, versionLabel,
  type WorkflowChange,
} from "@/data/enterprise/workflowChange";
import { getSeedDB } from "@/data/seed";
import type { Notification, Workflow, WorkflowStage } from "@/data/types";
import { currencyOf } from "@/data/enterprise/scorecard";
import { SOCIAL_COLLECTIONS, decidePost, getSocialSeed, withFreshId, type SocialPost } from "@/data/enterprise/social";
import {
  STORE_BUDGET_COLLECTION, STORE_BUDGET_ESCALATION_ROLE, escalateIntakeLeadReview, storeBudgetBlock,
  storeBudgetSeed, type StoreBudget,
} from "@/data/enterprise/storeBudget";
import {
  decideClearedRequest, freshNotice, intakeLeadDecision, leadDecisionNotices, storeOfRequest, titleOf, waitingOnPlanDecision,
  type ChainContext,
} from "@/data/enterprise/storePromotion";
import type { FocusArea } from "@/data/enterprise/types";
import {
  STORE_CHECKLIST_COLLECTION, checklistTitle, decideChecklist, storeChecklistSeed, type StoreChecklist,
} from "@/data/enterprise/storeChecklist";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { useHeldCollection, useLiveDB } from "@/data/useLiveDB";
import { fmtDate, fmtStamp } from "@/lib/format";
import { HELD_CURRENCY, fmtMoneyIn } from "@/lib/money";
import { useRole, useViewOnlyLine } from "@/lib/rbac";
import { useCollection, type Collection, type StoreRecord } from "@/store/DataStore";
import { signedInPersonIn } from "@/data/enterprise/accessUsers";

interface LeadRow {
  key: string;
  module: string;
  title: string;
  review: LeadReview;
  write: (review: LeadReview) => void;
  /** A module with its own decision rule decides here instead, and says why it refused. */
  decide?: (state: "Approved" | "Changes requested", note: string) => string | null;
  approveLabel?: string;
  returnLabel?: string;
  /** APPR-004. Why Approve is not offered: the text stands where the button was. */
  approveBlock?: string | null;
  /** APPR-004. Passes the item up instead, and says why it refused. */
  escalate?: (note: string) => string | null;
}

const NO_CHANGES: ConfigChange[] = [];
const NO_WORKFLOW_CHANGES: WorkflowChange[] = [];

const waitingOn = (row: { leadReview?: LeadReview }, id: string): boolean =>
  row.leadReview?.state === "Waiting" && row.leadReview.leadStakeholderId === id;

/** Where an intake request came from on its way to this lead. */
function intakeModule(review: LeadReview): string {
  if (review.escalatedFrom) return `Intake request, escalated by the ${review.escalatedFrom.role},`;
  if (review.clearedBy) return `Intake request, cleared by the ${review.clearedBy.role},`;
  return review.resubmittedAt ? "Intake request, resubmitted," : "Intake request";
}

function useLeadRows(actorId: string): LeadRow[] {
  const { role } = useRole();
  const db = useLiveDB();
  const requests = useHeldCollection<PlanRequest>("intakeRequests", getEnterpriseDB().intakeRequests);
  const budgets = useHeldCollection<StoreBudget>(STORE_BUDGET_COLLECTION, storeBudgetSeed());
  const briefs = useHeldCollection<CreativeBrief>(BRIEF_COLLECTIONS.briefs, getCreativeSeed().briefs);
  const checklists = useHeldCollection<StoreChecklist>(STORE_CHECKLIST_COLLECTION, storeChecklistSeed());
  const posts = useHeldCollection<SocialPost>(SOCIAL_COLLECTIONS.posts, getSocialSeed().posts);
  const studies = useHeldCollection<ResearchStudy>("research.studies", getResearchSeed().studies);
  const reviews = useHeldCollection<LearningReview>(LEARNING_COLLECTIONS.reviews, getLearningSeed().reviews);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const me = db.stakeholders.find((s) => s.id === actorId);
  const chain: ChainContext = { people: db.stakeholders, budgets: budgets.records, events: db.events, at: DEMO_NOW_ISO };
  const tell = (notices: readonly Notification[]) => {
    const stored = [...notifications.records];
    for (const notice of notices) {
      const fresh = freshNotice(notice, stored);
      stored.push(fresh);
      notifications.createIn(fresh);
    }
  };
  /* DXP-001: web entries in review routed to this person, decided by the module's own move rules. */
  const dxp = useDxpEnv();
  const entryRows = entryReviewQueue(dxp.entries.records, dxp.stateLog.records, routablePeople(), actorId).map((item): LeadRow => ({
    key: item.entry.id,
    module: "Web entry",
    title: item.entry.title,
    review: { submittedBy: item.submittedBy, submittedAt: item.submittedAt, leadRole: me?.role ?? role, leadStakeholderId: actorId, state: "Waiting" },
    write: () => undefined,
    decide: (state, note) => dxp.moveEntry(item.entry.id, state === "Approved" ? "Approved" : "Draft", note),
    /* DXP-002: an entry the Publish check holds cannot be approved. */
    approveBlock: reviewHold(dxp.checkOf(item.entry)),
    returnLabel: "Back to draft",
  }));
  /* LOC-002: translations waiting on this person's local review, decided by the module's own checks. */
  const loc = useLocalizationEnv();
  const localRows = loc.tasks.records
    .filter((t) => t.status === "In review" && checksOwnedBy(t, actorId).some((key) => checksOutstanding(t).includes(key)))
    .map((t): LeadRow => ({
      key: t.id,
      module: `Local review, ${loc.marketOf(t.marketId)?.locale ?? t.marketId}, due ${fmtDate(t.dueDate)},`,
      title: loc.entryTitle(t.entryId),
      review: { submittedBy: loc.visibleRequests.find((r) => r.id === t.requestId)?.requestedBy ?? "", submittedAt: DEMO_NOW_ISO, leadRole: me?.role ?? role, leadStakeholderId: actorId, state: "Waiting" },
      write: () => undefined,
      decide: (state, note) =>
        state === "Approved" ? loc.passChecks(t.id, checksOwnedBy(t, actorId), note) : loc.returnTask(t.id, note),
      returnLabel: "Request changes",
    }));
  return [
    ...entryRows,
    ...localRows,
    /* RES-001. A study setup goes into field only on this decision. */
    ...studies.records.filter((s) => s.status === "Awaiting setup approval" && waitingOn(s, actorId)).map((s): LeadRow => ({
      key: s.id, module: "Study setup", title: studySetupTitle(s.name), review: s.leadReview as LeadReview,
      /* Never reached: `decide` writes the status and the review together. */
      write: () => undefined,
      decide: (state, note) => {
        const outcome = decideStudySetup(s, state, { id: actorId, role }, note, DEMO_NOW_ISO);
        if (outcome.ok === false) return outcome.error;
        studies.updateIn(s.id, outcome.patch);
        return null;
      },
      approveLabel: "Approve setup",
      returnLabel: "Request changes",
    })),
    /* APPR-004. A store-level approval stays inside what is left of the store budget. WF-007:
       each decision tells the next decider and the requester; an event request moves on to the
       Trade Events Manager (PLAN-006). */
    ...requests.records.filter((r) => waitingOn(r, actorId)).map((r): LeadRow => ({
      key: r.id,
      module: intakeModule(r.leadReview as LeadReview),
      title: r.name,
      review: r.leadReview as LeadReview,
      write: (leadReview) => requests.updateIn(r.id, { leadReview }),
      decide: (state, note) => {
        const outcome = intakeLeadDecision(r, state, actorId, note, { budgets: budgets.records, requests: requests.records, people: db.stakeholders, chain });
        if (outcome.ok === false) return outcome.error;
        requests.updateIn(r.id, { leadReview: outcome.leadReview });
        tell(outcome.notices);
        return null;
      },
      approveBlock: storeBudgetBlock(r, budgets.records, requests.records),
      escalate: (note) => {
        const outcome = escalateIntakeLeadReview(r, actorId, db.stakeholders, note, DEMO_NOW_ISO);
        if (outcome.ok === false) return outcome.error;
        requests.updateIn(r.id, { leadReview: outcome.leadReview });
        tell(leadDecisionNotices(r, outcome.leadReview, "Escalated", chain));
        return null;
      },
    })),
    /* WF-007 step 5 (EXEC-005). A Store Manager's activation checklist, with its photo proof. */
    ...checklists.records.filter((c) => waitingOn(c, actorId)).map((c): LeadRow => ({
      key: c.id,
      module: `Store checklist, ${c.store}${c.photoProof ? `, photo ${c.photoProof}` : ""},`,
      title: `${checklistTitle(c)} checklist`,
      review: c.leadReview as LeadReview,
      write: () => undefined,
      decide: (state, note) => {
        if (!me) return "Sign in as a person to decide this.";
        const outcome = decideChecklist(c, state, me, note, DEMO_NOW_ISO);
        if (outcome.ok === false) return outcome.error;
        checklists.updateIn(c.id, outcome.patch);
        tell(outcome.notices);
        return null;
      },
    })),
    /* WF-002 step 2: the author hears the lead's decision, with the note on a send-back. */
    ...briefs.records.filter((b) => waitingOn(b, actorId)).map((b): LeadRow => ({
      key: b.id, module: "Creative brief", title: b.title, review: b.leadReview as LeadReview,
      write: () => undefined,
      decide: (state, note) => {
        const review = b.leadReview as LeadReview;
        const blocked = leadDecisionBlock(review, actorId);
        if (blocked) return blocked;
        if (state === "Changes requested" && !note.trim()) return "Say what needs to change.";
        const decided = decideLeadReview(review, state, actorId, note, DEMO_NOW_ISO);
        briefs.updateIn(b.id, { leadReview: decided });
        const notice = briefReviewDecisionNotice(b, decided, me?.name ?? role);
        if (notice) notifications.createIn(withFreshId(notice, notifications.records));
        return null;
      },
      returnLabel: "Request changes",
    })),
    /* CRE-006 (Assumption): a Copywriter's copy deck waits on the Creative Lead, decided as a brief is. */
    ...briefs.records.filter((b) => waitingOn({ leadReview: b.copyDeck?.review }, actorId)).map((b): LeadRow => ({
      key: `${b.id} copy deck`, module: "Copy deck", title: b.title, review: b.copyDeck?.review as LeadReview,
      write: () => undefined,
      decide: (state, note) => {
        const deck = b.copyDeck;
        if (!deck?.review) return "This copy deck is not waiting on a review.";
        const blocked = leadDecisionBlock(deck.review, actorId);
        if (blocked) return blocked;
        if (state === "Changes requested" && !note.trim()) return "Say what needs to change.";
        const decided = decideLeadReview(deck.review, state, actorId, note, DEMO_NOW_ISO);
        briefs.updateIn(b.id, { copyDeck: { ...deck, review: decided } });
        const notice = copyDeckDecisionNotice(b, decided, me?.name ?? role);
        if (notice) notifications.createIn(withFreshId(notice, notifications.records));
        return null;
      },
      returnLabel: "Request changes",
    })),
    /* LRN-003, WF-002 step 13: a post-launch review waits on its author's VP or head. */
    ...reviews.records.filter((r) => r.status === "Submitted" && r.approverStakeholderId === actorId).map((r): LeadRow => ({
      key: r.id,
      module: "Post-launch review",
      title: r.title,
      review: {
        submittedBy: r.submittedBy || r.ownerStakeholderId, submittedAt: r.completedOn ? `${r.completedOn}T00:00:00.000Z` : DEMO_NOW_ISO,
        leadRole: me?.role ?? role, leadStakeholderId: actorId, state: "Waiting",
      },
      write: () => undefined,
      decide: (state, note) => {
        const outcome = state === "Approved" ? approveReview(r, role, actorId) : requestReviewChanges(r, role, actorId, note);
        if (outcome.ok === false) return outcome.error;
        reviews.updateIn(r.id, outcome.patch);
        const notice = reviewDecidedNotice(r, state, { id: actorId, name: me?.name ?? role }, note, DEMO_NOW_ISO);
        if (notice) notifications.createIn(withFreshId(notice, notifications.records));
        return null;
      },
      returnLabel: "Request changes",
    })),
    /* WF-009: a post is decided by the same rule as on its panel, and the author is told. */
    ...posts.records.filter((p) => waitingOn(p, actorId)).map((p): LeadRow => ({
      key: p.id, module: "Social post", title: p.copy, review: p.leadReview as LeadReview,
      write: () => undefined,
      decide: (state, note) => {
        const outcome = decidePost(p, state, { id: actorId, role, brandIds: me?.brandIds ?? [], name: me?.name }, note, DEMO_NOW_ISO);
        if (outcome.ok === false) return outcome.error;
        posts.updateIn(p.id, outcome.patch);
        for (const notice of outcome.notices ?? []) notifications.createIn(withFreshId(notice, notifications.records));
        return null;
      },
      returnLabel: "Request changes",
    })),
  ];
}

/**
 * XC-004: both decisions open the shared confirm, naming the item and what follows.
 * Approve takes an optional note; Send back and Reject need a reason.
 */
function Decide({
  label, onApprove, onReturn, returnLabel, approveConsequence, returnConsequence, approveLabel = "Approve", approveBlock, onEscalate,
}: {
  label: string;
  approveLabel?: string;
  onApprove: (note: string) => void;
  onReturn: (note: string) => void;
  returnLabel: string;
  approveConsequence: string;
  returnConsequence: string;
  /** APPR-004. When set, it replaces Approve. */
  approveBlock?: string | null;
  onEscalate?: (note: string) => void;
}) {
  const [asking, setAsking] = useState<"approve" | "return" | "escalate" | null>(null);
  const escalateLabel = `Escalate to ${STORE_BUDGET_ESCALATION_ROLE}`;
  const verb = asking === "return" ? returnLabel : asking === "escalate" ? escalateLabel : approveLabel;
  /* ACCESS-001: a view as someone else offers no decision. */
  const viewOnly = useViewOnlyLine();
  if (viewOnly) return <p className="text-xs text-muted-foreground" data-testid="view-only-decision">{viewOnly}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" className="h-8" aria-label={`${returnLabel} ${label}`} onClick={() => setAsking("return")}>{returnLabel}</Button>
      {approveBlock ? (
        <>
          <span className="max-w-xs text-xs text-destructive" role="status" data-testid="lead-queue-approve-block">{approveBlock}</span>
          {onEscalate && (
            <Button size="sm" variant="outline" className="h-8" aria-label={`${escalateLabel} ${label}`} onClick={() => setAsking("escalate")}>Escalate</Button>
          )}
        </>
      ) : (
        <Button size="sm" className="h-8" aria-label={`${approveLabel} ${label}`} onClick={() => setAsking("approve")}>{approveLabel}</Button>
      )}
      <DecisionConfirm
        open={asking !== null}
        verb={verb}
        object={label}
        consequence={
          asking === "return"
            ? returnConsequence
            : asking === "escalate"
              ? `${label} goes to the ${STORE_BUDGET_ESCALATION_ROLE}, who decides it instead of you.`
              : approveConsequence
        }
        reasonRequired={asking === "return"}
        onConfirm={(note) => {
          const was = asking;
          setAsking(null);
          if (was === "return") onReturn(note);
          else if (was === "escalate") onEscalate?.(note);
          else onApprove(note);
        }}
        onCancel={() => setAsking(null)}
      />
    </div>
  );
}

function LeadQueue({ actorId, personName }: { actorId: string; personName: (id: string) => string }) {
  const rows = useLeadRows(actorId);
  const decide = (row: LeadRow, state: "Approved" | "Changes requested", note: string) => {
    if (row.decide) {
      const refused = row.decide(state, note);
      if (refused) return void toast.error(refused);
      return void toast.success(state === "Approved" ? `${row.key} approved` : `${row.key} sent back`);
    }
    const blocked = leadDecisionBlock(row.review, actorId);
    if (blocked) return void toast.error(blocked);
    if (state === "Changes requested" && !note.trim()) return void toast.error("Say what needs to change.");
    row.write(decideLeadReview(row.review, state, actorId, note, DEMO_NOW_ISO));
    toast.success(state === "Approved" ? `${row.key} approved` : `${row.key} sent back`);
  };
  const escalate = (row: LeadRow, note: string) => {
    const refused = row.escalate?.(note) ?? null;
    if (refused) return void toast.error(refused);
    toast.success(`${row.key} escalated to the ${STORE_BUDGET_ESCALATION_ROLE}`);
  };
  if (rows.length === 0) return null;
  return (
    <Card data-testid="lead-queue">
      <CardHeading
        title="From your team"
        description="Submissions waiting on your check before they move on."
        right={
          <>
            <WaitingChip count={rows.length} />
          </>
        }
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="lead-queue-row" data-row-id={row.key}>
              <span className="min-w-0">
                <span className="block truncate font-medium">{row.title}</span>
                <span className="text-xs text-muted-foreground">{row.module} from {personName(row.review.submittedBy)}, {fmtStamp(row.review.submittedAt)} UTC</span>
              </span>
              <Decide
                label={row.key}
                returnLabel={row.returnLabel ?? "Send back"}
                approveLabel={row.approveLabel}
                approveConsequence={`${row.key} moves on to its next step.`}
                returnConsequence={`${row.key} goes back to the person who sent it, with your reason.`}
                onApprove={(note) => decide(row, "Approved", note)}
                onReturn={(note) => decide(row, "Changes requested", note)}
                approveBlock={row.approveBlock}
                onEscalate={row.escalate ? (note) => escalate(row, note) : undefined}
              />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * WF-007 step 2 to 3 (APPR-002, APPR-004). A request every lead has cleared waits here on
 * the plan approver, with what it costs and which store it is charged to. Approve enters
 * it in the annual plan, as on Planning > Intake; Decline needs a reason (PLAN-005). The
 * requester and the leads who cleared it are told either way.
 */
function PlanDecisionQueue({ actorId, personName }: { actorId: string; personName: (id: string) => string }) {
  const { role } = useRole();
  const db = useLiveDB();
  const edb = getEnterpriseDB();
  const planning = getPlanningSeed();
  const requests = useHeldCollection<PlanRequest>("intakeRequests", edb.intakeRequests);
  const budgets = useHeldCollection<StoreBudget>(STORE_BUDGET_COLLECTION, storeBudgetSeed());
  const flow = usePlanFlow();
  const weightSets = useHeldCollection<WeightSet>("planning.weights", planning.weights);
  const focusAreas = useHeldCollection<FocusArea>("strategy.focusAreas", edb.focusAreas);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  if (!planningRights(role).canApprovePlan) return null;
  const rows = waitingOnPlanDecision(requests.records);
  if (rows.length === 0) return null;
  const me = db.stakeholders.find((s) => s.id === actorId);

  const decide = (request: PlanRequest, decision: "Approved" | "Declined", reason: string) => {
    if (!me) return void toast.error("Sign in as a person to decide this.");
    const outcome = decideClearedRequest(request, decision, reason, me, {
      people: db.stakeholders, budgets: budgets.records, events: db.events, at: DEMO_NOW_ISO,
      weights: weightSets.records[0]?.weights ?? planning.weights[0].weights,
      businessUnitId: unitOfFocusArea(request.focusAreaId, focusAreas.records, db.strategies),
    });
    if (outcome.ok === false) return void toast.error(outcome.error);
    requests.updateIn(request.id, outcome.patch);
    /* FIN-007, as on Planning > Intake: the line is on Budget structure "Awaiting finance", and finance is told. */
    flow.enterPlan(request, outcome.planLine);
    if (decision === "Approved") flow.tellFinance(request);
    const stored = [...notifications.records];
    for (const notice of outcome.notices) {
      const fresh = freshNotice(notice, stored);
      stored.push(fresh);
      notifications.createIn(fresh);
    }
    toast.success(decision === "Approved" ? `${request.id} entered the annual plan` : `${request.id} declined`);
  };

  return (
    <Card data-testid="plan-decision-queue">
      <CardHeading
        title="Requests cleared by your team"
        description="Intake requests their leads have cleared. Approve enters one in the annual plan; finance then approves its budget line."
        right={<WaitingChip count={rows.length} />}
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {rows.map((r) => {
            const review = r.leadReview as LeadReview;
            const store = storeOfRequest(r, budgets.records);
            const cleared = review.clearedBy
              ? `cleared by ${titleOf(db.stakeholders.find((p) => p.id === review.clearedBy?.stakeholderId), review.clearedBy.role)} and ${titleOf(db.stakeholders.find((p) => p.id === review.decidedBy), review.leadRole)}`
              : `cleared by ${titleOf(db.stakeholders.find((p) => p.id === review.decidedBy), review.leadRole)}`;
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="plan-decision-row" data-row-id={r.id}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.name} · {fmtMoneyIn(r.requestedBudget, HELD_CURRENCY)}{store ? ` · ${store}` : ""}</span>
                  <span className="text-xs text-muted-foreground">
                    From {personName(review.submittedBy)}, {cleared}, {fmtStamp(review.decidedAt ?? review.submittedAt)} UTC.{" "}
                    <Link className="underline-offset-2 hover:underline" to="/planning?tab=intake">Open in Planning</Link>
                  </span>
                </span>
                <Decide
                  label={r.id}
                  returnLabel="Decline"
                  approveConsequence={`${r.name} enters the annual plan at ${fmtMoneyIn(r.requestedBudget, HELD_CURRENCY)}, and ${personName(review.submittedBy)} is told.`}
                  returnConsequence={`${r.name} stays on record as declined${store ? `, its ${store} store budget is freed` : ""}, and ${personName(review.submittedBy)} sees your reason.`}
                  onApprove={(note) => decide(r, "Approved", note)}
                  onReturn={(note) => decide(r, "Declined", note)}
                />
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function ConfigQueue({ actorId, personName }: { actorId: string; personName: (id: string) => string }) {
  const { role } = useRole();
  const people = useLiveDB().stakeholders;
  const changes = useCollection<ConfigChange>(CONFIG_CHANGE_COLLECTION, NO_CHANGES);
  const automation = getAutomationSeed();
  const customers = getCustomersSeed();
  /* Every collection a held write can land in. A new one is added here and at its hold. */
  const targets: Readonly<Record<string, Collection<StoreRecord>>> = {
    [AUTOMATION_COLLECTIONS.triggers]: useCollection<StoreRecord>(AUTOMATION_COLLECTIONS.triggers, automation.triggers),
    [AUTOMATION_COLLECTIONS.rules]: useCollection<StoreRecord>(AUTOMATION_COLLECTIONS.rules, automation.rules),
    [AUTOMATION_COLLECTIONS.slaPolicies]: useCollection<StoreRecord>(AUTOMATION_COLLECTIONS.slaPolicies, automation.slaPolicies),
    [CUSTOMER_COLLECTIONS.rules]: useCollection<StoreRecord>(CUSTOMER_COLLECTIONS.rules, customers.rules),
    [CUSTOMER_COLLECTIONS.settings]: useCollection<StoreRecord>(CUSTOMER_COLLECTIONS.settings, customers.settings),
    [DATA_COLLECTIONS.connectors]: useCollection<StoreRecord>(DATA_COLLECTIONS.connectors, getCustomerDataSeed().connectors),
  };
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const waiting = changes.records.filter((c) => c.status === "Waiting");

  const decide = (change: ConfigChange, decision: "Approved" | "Rejected", note: string) => {
    const outcome = decideConfigChange(change, decision, { id: actorId, role }, note, DEMO_NOW_ISO);
    if (outcome.ok === false) return void toast.error(outcome.error);
    changes.updateIn(change.id, outcome.patch);
    const known = new Set(notifications.records.map((n) => n.id));
    if (decision === "Rejected") {
      /* XC-001: the person who raised it sees the reason, as the confirm promised. */
      const notice = configRejectedNotice({ change, approver: { id: actorId, name: personName(actorId) }, note, at: DEMO_NOW_ISO });
      if (notice && !known.has(notice.id)) notifications.createIn(notice);
      return void toast.success(`${change.id} rejected. The live setting stays as it was.`);
    }
    const target = targets[change.collectionId];
    /* XC-020, AUTO-004: the record's owner and whoever raised it hear that it was approved. */
    const before = change.recordId ? target?.records.find((r) => r.id === change.recordId) : undefined;
    const ownerId = configRecordOwner(change.area, before ?? change.patch, people);
    const notices = configApprovedNotices({ change, record: before, ownerId, approver: { id: actorId, name: personName(actorId) }, at: DEMO_NOW_ISO });
    notices.filter((n) => !known.has(n.id)).forEach((n) => notifications.createIn(n));
    if (change.recordId === "") target?.createIn(change.patch as Omit<StoreRecord, "id">);
    else if (change.patch.removed === true) target?.removeFrom(change.recordId);
    else target?.updateIn(change.recordId, change.patch);
    toast.success(`${change.id} approved and applied`);
  };

  if (!CONFIG_APPROVER_ROLES.includes(role) || waiting.length === 0) return null;
  return (
    <Card data-testid="config-queue">
      <CardHeading
        title="Configuration changes"
        description="Nothing is applied to a live setting until a VP approves it here."
        right={
          <>
            <WaitingChip count={waiting.length} />
          </>
        }
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {waiting.map((change) => (
            <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="config-queue-row" data-row-id={change.id}>
              <span className="min-w-0">
                <span className="block truncate font-medium">{change.area}: {change.summary}</span>
                <span className="text-xs text-muted-foreground">Raised by {personName(change.raisedBy)}, {fmtStamp(change.raisedAt)} UTC</span>
              </span>
              <Decide label={change.id} returnLabel="Reject" approveConsequence={`${change.area}: ${change.summary}. It applies to the live setting at once.`} returnConsequence={`The live setting stays as it was, and ${personName(change.raisedBy)} sees your reason.`} onApprove={(note) => decide(change, "Approved", note)} onReturn={(note) => decide(change, "Rejected", note)} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * ADMIN-003. A workflow edit from Administration waits here on the CMO or a VP. Approval
 * writes the new version; until then the workflow stays on the version it was on.
 */
function WorkflowQueue({ actorId, personName }: { actorId: string; personName: (id: string) => string }) {
  const { role } = useRole();
  const changes = useCollection<WorkflowChange>(WORKFLOW_CHANGE_COLLECTION, NO_WORKFLOW_CHANGES);
  const workflows = useHeldCollection<Workflow>("workflows", getSeedDB().workflows);
  const stages = useHeldCollection<WorkflowStage>("workflowStages", getSeedDB().workflowStages);
  const waiting = changes.records.filter((c) => c.status === "Waiting");

  const decide = (change: WorkflowChange, decision: "Approved" | "Rejected", note: string) => {
    const byId = new Map(stages.records.map((s) => [s.id, s]));
    const outcome = decideWorkflowChange(change, decision, { id: actorId, role }, note, DEMO_NOW_ISO, {
      versions: workflows.records.filter((w) => w.name === change.name),
      stagesOf: (wf) =>
        wf.stageIds.map((id) => byId.get(id)).filter((s): s is WorkflowStage => s !== undefined).sort((a, b) => a.order - b.order),
      allStages: stages.records,
    });
    if (outcome.ok === false) return void toast.error(outcome.error);
    if (outcome.published) {
      for (const stage of outcome.published.stages) stages.createIn(stage);
      workflows.createIn(outcome.published.workflow);
    }
    changes.updateIn(change.id, outcome.patch);
    if (decision === "Rejected") return void toast.success(`${change.name} v${change.toVersion} rejected. v${change.fromVersion} stays current.`);
    toast.success(`Published ${versionLabel(change.lineageId, change.toVersion)} — earlier versions stay in the history, unchanged`, {
      description: change.summary,
    });
  };

  if (!canApproveWorkflowChange(role) || waiting.length === 0) return null;
  return (
    <Card data-testid="workflow-queue">
      <CardHeading
        title="Workflow changes"
        description="A workflow edit is not published until a second person approves it here."
        right={
          <>
            <WaitingChip count={waiting.length} />
          </>
        }
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {waiting.map((change) => (
            <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="workflow-queue-row" data-row-id={change.id}>
              <span className="min-w-0">
                <span className="block font-medium">{proposalMessage(personName(change.raisedBy), change)}</span>
                <span className="text-xs text-muted-foreground">Raised {fmtStamp(change.raisedAt)} UTC</span>
              </span>
              <Decide
                label={`${change.name} v${change.toVersion}`}
                returnLabel="Reject"
                approveConsequence={`v${change.toVersion} becomes the current version. Items already in review stay on v${change.fromVersion}.`}
                returnConsequence={`v${change.fromVersion} stays current, and ${personName(change.raisedBy)} sees your reason.`}
                onApprove={(note) => decide(change, "Approved", note)}
                onReturn={(note) => decide(change, "Rejected", note)}
              />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * CHAN-001. A channel budget above its brand's reserve limit waits on the CMO here as well
 * as on the channel page. It is read from the channel records, so it leaves the moment a
 * signature covers it, wherever that was given.
 */
function ReserveQueue({ actorId, brandIds }: { actorId: string; brandIds: readonly string[] }) {
  const { role } = useRole();
  const db = useLiveDB();
  const edb = getEnterpriseDB();
  const seed = getChannelsSeed();
  const lines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, seed.lines);
  const splits = useHeldCollection<ChannelSplit>(CHANNEL_COLLECTIONS.splits, seed.splits);
  const limits = useHeldCollection<ReserveLimit>(CHANNEL_COLLECTIONS.limits, seed.limits);
  const signoffs = useHeldCollection<ChannelSignoff>(CHANNEL_COLLECTIONS.signoffs, seed.signoffs);
  const channels = useHeldCollection<ChannelRegisterEntry>(CREATIVE_COLLECTIONS.channels, getChannelCreativeSeed().channels);
  const segments = useHeldCollection<TargetSegment>(BRAND_COLLECTIONS.targetSegments, getBrandMarketSeed().targetSegments);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const viewOnly = useViewOnlyLine();

  if (!canApproveAboveLimit(role)) return null;
  const items = reserveQueue({
    brandIds: visibleBrandIds(role, brandIds, db.brands),
    modelOf: (id) => businessModelOf(id, edb),
    segments: segments.records,
    lines: lines.records,
    channels: channels.records,
    splits: splits.records,
    limits: limits.records,
    signoffs: signoffs.records,
  });
  if (items.length === 0) return null;

  const moneyOf = (brandId: string) => {
    const currency = edb.brandProfiles.find((p) => p.brandId === brandId)?.reportingCurrency ?? "USD";
    return (value: number) => fmtMoney(value, currency);
  };
  const approve = (item: ReserveQueueItem) => {
    const row = { reserve: "Needs approver" as const, budget: item.budget };
    const outcome = approveChannelBudget(row, { id: actorId, role }, item.raisedBy, reasons[item.key] ?? "", TODAY);
    if (outcome.ok === false) return void toast.error(outcome.error);
    const existing = signoffs.records.find((s) => s.brandId === item.brandId && s.channelId === item.channelId);
    if (existing) signoffs.updateIn(existing.id, outcome.value);
    else signoffs.createIn({ brandId: item.brandId, channelId: item.channelId, ...BLANK_SIGNOFF, ...outcome.value }, "CSO-");
    toast.success(`${item.channelName} budget approved at ${moneyOf(item.brandId)(item.budget)}`);
  };

  return (
    <Card data-testid="reserve-queue">
      <CardHeading
        title="Channel budgets above the reserve limit"
        description="A channel holds no more than its brand's reserve limit until you sign. Say why it may."
        right={
          <>
            <WaitingChip count={items.length} />
          </>
        }
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {items.map((item) => {
            const brandName = brandLabel(db.brands, item.brandId);
            return (
              <li key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="reserve-queue-row" data-row-id={item.key}>
                <span className="min-w-0">
                  <span className="block font-medium">{reserveQueueTitle(item, brandName, moneyOf(item.brandId))}</span>
                  {/* CHAN-002: a split changed after submission is signed as it now reads. */}
                  {item.splitChange && (
                    <span className="block text-xs text-warning" data-testid="reserve-queue-split-change">
                      {CHANGED_AFTER_SUBMISSION}. {splitChangeText(item.splitChange, (id) => db.stakeholders.find((s) => s.id === id)?.name ?? id)}
                    </span>
                  )}
                  <Link className="text-xs text-muted-foreground underline-offset-2 hover:underline" to={`/channels?tab=split&brand=${item.brandId}`}>
                    Open the {brandName} budget split
                  </Link>
                </span>
                {viewOnly ? (
                  <p className="text-xs text-muted-foreground" data-testid="view-only-decision">{viewOnly}</p>
                ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="h-8 w-48"
                    aria-label={`Reason for ${item.channelName}, ${brandName}`}
                    placeholder="Reason"
                    value={reasons[item.key] ?? ""}
                    onChange={(e) => setReasons((r) => ({ ...r, [item.key]: e.target.value }))}
                  />
                  <Button size="sm" className="h-8" aria-label={`Approve ${item.channelName} budget, ${brandName}`} onClick={() => approve(item)}>Approve</Button>
                </div>
                )}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * WF-010 step 3. A media line budget change waits on the brand's Paid Media Manager here, with
 * who asked for it; the VP of Digital Marketing and the CMO see it after 48 hours. The decision
 * is the AdTech page's own rule, so it reads and writes the same records.
 */
function MediaBudgetQueue({ actorId }: { actorId: string }) {
  const { role } = useRole();
  const db = useLiveDB();
  const edb = getEnterpriseDB();
  const seed = getAdtechSeed();
  const lines = useHeldCollection<MediaLine>(ADTECH_COLLECTIONS.lines, seed.lines);
  const changes = useHeldCollection<BudgetChange>(ADTECH_COLLECTIONS.budgetChanges, seed.budgetChanges);
  const channelLines = useHeldCollection<ChannelLine>(CHANNEL_COLLECTIONS.lines, getChannelsSeed().lines);
  const notifications = useCollection<Notification>("notifications", getSeedDB().notifications);
  const me = db.stakeholders.find((s) => s.id === actorId);
  if (!me) return null;
  const people = db.stakeholders;
  const rows = changes.records
    .filter((c) => budgetChangeWaitsOn(c, me, people, DEMO_NOW_ISO))
    .map((change) => ({ change, line: lines.records.find((l) => l.id === change.lineId) }))
    .filter((r): r is { change: BudgetChange; line: MediaLine } => r.line !== undefined);
  if (rows.length === 0) return null;

  const decide = (change: BudgetChange, line: MediaLine, decision: "Approved" | "Rejected", note: string) => {
    const outcome = decideBudgetChange({
      change, line, decision, note, access: { role, actorBrandIds: me.brandIds }, actorId,
      ctx: { channelLines: channelLines.records, mediaLines: lines.records, changes: changes.records },
      currency: currencyOf([line.brandId], edb), people, existingIds: notifications.records.map((n) => n.id), at: DEMO_NOW_ISO,
    });
    if (outcome.ok === false) return void toast.error(outcome.error);
    if (outcome.linePatch) lines.updateIn(line.id, outcome.linePatch);
    changes.updateIn(change.id, outcome.patch);
    for (const notice of outcome.notices) notifications.createIn(notice);
    toast.success(`Budget change ${decision.toLowerCase()}`);
  };

  return (
    <Card data-testid="media-budget-queue">
      <CardHeading
        title="Media line budget changes"
        description="A line keeps its budget until you decide. Say why when you reject."
        right={<WaitingChip count={rows.length} />}
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {rows.map(({ change, line }) => {
            const currency = currencyOf([line.brandId], edb);
            const requester = people.find((p) => p.id === change.requestedBy)?.name ?? change.requestedBy;
            return (
              <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="media-budget-queue-row" data-row-id={change.id}>
                <span className="min-w-0">
                  <span className="block font-medium">{budgetRequestText(change, line.name, currency, people)}</span>
                  <span className="block text-xs text-muted-foreground">{change.reason}</span>
                  <Link className="text-xs text-muted-foreground underline-offset-2 hover:underline" to="/adtech?tab=budgets">
                    Open the line in AdTech &amp; paid media
                  </Link>
                </span>
                <Decide
                  label={`the budget change on ${line.name}`}
                  returnLabel="Reject"
                  approveConsequence={`${line.name} gets ${fmtMoney(change.toAmount, currency)}, and ${requester} is told.`}
                  returnConsequence={`The budget stays at ${fmtMoney(change.fromAmount, currency)}, and ${requester} sees your reason.`}
                  onApprove={(note) => decide(change, line, "Approved", note)}
                  onReturn={(note) => decide(change, line, "Rejected", note)}
                />
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * WF-003 (APPR-002's claim source). A claim request waits here on whoever signs it next: the
 * Creative Lead, then the VP of Brand, then Claims Counsel. It leaves the moment they sign,
 * here or on the claim library.
 */
function ClaimQueue({ personName }: { personName: (id: string) => string }) {
  const flow = useClaimRequests();
  const db = useLiveDB();
  const waiting = flow.requests.records.filter((r) => claimDecisionBlock(r, flow.actor) === null);
  if (waiting.length === 0) return null;

  const regionCode = (id: string) => db.regions.find((r) => r.id === id)?.code ?? id;
  const decide = (request: ClaimRequest, verdict: "Approved" | "Rejected", note: string) => {
    const plan = flow.decide(request, verdict, note);
    if (plan.ok === false) return void toast.error(plan.error);
    toast.success(plan.message);
  };
  const afterMe = (request: ClaimRequest): string => {
    const left = CLAIM_ROUTE.filter((role) => role !== flow.actor.role && !(request.signOffs ?? []).some((s) => s.role === role));
    return left.length
      ? `${request.id} goes on to ${claimStepLabel(left[0])}, who is told.`
      : `${request.id} enters the claim library and asset forms can select it.`;
  };

  return (
    <Card data-testid="claim-queue">
      <CardHeading
        title="Claims waiting on your signature"
        description="A claim is signed by the Creative Lead, then the VP of Brand, then Claims Counsel. Check the proof before you sign."
        right={<WaitingChip count={waiting.length} />}
        className="pb-2"
      />
      <CardContent>
        <ul className="divide-y">
          {waiting.map((r) => {
            const brand = brandLabel(db.brands, r.brandId);
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm transition-colors hover:bg-muted/30" data-testid="claim-queue-row" data-row-id={r.id}>
                <span className="min-w-0">
                  <span className="block font-medium">Claim · {r.id} · {r.wording} · waiting on your signature</span>
                  <span className="block text-xs text-muted-foreground">
                    {brand}, {r.category}, from {personName(r.requestedByStakeholderId)}. Valid in {r.markets.map(regionCode).join(", ")} until {fmtDate(r.expiresOn)}.
                    {r.signOffs?.length ? ` ${claimRouteStatus(r, flow.actor.role)}.` : ""}
                  </span>
                  <span className="flex gap-3 text-xs">
                    <Link className="text-info underline" to={r.proofLink}>Open proof</Link>
                    <Link className="text-muted-foreground underline-offset-2 hover:underline" to="/guardrails?tab=claims">Open the claim library</Link>
                  </span>
                </span>
                <Decide
                  label={r.id}
                  returnLabel="Reject"
                  approveConsequence={`You sign "${r.wording}" for ${brand}, with its proof at ${r.proofLink}. ${afterMe(r)}`}
                  returnConsequence={`${r.id} closes, and ${personName(r.requestedByStakeholderId)} sees your reason.`}
                  onApprove={(note) => decide(r, "Approved", note)}
                  onReturn={(note) => decide(r, "Rejected", note)}
                />
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

export function OrgQueue() {
  const db = useLiveDB();
  const { role, userId } = useRole();
  const me = signedInPersonIn(db.stakeholders, role, userId);
  const actorId = me?.id ?? "";
  const personName = (id: string) => db.stakeholders.find((s) => s.id === id)?.name ?? id;
  return (
    <div className="space-y-3">
      <LeadQueue actorId={actorId} personName={personName} />
      {/* WF-001: planning requests on the CMO, plan lines on finance. */}
      <PlanQueue />
      {/* WF-007: requests their store leads cleared, with the store budget they are charged to. */}
      <PlanDecisionQueue actorId={actorId} personName={personName} />
      <ClaimQueue personName={personName} />
      <ConfigQueue actorId={actorId} personName={personName} />
      <WorkflowQueue actorId={actorId} personName={personName} />
      <ReserveQueue actorId={actorId} brandIds={me?.brandIds ?? []} />
      <MediaBudgetQueue actorId={actorId} />
    </div>
  );
}
