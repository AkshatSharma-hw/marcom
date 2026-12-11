import type {
  Campaign,
  CampaignStatus,
  CampaignType,
  Classification,
  SeedDB,
  Stakeholder,
  WorkflowStage,
} from "@/data/types";
import { DEMO_NOW_ISO, TODAY } from "@/data/selectors/campaignSelectors";
import { amountProblem, isRealIsoDate } from "@/lib/approvalLimits";
import { HELD_CURRENCY, heldToShown, shownToHeld } from "@/lib/money";
import { CLASSIFICATION_REQUIRED } from "@/lib/campaignForm";
import { withOrgRights } from "@/lib/orgRoles";
import { canSeeNav, type AppRole } from "@/lib/rbac";
import type { AgencyScope } from "@/lib/agencyScope";

/* ================================================================== */
/* Campaign authoring — who may write, what may change, and when       */
/* ================================================================== */

/*
 * This block is the single definition of campaign create/edit/transition
 * legality. It lives in this one module rather than in each screen because the list creates
 * campaigns and the detail page edits them: two copies of "which status may
 * follow which" would drift, and the first symptom would be a button that
 * writes a state the rest of the app cannot explain. CampaignDetail and
 * CampaignList import these; so does src/test/campaign-mutations.test.ts, which is why every
 * function below is pure — no db, no hooks, no clock of its own.
 */

/**
 * Roles that may edit some campaign and move it through the lifecycle.
 *
 * This is the role-level answer only. Whether this person may change THIS campaign
 * (its owner, the CMO, the Campaign Manager, or the Brand Manager on a brand they hold)
 * is `campaignChangeRefusal` in src/lib/campaignChange.ts (CAMP-010); closing one is
 * narrower again (EXEC-013). Roles that add execution tasks, such as the Assistant
 * Brand Manager and the Event Executive, no longer reach this list by following
 * execution.
 *
 * Creating one is narrower and lives in src/lib/campaignCreate.ts (CAMP-009):
 * every role there is also here, so whoever opens or promotes a campaign can fix
 * the record it just made. The Platform Admin reads campaigns only (XC-020).
 * Agency User is absent by design — the blueprint hard-scopes agencies to
 * *reading* the campaigns they execute activities for, and `canWriteCampaigns`
 * rejects any agency-scoped session outright as well, so the exclusion does not
 * depend on this list staying correct.
 */
export const CAMPAIGN_WRITE_ROLES: readonly AppRole[] = withOrgRights<AppRole>([
  "CMO",
  "Campaign Manager",
], "campaigns", "C", "E");

/**
 * Whether the signed-in session may mutate campaigns at all.
 *
 * Three independent gates, all of which must pass:
 *  1. no agency scope — an Agency User sees a campaign only because one of its
 *     activities was assigned to them, which is read access to someone else's
 *     record, never authorship of it;
 *  2. `canSeeNav(role, "campaigns")` — a role that cannot open the section
 *     must not gain a write path through a deep link;
 *  3. membership of CAMPAIGN_WRITE_ROLES.
 */
export function canWriteCampaigns(
  role: AppRole,
  agencyScope: AgencyScope | null,
): boolean {
  if (agencyScope !== null) return false;
  if (!canSeeNav(role, "campaigns")) return false;
  return CAMPAIGN_WRITE_ROLES.includes(role);
}

/**
 * The legal successor states for each campaign status.
 *
 * Every status in `CampaignStatus` is a key, so adding one to the union fails
 * the build here instead of silently becoming unreachable — which is exactly
 * how the app arrived at seeded Live/Completed/Cancelled/Archived campaigns
 * that no UI could produce (docs/MARKET_READINESS_AUDIT_PASS2.md).
 *
 * Two shapes are load-bearing:
 *
 *  - `In Approval` cannot reach `Approved` from this page. Approval decisions
 *    are written by `useApprovalDecisions` (Approved → 'Approved', rejected or
 *    changes-requested → 'Planned'), and letting the campaign owner self-approve
 *    from the record would bypass the segregation-of-duties rule that hook
 *    enforces. Withdrawing back to `Planned` is offered instead, and only while
 *    no approval is actually pending — see `transitionBlockReason`.
 *  - `Archived` is terminal, and `Completed`/`Cancelled` lead only to it. A
 *    finished campaign's spend, KPI attainment and lifecycle placement are all
 *    read as history; reopening one would silently restate closed numbers.
 */
export const CAMPAIGN_TRANSITIONS: Readonly<
  Record<CampaignStatus, readonly CampaignStatus[]>
> = {
  Draft: ["Planned", "Cancelled"],
  Planned: ["In Approval", "Draft", "Cancelled"],
  "In Approval": ["Planned", "Cancelled"],
  Approved: ["Live", "Planned", "Cancelled"],
  Live: ["Paused", "Completed", "Cancelled"],
  Paused: ["Live", "Completed", "Cancelled"],
  Completed: ["Archived"],
  Cancelled: ["Archived"],
  Archived: [],
};

/** The statuses a campaign in `status` may move to, in menu order. */
export function allowedTransitions(status: CampaignStatus): readonly CampaignStatus[] {
  return CAMPAIGN_TRANSITIONS[status] ?? [];
}

/** CAMP-005. Why a campaign cannot yet ask for its go-live approval. */
export const GO_LIVE_NOT_READY = "Set a focus area, product and KPI before asking for approval";

/** CAMP-005. The stage a campaign's approval is raised at, named for what it decides. */
export const GO_LIVE_STAGE_LABEL = "Campaign go-live approval";

export interface TransitionGuardInput {
  /** ISO date the campaign starts. */
  startDate: string;
  /** ISO date the campaign ends. */
  endDate: string;
  /** True when an approval on this campaign is still open. */
  hasPendingApproval: boolean;
  /**
   * Whether an approval can actually be routed — see `campaignApprovalRoute`.
   * Defaults to true so pure tests of the other rules need not supply it.
   */
  approvalRouteAvailable?: boolean;
  /** SC-03: a product launch with no product link cannot be activated. */
  productLinkMissing?: boolean;
  /** FR-7.1.01: a campaign with no focus area cannot be activated. */
  focusAreaMissing?: boolean;
  /** FR-7.1.05: no post-launch review, or no final budget reconciliation. */
  closeOutBlocked?: boolean;
  /** CAMP-005: no KPI is linked, so the go-live has nothing to be measured by. */
  kpiMissing?: boolean;
  /** WF-012, APPR-001: a brief sign-off on this campaign still open, by approval id. */
  openBriefSignOffId?: string;
  /**
   * Report R07: why a crisis freeze holds this campaign (src/lib/crisisFreeze.ts), or null.
   * A frozen campaign does not go (back) Live until the incident lead or the CMO lifts it.
   */
  crisisFreeze?: string | null;
  /** Demo clock date; defaults to the pinned TODAY. Never `Date.now()`. */
  today?: string;
  /** Report R41: why a launch campaign cannot be Planned yet (its idea's stage gate), or null. */
  launchGateBlocked?: string | null;
}

/**
 * Why a transition is refused, or null when it is allowed.
 *
 * Legality is more than the map: the derived surfaces (`campaignHealth`'s
 * schedule progress, the prorated burn on this page, the lifecycle stepper)
 * all read status *against dates*, so a state that contradicts the window
 * produces numbers the page then has to apologise for — a Live campaign that
 * has not started reads 0% elapsed while claiming to be running. The date
 * guards below keep status and window mutually consistent, and the fix is
 * always available to the user: edit the window, then transition.
 */
export function transitionBlockReason(
  from: CampaignStatus,
  to: CampaignStatus,
  input: TransitionGuardInput,
): string | null {
  if (!allowedTransitions(from).includes(to)) {
    return `${from} → ${to} is not a legal transition`;
  }
  const today = input.today ?? TODAY;

  // An open approval owns this campaign's status until it is decided. Writing
  // 'Planned' or 'Cancelled' underneath it would leave the approval pending
  // against a record that has moved on, which is the exact dangling state the
  // blocker line is designed to surface.
  if (from === "In Approval" && input.hasPendingApproval) {
    return "an approval is still open — decide or withdraw it in the approvals inbox first";
  }

  // Submitting for approval RAISES the approval (see `applyTransition`). If
  // the dataset has no stage or no eligible approver, the campaign would land
  // in 'In Approval' with nothing to decide — the dead state the withdraw path
  // above exists to rescue records from. Refuse the move instead of creating
  // one more of them.
  if (to === "In Approval" && input.approvalRouteAvailable === false) {
    return "no approver is configured for this campaign's workflow, so an approval cannot be raised";
  }

  // CAMP-005, WF-012 step 1: the go-live approval is asked for only when the campaign
  // could go live once approved, and after its brief is signed off.
  if (to === "In Approval" && (input.focusAreaMissing || input.productLinkMissing || input.kpiMissing)) {
    return GO_LIVE_NOT_READY;
  }
  if (to === "In Approval" && input.openBriefSignOffId) {
    return `Blocked: the brief sign-off ${input.openBriefSignOffId} is still open`;
  }

  if (to === "Live" && input.crisisFreeze) {
    return input.crisisFreeze;
  }

  if (to === "Planned" && from === "Draft" && input.launchGateBlocked) {
    return input.launchGateBlocked;
  }

  if (to === "Live" && input.focusAreaMissing) {
    return "a campaign with no focus area cannot go live — set one on campaign execution first";
  }

  if (to === "Live" && input.productLinkMissing) {
    return "a product launch needs a product link before it can go live — choose the product on this page first";
  }

  if (to === "Live" && input.startDate > today) {
    return `the campaign window starts on ${input.startDate} — edit the start date to go live before then`;
  }
  if (to === "Completed" && input.startDate > today) {
    return `the campaign has not started yet (starts ${input.startDate}) — cancel it instead of completing it`;
  }
  if (to === "Completed" && input.closeOutBlocked) {
    return "a campaign cannot close without a post-launch review and a final budget reconciliation — file the review at /learning first";
  }
  return null;
}

/**
 * The record patch a transition writes.
 *
 * Completing a campaign whose window still runs closes the window on the demo
 * clock rather than leaving `endDate` in the future. A Completed campaign with
 * an unfinished window is a record every derived surface disagrees about: the
 * stepper puts it in Measure, `campaignHealth` reports schedule progress below
 * 100%, and the burn bar keeps prorating an in-progress activity against time
 * that has not elapsed. Because `transitionBlockReason` refuses `Completed`
 * for a campaign that has not started, `today` here is always ≥ `startDate`,
 * so this can never write the end-before-start record
 * src/test/detail-facts.test.ts forbids. The UI states the date change in the
 * confirmation before it happens — nothing is rewritten silently.
 */
export function campaignTransitionPatch(
  campaign: Pick<Campaign, "startDate" | "endDate">,
  to: CampaignStatus,
  today: string = TODAY,
): Partial<Campaign> {
  const patch: Partial<Campaign> = { status: to, updatedAt: DEMO_NOW_ISO };
  if (to === "Completed" && campaign.endDate > today) patch.endDate = today;
  return patch;
}

/**
 * Where a campaign's approval goes when it is submitted, or null when it
 * cannot be routed at all.
 *
 * `Approved` is deliberately absent from this page's transition map because
 * `useApprovalDecisions` owns it — but that hook can only write it if an
 * approval EXISTS, and nothing in the app ever raised one for a campaign that
 * was not hand-seeded. That is why a promoted campaign could never leave Draft
 * for anything but Cancelled. Submitting now creates the approval, so the
 * governed path (submit → decide in the inbox → Approved → Live) is one a user
 * can actually walk.
 *
 * The campaign's own `workflowId` picks the stage — same workflow the
 * governance screens route against — and the first stage with an eligible
 * approver wins. The campaign owner is never eligible: `useApprovalDecisions`
 * refuses a decision by the subject's owner (segregation of duties), so
 * routing to them would manufacture an approval nobody can decide.
 */
export function campaignApprovalRoute(
  db: SeedDB,
  campaign: Campaign,
): { stage: WorkflowStage; approver: Stakeholder } | null {
  const ordered = db.workflowStages
    .filter((s) => s.workflowId === campaign.workflowId)
    .slice()
    .sort((a, b) => a.order - b.order);
  /* CAMP-005: a campaign's approval is its go-live, so a workflow with a go-live stage
     raises it there, not at the brief sign-off that comes first. */
  const stages = [...ordered.filter((s) => /go-live/i.test(s.name)), ...ordered.filter((s) => !/go-live/i.test(s.name))];
  for (const stage of stages) {
    const approver = db.stakeholders.find(
      (s) => s.role === stage.assigneeRole && s.id !== campaign.ownerStakeholderId,
    );
    if (approver) return { stage, approver };
  }
  return null;
}

/** The editable shape of a campaign — everything except its status and lineage. */
export interface CampaignDraft {
  name: string;
  campaignType: CampaignType;
  /** CAMP-001: empty on a new campaign until the author picks Public or Internal. */
  classification: Classification | "";
  brandId: string;
  businessUnitId: string;
  regionIds: string[];
  ownerStakeholderId: string;
  /**
   * Raw input text, so an unparseable budget is a validation error not a NaN. Typed and
   * shown in the company's display currency (src/lib/money.ts); held in USD once saved.
   */
  budget: string;
  /** The held (USD) budget the text was shown from, so opening and saving changes nothing. */
  budgetHeld?: number;
  /** ISO date (yyyy-mm-dd). */
  startDate: string;
  /** ISO date (yyyy-mm-dd). */
  endDate: string;
  kpiIds: string[];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A budget input as a number, or null when it is not a usable amount. */
export function parseBudget(input: string): number | null {
  const trimmed = input.trim();
  /* Report R02: a plain decimal only, so "1e15" or "0x10" is not read as an amount. */
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

/** A held (USD) budget as the budget field shows it: whole units of the display currency. */
export const budgetFieldText = (held: number): string => String(Math.round(heldToShown(held, HELD_CURRENCY)));

/** The draft's budget fields for a held figure: the shown text, and the figure it came from. */
export const budgetDraftOf = (held: number): Pick<CampaignDraft, "budget" | "budgetHeld"> => ({
  budget: budgetFieldText(held),
  budgetHeld: held,
});

/**
 * The draft's budget as held (USD), or null when the text is not an amount. The text is in
 * the display currency; left as it was shown, it keeps the held figure exactly. Approval
 * thresholds and the single-amount ceiling read this held figure, so they stay in USD.
 */
export function heldBudgetOf(draft: Pick<CampaignDraft, "budget" | "budgetHeld">): number | null {
  if (draft.budgetHeld !== undefined && draft.budget.trim() === budgetFieldText(draft.budgetHeld)) return draft.budgetHeld;
  const typed = parseBudget(draft.budget);
  return typed === null ? null : Math.round(shownToHeld(typed, HELD_CURRENCY));
}

/**
 * Everything wrong with a draft, as sentences the dialog can print.
 *
 * The end-before-start rule is the one with teeth: `detail-facts.test.ts`
 * asserts across all four demo packs that no campaign ends before it starts,
 * and an authoring path that could write one would turn a data invariant into
 * a flaky test. Required foreign keys are checked as *present*, not as
 * resolvable — the dialogs only ever offer ids that exist in the live db, so a
 * presence check is the honest boundary for a pure function.
 */
export function validateCampaignDraft(draft: CampaignDraft): string[] {
  const errors: string[] = [];
  if (draft.name.trim() === "") errors.push("Name is required.");
  if (draft.classification === "") errors.push(CLASSIFICATION_REQUIRED);
  if (draft.brandId === "") errors.push("Brand is required.");
  if (draft.businessUnitId === "") errors.push("Business unit is required.");
  if (draft.regionIds.length === 0) errors.push("At least one region is required.");
  if (draft.ownerStakeholderId === "") errors.push("Owner is required.");
  const budget = heldBudgetOf(draft);
  if (budget === null) {
    errors.push("Budget must be a number of 0 or more.");
  } else {
    /* Report R02: within the single-amount ceiling. */
    const tooMuch = amountProblem(budget, { allowZero: true });
    if (tooMuch) errors.push(tooMuch);
  }
  /* A date that exists: "2026-02-30" does not roll over to March. */
  const startOk = ISO_DATE.test(draft.startDate) && isRealIsoDate(draft.startDate);
  const endOk = ISO_DATE.test(draft.endDate) && isRealIsoDate(draft.endDate);
  if (!startOk) errors.push("Start date must be a date (yyyy-mm-dd).");
  if (!endOk) errors.push("End date must be a date (yyyy-mm-dd).");
  if (startOk && endOk && Date.parse(draft.endDate) < Date.parse(draft.startDate)) {
    errors.push("End date cannot be before the start date.");
  }
  return errors;
}

/**
 * The draft as the persisted fields of a Campaign.
 *
 * Callers add `id`, `status` and lineage; this owns the type coercion so the
 * list's create and the detail page's save cannot disagree about, say, whether
 * the budget was rounded. Call only on a draft that validated — the `?? 0` is
 * a type-level fallback, not a second opinion about a bad input.
 */
export function campaignDraftFields(
  draft: CampaignDraft,
): Omit<Campaign, "id" | "status" | "workflowId" | "createdAt" | "updatedAt"> {
  return {
    name: draft.name.trim(),
    campaignType: draft.campaignType,
    classification: draft.classification || "Internal",
    brandId: draft.brandId,
    businessUnitId: draft.businessUnitId,
    regionIds: [...draft.regionIds],
    budgetAllocation: heldBudgetOf(draft) ?? 0,
    ownerStakeholderId: draft.ownerStakeholderId,
    startDate: draft.startDate,
    endDate: draft.endDate,
    kpiIds: [...draft.kpiIds],
  };
}

/** A campaign as an editable draft. */
export function draftFromCampaign(campaign: Campaign): CampaignDraft {
  return {
    name: campaign.name,
    campaignType: campaign.campaignType,
    classification: campaign.classification,
    brandId: campaign.brandId,
    businessUnitId: campaign.businessUnitId,
    regionIds: [...campaign.regionIds],
    ownerStakeholderId: campaign.ownerStakeholderId,
    ...budgetDraftOf(campaign.budgetAllocation),
    startDate: campaign.startDate,
    endDate: campaign.endDate,
    kpiIds: [...campaign.kpiIds],
  };
}
