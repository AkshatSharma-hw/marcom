/**
 * CAMP-010 and EXEC-013. Who may change an existing campaign, who may close it, and who
 * is told.
 *
 * Holding campaign edit by role is not enough on a given record. A campaign is changed
 * (edited, or moved through its lifecycle) only by its owner, the CMO, the Campaign
 * Manager, and a brand-scoped campaign writer (the Brand Manager) on a brand they hold.
 * Closing it, which cannot be undone, is narrower still: the owner and the CMO.
 *
 * A change by anyone but the owner tells the owner; a close tells the owner and the
 * Campaign Manager. Pausing, cancelling and closing before the end date carry a reason
 * (XC-004), which the notice quotes.
 *
 * Every path that writes an existing campaign asks these rules: the campaign page's
 * "Edit" and "Change status", and the execution page's "Close campaign".
 */

import type { AgencyScope } from "@/lib/agencyScope";
import { CAMPAIGN_OWNER_ROLE } from "@/lib/campaignCreate";
import { fmtDate } from "@/lib/format";
import { canSeeNav, type AppRole } from "@/lib/rbac";
import type { Campaign, CampaignPendingCancellation, CampaignPendingChange, CampaignStatus, Notification } from "@/data/types";
import { notify } from "@/lib/notify";
import { amountProblem, heldText, needsCmoApproval } from "@/lib/approvalLimits";
import { reasonProblem } from "@/lib/decisionConfirm";
import { OWN_DECISION_REFUSAL, isOwnDecision } from "@/data/enterprise/orgApproval";

/** The person acting, as the page knows them. */
export interface CampaignActor {
  id: string;
  role: AppRole;
  name: string;
  /** The brands the person holds; null means every brand. */
  brandIds: readonly string[] | null;
  agencyScope: AgencyScope | null;
}

type CampaignRef = Pick<Campaign, "id" | "name" | "brandId" | "ownerStakeholderId">;

/** Roles that change any campaign, whoever owns it. */
const ANY_CAMPAIGN_ROLES: readonly AppRole[] = ["CMO", CAMPAIGN_OWNER_ROLE];

/** Roles that change a campaign on the brands they hold. */
const BRAND_CAMPAIGN_ROLES: readonly AppRole[] = ["Brand Manager"];

/** Roles that close any campaign besides its owner. */
const CLOSE_ROLES: readonly AppRole[] = ["CMO"];

const isOwner = (actor: CampaignActor, campaign: CampaignRef): boolean =>
  actor.id !== "" && actor.id === campaign.ownerStakeholderId;

/** The line a person who may not change this campaign reads instead of the buttons. */
export const readOnlyLine = (ownerName: string): string => `Read only: campaign changes go to ${ownerName}`;

/**
 * Why this person may not edit this campaign or change its status, or null when they may.
 * `ownerName` names the owner in the refusal.
 */
export function campaignChangeRefusal(actor: CampaignActor, campaign: CampaignRef, ownerName: string): string | null {
  if (actor.agencyScope !== null) {
    return "An agency reads the campaigns it executes for; it does not change them.";
  }
  if (!canSeeNav(actor.role, "campaigns")) return readOnlyLine(ownerName);
  if (isOwner(actor, campaign)) return null;
  if (ANY_CAMPAIGN_ROLES.includes(actor.role)) return null;
  if (
    BRAND_CAMPAIGN_ROLES.includes(actor.role) &&
    (actor.brandIds === null || actor.brandIds.includes(campaign.brandId))
  ) {
    return null;
  }
  return readOnlyLine(ownerName);
}

/** "Waiting on the campaign owner (PR Manager, United States)" */
export const closeWaitingLine = (ownerName: string): string => `Waiting on the campaign owner (${ownerName})`;

/**
 * Why this person may not close this campaign, or null when they may. Closing cannot be
 * undone, so it belongs to the owner and the CMO only.
 */
export function campaignCloseRefusal(actor: CampaignActor, campaign: CampaignRef, ownerName: string): string | null {
  if (actor.agencyScope !== null) {
    return "An agency reads the campaigns it executes for; it does not close them.";
  }
  if (!canSeeNav(actor.role, "campaigns")) return closeWaitingLine(ownerName);
  if (isOwner(actor, campaign) || CLOSE_ROLES.includes(actor.role)) return null;
  return closeWaitingLine(ownerName);
}

/** Whether closing on `today` ends the campaign before its own end date. */
export const closesEarly = (campaign: Pick<Campaign, "endDate">, today: string): boolean => campaign.endDate > today;

/** "Why close before Jan 31, 2027?" */
export const earlyCloseQuestion = (campaign: Pick<Campaign, "endDate">): string =>
  `Why close before ${fmtDate(campaign.endDate)}?`;

/**
 * Whether a move to `to` needs a reason: pausing or cancelling stops someone's work, and
 * completing before the end date ends the window early.
 */
export function statusNeedsReason(campaign: Pick<Campaign, "endDate">, to: CampaignStatus, today: string): boolean {
  if (to === "Paused" || to === "Cancelled") return true;
  return to === "Completed" && closesEarly(campaign, today);
}

/* ------------------------------------------------------------------ */
/* Notices                                                             */
/* ------------------------------------------------------------------ */

const withReason = (sentence: string, reason: string | undefined): string => {
  const text = reason?.trim().replace(/\.+$/, "") ?? "";
  return text === "" ? `${sentence}.` : `${sentence}: ${text}.`;
};

function notice(
  kind: string,
  campaign: CampaignRef,
  recipientId: string,
  message: string,
  at: string,
  seq: number,
): Notification {
  return notify({
    id: `NTF-CMP-${kind}-${campaign.id}-${recipientId}-${seq}`,
    to: recipientId,
    subjectEntity: "Campaign",
    subjectId: campaign.id,
    message,
    at,
  });
}

/**
 * The owner's bell entry for a status change someone else made, or null when the owner
 * made it. `seq` keeps repeated moves apart; callers pass the bell's current size.
 */
export function campaignMovedNotice(input: {
  campaign: CampaignRef;
  from: CampaignStatus;
  to: CampaignStatus;
  actor: Pick<CampaignActor, "id" | "name">;
  reason?: string;
  at: string;
  seq: number;
}): Notification | null {
  const { campaign, from, to, actor, reason, at, seq } = input;
  if (!campaign.ownerStakeholderId || actor.id === campaign.ownerStakeholderId) return null;
  const message = withReason(
    `${actor.name} moved ${campaign.name} (${campaign.id}) from ${from} to ${to} on ${fmtDate(at)}`,
    reason,
  );
  return notice("MOVE", campaign, campaign.ownerStakeholderId, message, at, seq);
}

/** The editable fields, as the notice names them. */
const FIELD_LABELS: readonly [keyof Campaign, string][] = [
  ["name", "name"],
  ["campaignType", "type"],
  ["classification", "classification"],
  ["brandId", "brand"],
  ["businessUnitId", "business unit"],
  ["regionIds", "regions"],
  ["ownerStakeholderId", "owner"],
  ["budgetAllocation", "budget allocation"],
  ["startDate", "start date"],
  ["endDate", "end date"],
  ["kpiIds", "KPIs"],
];

const same = (a: unknown, b: unknown): boolean =>
  Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((v, i) => v === b[i]) : a === b;

/** The fields a save changes, as the notice names them, in form order. */
export function changedCampaignFields(before: Campaign, after: Partial<Campaign>): string[] {
  return FIELD_LABELS.filter(([key]) => key in after && !same(before[key], after[key])).map(([, label]) => label);
}

const listOf = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/**
 * The owner's bell entry for an edit someone else saved, or null when the owner saved it
 * or nothing changed. The owner told is the one the campaign had before the save.
 */
export function campaignEditedNotice(input: {
  campaign: CampaignRef;
  fields: readonly string[];
  actor: Pick<CampaignActor, "id" | "name">;
  at: string;
  seq: number;
}): Notification | null {
  const { campaign, fields, actor, at, seq } = input;
  if (fields.length === 0 || !campaign.ownerStakeholderId || actor.id === campaign.ownerStakeholderId) return null;
  const message = `${actor.name} changed ${listOf(fields)} on ${campaign.name} (${campaign.id}) on ${fmtDate(at)}`;
  return notice("EDIT", campaign, campaign.ownerStakeholderId, message, at, seq);
}

/**
 * The bell entries for a close: the owner and the Campaign Manager, never the person who
 * closed it. "<campaign> was closed early by <name> on Oct 31, 2026: <reason>."
 */
export function campaignClosedNotices(input: {
  campaign: CampaignRef & Pick<Campaign, "endDate">;
  actor: Pick<CampaignActor, "id" | "name">;
  reason?: string;
  campaignManagerId: string | undefined;
  today: string;
  at: string;
  seq: number;
}): Notification[] {
  const { campaign, actor, reason, campaignManagerId, today, at, seq } = input;
  const how = closesEarly(campaign, today) ? "closed early" : "closed";
  const message = withReason(`${campaign.name} was ${how} by ${actor.name} on ${fmtDate(at)}`, reason);
  const recipients = [...new Set([campaign.ownerStakeholderId, campaignManagerId])].filter(
    (id): id is string => !!id && id !== actor.id,
  );
  return recipients.map((id) => notice("CLOSE", campaign, id, message, at, seq));
}

/* ------------------------------------------------------------------ */
/* Report R02 and R28: re-approval of approved money and dates         */
/* ------------------------------------------------------------------ */

/** A campaign in one of these has an approved budget and window: changing them goes back for approval. */
export const APPROVED_CAMPAIGN_STATUSES: readonly CampaignStatus[] = ["Approved", "Live", "Paused", "Completed"];

/** The fields an approval was given on. */
export const REAPPROVAL_CAMPAIGN_FIELDS = ["budgetAllocation", "startDate", "endDate"] as const;
type ApprovedField = (typeof REAPPROVAL_CAMPAIGN_FIELDS)[number];

/** Who decides a re-approval or a cancellation: the CMO, and the Chief Executive for the CMO's own. */
export const reapprovalRoleFor = (requesterRole: AppRole): AppRole => (requesterRole === "CMO" ? "Executive" : "CMO");

export interface CampaignEditSplit {
  /** What saves at once: everything but the approved money and dates. */
  direct: Partial<Campaign>;
  /** The approved money and dates the save would change, held for approval; null when none. */
  pending: CampaignPendingChange | null;
}

/**
 * Report R02. Splits a save of an approved or running campaign: its name, owner, KPIs and the
 * like save at once; a new budget or new dates wait for approval and the campaign keeps the
 * approved figures. A campaign not yet approved saves whole, as before.
 */
export function splitCampaignEdit(
  campaign: Campaign,
  fields: Partial<Campaign>,
  actor: Pick<CampaignActor, "id" | "role">,
  at: string,
): CampaignEditSplit {
  if (!APPROVED_CAMPAIGN_STATUSES.includes(campaign.status)) return { direct: fields, pending: null };
  const direct: Partial<Campaign> = { ...fields };
  const values: CampaignPendingChange["values"] = {};
  for (const key of REAPPROVAL_CAMPAIGN_FIELDS) {
    if (key in fields && fields[key] !== campaign[key]) (values as Record<ApprovedField, unknown>)[key] = fields[key];
    delete direct[key];
  }
  if (Object.keys(values).length === 0) return { direct, pending: null };
  return {
    direct,
    pending: {
      values,
      previous: { budgetAllocation: campaign.budgetAllocation, startDate: campaign.startDate, endDate: campaign.endDate },
      requestedBy: actor.id,
      requestedAt: at,
      approverRole: reapprovalRoleFor(actor.role),
    },
  };
}

/**
 * Report R02. Why a campaign budget cannot be taken, or null: a finite amount within the
 * ceiling, and never below what is already committed on the campaign.
 */
export function campaignBudgetProblem(held: number, committed: number): string | null {
  return amountProblem(held, { allowZero: true, floor: committed, floorWhat: "already committed on this campaign" });
}

/** "Re-approval needed: budget €177,404 to €1,774,042 (above €233,427: the CMO decides)." */
export function pendingChangeLine(change: CampaignPendingChange, fmtDay: (iso: string) => string = fmtDate): string {
  const parts: string[] = [];
  if (change.values.budgetAllocation !== undefined) {
    parts.push(`budget ${heldText(change.previous.budgetAllocation)} to ${heldText(change.values.budgetAllocation)}`);
  }
  if (change.values.startDate !== undefined) parts.push(`start ${fmtDay(change.previous.startDate)} to ${fmtDay(change.values.startDate)}`);
  if (change.values.endDate !== undefined) parts.push(`end ${fmtDay(change.previous.endDate)} to ${fmtDay(change.values.endDate)}`);
  const above = change.values.budgetAllocation !== undefined && needsCmoApproval(change.values.budgetAllocation);
  return `Re-approval needed: ${parts.join(", ")}. The approved figures stand until the ${change.approverRole === "CMO" ? "CMO" : "Chief Executive"} decides${above ? " (above the CMO threshold)" : ""}.`;
}

export type PendingDecision = { ok: true; patch: Partial<Campaign> } | { ok: false; error: string };

/** Report R02. The named role decides a pending change, never the person who asked for it. */
export function decideCampaignChange(
  campaign: Campaign,
  decision: "Approved" | "Rejected",
  actor: Pick<CampaignActor, "id" | "role">,
  note: string,
  at: string,
): PendingDecision {
  const change = campaign.pendingChange;
  if (!change) return { ok: false, error: "No change is waiting on this campaign." };
  if (actor.role !== change.approverRole) return { ok: false, error: `This change is decided by the ${change.approverRole === "CMO" ? "CMO" : "Chief Executive"}.` };
  if (isOwnDecision(actor.id, change.requestedBy)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (decision === "Rejected") {
    const why = reasonProblem(note, true);
    if (why) return { ok: false, error: why };
    return { ok: true, patch: { pendingChange: undefined, updatedAt: at } };
  }
  return { ok: true, patch: { ...change.values, pendingChange: undefined, updatedAt: at } };
}

/** Report R28. Whether cancelling this campaign stops funded, running work, so it needs approval. */
export const cancelNeedsApproval = (campaign: Pick<Campaign, "status" | "budgetAllocation">): boolean =>
  (campaign.status === "Live" || campaign.status === "Paused") && campaign.budgetAllocation > 0;

/** Report R28. A cancellation of a running, funded campaign, held for approval. */
export function cancellationRequest(
  actor: Pick<CampaignActor, "id" | "role">,
  reason: string,
  at: string,
): CampaignPendingCancellation | string {
  const why = reasonProblem(reason, true);
  if (why) return why;
  return { reason: reason.trim(), requestedBy: actor.id, requestedAt: at, approverRole: reapprovalRoleFor(actor.role) };
}

/**
 * Report R28. The approver decides a cancellation. Approved, the campaign is cancelled and its
 * spend closed out at what is committed and spent; the page then stops its media lines.
 */
export function decideCancellation(
  campaign: Campaign,
  decision: "Approved" | "Rejected",
  actor: Pick<CampaignActor, "id" | "role">,
  note: string,
  spend: { committed: number; spent: number },
  at: string,
): PendingDecision {
  const pending = campaign.pendingCancellation;
  if (!pending) return { ok: false, error: "No cancellation is waiting on this campaign." };
  if (actor.role !== pending.approverRole) return { ok: false, error: `This cancellation is decided by the ${pending.approverRole === "CMO" ? "CMO" : "Chief Executive"}.` };
  if (isOwnDecision(actor.id, pending.requestedBy)) return { ok: false, error: OWN_DECISION_REFUSAL };
  if (decision === "Rejected") {
    const why = reasonProblem(note, true);
    if (why) return { ok: false, error: why };
    return { ok: true, patch: { pendingCancellation: undefined, updatedAt: at } };
  }
  return {
    ok: true,
    patch: {
      status: "Cancelled",
      pendingCancellation: undefined,
      spendCloseOut: { committed: spend.committed, spent: spend.spent, at, approvedBy: actor.id },
      updatedAt: at,
    },
  };
}

/** Report R28. Media on a campaign that is cancelled, completed or archived does not run or resume. */
export const campaignStopsMedia = (campaign: Pick<Campaign, "status"> | undefined): boolean =>
  campaign !== undefined && (campaign.status === "Cancelled" || campaign.status === "Completed" || campaign.status === "Archived");

/** The bell entry asking the approver to decide a re-approval or a cancellation. */
export function approvalAskNotice(input: {
  kind: "CHG" | "CXL";
  campaign: CampaignRef;
  recipientId: string;
  message: string;
  at: string;
  seq: number;
}): Notification {
  const { kind, campaign, recipientId, message, at, seq } = input;
  return notify({
    id: `NTF-CMP-${kind}-${campaign.id}-${recipientId}-${seq}`,
    to: recipientId,
    subjectEntity: "Campaign",
    subjectId: campaign.id,
    message,
    at,
  });
}
