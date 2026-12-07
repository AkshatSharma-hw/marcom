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
import type { Campaign, CampaignStatus, Notification } from "@/data/types";
import { notify } from "@/lib/notify";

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
