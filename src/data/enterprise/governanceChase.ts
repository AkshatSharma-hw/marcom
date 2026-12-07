/**
 * GOV-004, GOV-005. Chasing what the governance centre lists, as pure rules:
 *
 *  - an overdue approval opens for those who can reach where it is decided, and they can
 *    nudge its approver; for anyone else it is a plain line naming who it waits on;
 *  - a waiver is raised by the campaign's owner, its brand's Brand Manager or the CMO,
 *    and its approver is told, dated by the demo clock;
 *  - an audit entry written by a sweep (an escalation or agency alert) is credited to
 *    the system or its agent, not to whoever happened to be signed in.
 */

import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { OpenApproval } from '@/data/selectors/approvalCounts';
import type { Campaign, Notification, Stakeholder } from '@/data/types';
import { fmtDate, plural } from '@/lib/format';

const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ */
/* Overdue approvals                                                    */
/* ------------------------------------------------------------------ */

export const NUDGE_PREFIX = 'NTF-NUDGE-';
export const WAIVER_NOTICE_PREFIX = 'NTF-WVR-';

/** Where an overdue approval is decided. */
export const overdueTargetPath = (a: Pick<OpenApproval, 'id' | 'source'>): string =>
  a.source === 'Approvals' ? `/approvals?focus=${a.id}` : '/execution?tab=approvals';

/** Who the approval waits on now: the person it was escalated to, else its approver. */
export const waitingOnId = (a: Pick<OpenApproval, 'approverStakeholderId' | 'escalatedToStakeholderId'>): string =>
  a.escalatedToStakeholderId || a.approverStakeholderId;

/** Whole days past the SLA on the demo clock; at least one once it is overdue. */
export const daysOverdue = (dueAt: string, nowMs: number = DEMO_NOW_MS): number =>
  Math.max(1, Math.floor((nowMs - Date.parse(dueAt)) / DAY_MS));

/** XC-016. The line a reader who cannot open the approval reads instead of a link. */
export const overduePlainLine = (item: string, approverName: string, dueAt: string, nowMs: number = DEMO_NOW_MS): string =>
  `${item} waits on ${approverName}, ${plural(daysOverdue(dueAt, nowMs), 'day')}`;

/** "Reminder from <name>: <item> is overdue", to the person it waits on. */
export function nudgeNotice(input: {
  approval: Pick<OpenApproval, 'id' | 'source' | 'approverStakeholderId' | 'escalatedToStakeholderId'>;
  item: string;
  fromName: string;
  existingIds: ReadonlySet<string>;
  at?: string;
}): Notification {
  const at = input.at ?? DEMO_NOW_ISO;
  const base = `${NUDGE_PREFIX}${input.approval.source === 'Execution' ? 'EXE-' : ''}${input.approval.id}`;
  let id = base;
  for (let n = 2; input.existingIds.has(id); n += 1) id = `${base}-${n}`;
  return {
    id,
    recipientStakeholderId: waitingOnId(input.approval),
    notifKind: 'sla-breach',
    subjectEntity: 'Approval',
    subjectId: input.approval.id,
    message: `Reminder from ${input.fromName}: ${input.item} is overdue`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/* ------------------------------------------------------------------ */
/* Waivers                                                              */
/* ------------------------------------------------------------------ */

export const WAIVER_OWNER_LINE = 'Waiver requests are raised by the campaign owner.';

type Person = Pick<Stakeholder, 'id' | 'role' | 'brandIds'>;

/** GOV-004, XC-020. The campaign's owner, its brand's Brand Manager, or the CMO. Never the Platform Admin. */
export function canRaiseWaiver(person: Person | undefined, campaign: Pick<Campaign, 'ownerStakeholderId' | 'brandId'>): boolean {
  if (!person || person.role === 'Platform Admin') return false;
  if (person.role === 'CMO') return true;
  if (campaign.ownerStakeholderId === person.id) return true;
  return person.role === 'Brand Manager' && person.brandIds.includes(campaign.brandId);
}

export const waiverCampaignsFor = <C extends Pick<Campaign, 'ownerStakeholderId' | 'brandId'>>(
  person: Person | undefined,
  campaigns: readonly C[],
): C[] => campaigns.filter((c) => canRaiseWaiver(person, c));

/** The request's SLA due time: `slaHours` after the demo clock. */
export const waiverDueAt = (slaHours: number, nowIso: string = DEMO_NOW_ISO): string =>
  new Date(Date.parse(nowIso) + slaHours * 3_600_000).toISOString();

/**
 * "Waiver requested on <campaign>: <policy>. Requested by <name>, due <date>". A legal or
 * regulatory policy is never waived by marketing (GR-07); its legal review reads the same
 * with "Legal review requested".
 */
export function waiverNotice(input: {
  approvalId: string;
  approverId: string;
  campaignName: string;
  policyName: string;
  requesterName: string;
  dueAt: string;
  at?: string;
  kind?: 'Waiver' | 'Legal review';
}): Notification {
  const at = input.at ?? DEMO_NOW_ISO;
  return {
    id: `${WAIVER_NOTICE_PREFIX}${input.approvalId}`,
    recipientStakeholderId: input.approverId,
    notifKind: 'approval-due',
    subjectEntity: 'Approval',
    subjectId: input.approvalId,
    message: `${input.kind ?? 'Waiver'} requested on ${input.campaignName}: ${input.policyName}. Requested by ${input.requesterName}, due ${fmtDate(input.dueAt)}`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}

/* ------------------------------------------------------------------ */
/* GOV-005 Audit actors                                                 */
/* ------------------------------------------------------------------ */

export const SYSTEM_ACTOR = 'System';

/** Notices a sweep writes, by id prefix, and the agent that raises them. */
const AGENT_NOTICES: readonly (readonly [prefix: string, agent: string])[] = [
  ['NTF-GOV-ESC-', 'Approval governance agent'],
  ['NTF-AGT-', 'Agency management agent'],
];

/**
 * The actor of an audit entry a sweep wrote, or null when a person acted. Sweeps write
 * under the signed-in session, so the trail alone would credit that person.
 */
export function systemActorOf(entry: { collection: string; recordId: string }): string | null {
  if (entry.collection !== 'notifications') return null;
  const agent = AGENT_NOTICES.find(([prefix]) => entry.recordId.startsWith(prefix))?.[1];
  return agent ? `${SYSTEM_ACTOR} (${agent})` : null;
}
