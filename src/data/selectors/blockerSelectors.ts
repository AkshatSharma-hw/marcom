/**
 * Named blockers (UI change instructions item 9).
 *
 * "Blocked" and "At risk" are the most action-worthy states in the product, and
 * today they require hunting. This resolves a blocked record to the thing
 * actually blocking it, the person who owns that thing, how long it has been
 * waiting, and whether the SLA is breached — so the badge can say
 * "awaiting Legal approval · Ingrid Halvorsen · 3 days · SLA breached"
 * and link straight to the approval.
 *
 * Every field is derived from records that exist. Nothing here is seeded.
 */

import type { Approval, ApprovalStatus, EntityName, SeedDB } from '@/data/types';
import { fmtDate } from '@/lib/format';
import { DEMO_NOW_ISO } from './campaignSelectors';

const PENDING: ReadonlySet<ApprovalStatus> = new Set<ApprovalStatus>([
  'Requested',
  'In Review',
  'Changes Requested',
  'Escalated',
]);

export interface BlockerInfo {
  /** Short reason, e.g. 'awaiting Legal approval'. */
  reason: string;
  /** Person the record is waiting on, when there is one. */
  ownerName?: string;
  /** Whole days the record has been in this state. */
  ageDays: number;
  /** True when a pending approval is past its SLA. */
  slaBreached: boolean;
  /** Approval this resolves to, for deep-linking. */
  approvalId?: string;
  /** CONT-005: the date the record came back, shown in place of the age ("returned for rework · Oct 30, 2026"). */
  sinceLabel?: string;
  /** CONT-005: the reason already names who it waits on ("In review · Brand approval (Head of Brand)"), so the owner is not repeated. */
  ownerInReason?: boolean;
}

/** "Head of Brand" from "Head of Brand, Meridian"; a personal name stays whole. */
const titleOf = (name: string): string => name.split(',')[0].trim();

function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.max(0, Math.floor((to - from) / 86_400_000));
}

/** The demo clock, as a full ISO timestamp. */
function nowIso(): string {
  return DEMO_NOW_ISO;
}

/**
 * The record a bare status blocker is measured from.
 *
 * `blockerFor` is called with seven entity names — Campaign, CampaignActivity,
 * Brief, Content, ContentVersion, Communication and Idea. Scanning only
 * campaigns, contents and communications meant every blocked *activity* fell
 * through to no record at all and reported "blocked · 0 days", even though
 * `CampaignActivity` carries `updatedAt` like everything else. Resolving by
 * entity name also stops an id colliding across two collections.
 */
function recordFor(
  db: SeedDB,
  entity: EntityName,
  id: string,
): { updatedAt?: string; createdAt?: string } | undefined {
  const rows: Record<string, readonly { id: string; updatedAt?: string; createdAt?: string }[]> = {
    Campaign: db.campaigns,
    CampaignActivity: db.campaignActivities,
    Brief: db.briefs,
    Content: db.contents,
    ContentVersion: db.contentVersions,
    Communication: db.communications,
    Idea: db.ideas,
    // blockerFor is called with 13 entity names; every one it cannot resolve
    // here falls back to `undefined`, which makes `since` undefined and the age
    // read as 0 — a paused journey rendering "paused today" no matter how long
    // it has actually sat. These five were the missing half.
    Asset: db.assets,
    Audience: db.audiences,
    Event: db.events,
    Journey: db.journeys,
    MediaContact: db.mediaContacts,
  };
  return rows[entity]?.find((r) => r.id === id);
}

function approvalBlocker(db: SeedDB, approval: Approval): BlockerInfo {
  const approver = db.stakeholders.find((s) => s.id === approval.approverStakeholderId);
  const stage = db.workflowStages?.find((s) => s.id === approval.workflowStageId);
  /* APPR-003: a governed step names its own stage where the workflow has none for its role. */
  const stageName = approval.stageLabel ?? stage?.name ?? 'Approval';
  /* CONT-005 (decided): one review line on every page, "In review · Brand approval (Head of Brand)". */
  return {
    reason: `In review · ${stageName}${approver ? ` (${titleOf(approver.name)})` : ''}`,
    ownerName: approver?.name,
    ownerInReason: approver !== undefined,
    ageDays: daysBetween(approval.createdAt, nowIso()),
    slaBreached: Date.parse(approval.slaDueAt) < Date.parse(nowIso()),
    approvalId: approval.id,
  };
}

/**
 * What is blocking this record right now, or null when nothing is.
 *
 * Precedence: a pending approval is the most specific and most actionable
 * blocker, so it wins over a bare status.
 */
export function blockerFor(
  db: SeedDB,
  entity: EntityName,
  id: string,
  status?: string,
): BlockerInfo | null {
  const normalised = status?.trim().toLowerCase();
  /* CONT-005: a record sent back for rework waits on its author, not on the reviewer who
     asked for the changes, so that request no longer reads as the blocker. */
  const approval = db.approvals.find(
    (a) =>
      a.subjectEntity === entity &&
      a.subjectId === id &&
      PENDING.has(a.status) &&
      !(normalised === 'rework' && a.status === 'Changes Requested'),
  );
  if (approval) return approvalBlocker(db, approval);

  if (!normalised) return null;

  const record = recordFor(db, entity, id);
  const since = record?.updatedAt ?? record?.createdAt;

  if (normalised === 'rework') {
    return {
      // Kept short: this renders inside a table status column, where a longer
      // reason is clipped rather than read.
      reason: 'returned for rework',
      ageDays: since ? daysBetween(since, nowIso()) : 0,
      slaBreached: false,
      ...(since ? { sinceLabel: fmtDate(since) } : {}),
    };
  }
  if (normalised === 'paused') {
    const incident = db.crisisIncidents.find((c) => c.status === 'Active');
    return {
      reason: incident ? `by send freeze (${incident.id}) · ${incident.title}` : 'paused',
      ageDays: since ? daysBetween(since, nowIso()) : 0,
      slaBreached: false,
    };
  }
  if (normalised === 'blocked') {
    return {
      reason: 'blocked',
      ageDays: since ? daysBetween(since, nowIso()) : 0,
      slaBreached: false,
    };
  }
  return null;
}

/** DASH-003. The stage an outside agency reads for its own deliverable in review. */
export const AGENCY_REVIEW_STAGE = 'In client review';

/**
 * DASH-003, XC-003. A blocker as an outside agency reads it: the stage in neutral form,
 * with no approver's name, no SLA breach, no sign-off name and no link into the
 * client's approval inbox. A send freeze keeps "by send freeze" and loses the (CRI-…) and the
 * incident behind it.
 */
export function agencyBlockerView(blocker: BlockerInfo | null): BlockerInfo | null {
  if (!blocker) return null;
  return {
    reason: blocker.approvalId ? AGENCY_REVIEW_STAGE : blocker.reason.split(' · ')[0].replace(/ \(CRI-[^)]*\)$/, ''),
    ageDays: blocker.ageDays,
    slaBreached: false,
  };
}

/** One-line rendering of a blocker, for badges and tooltips. */
export function blockerSummary(blocker: BlockerInfo): string {
  const parts = [blocker.reason];
  if (blocker.ownerName && !blocker.ownerInReason) parts.push(blocker.ownerName);
  parts.push(blocker.sinceLabel ?? (blocker.ageDays === 1 ? '1 day' : `${blocker.ageDays} days`));
  if (blocker.slaBreached) parts.push('SLA breached');
  return parts.join(' · ');
}
