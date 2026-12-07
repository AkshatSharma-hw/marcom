/**
 * XC-007. One way to count approvals, for every page that shows an approval count:
 * the Command center, the Approvals inbox, Governance & crisis and the Board pack.
 *
 * An approver has one queue (the inbox already merges both stores), so an open approval is
 * either a pending record in `approvals` or a pending campaign-asset approval raised on
 * /execution. The definitions:
 *   - Waiting on you: open, and its current step names you (the approver, or the person it
 *     was escalated to).
 *   - Open on your brands: every open approval the reader may see. The collections a page
 *     reads are already held to the reader's brands and regions, so this is that count.
 *   - Past SLA (overdue): open, and due before the demo clock (end of the demo's today).
 *
 * Pure: the caller hands in the rows it reads.
 */

import type { Approval, ApprovalStatus, EntityName } from '../types';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { isPastOnDemoClock } from './campaignSelectors';

/** Approval statuses still awaiting a decision. */
export const PENDING_APPROVAL_STATUSES: readonly ApprovalStatus[] = ['Requested', 'In Review', 'Escalated'];

export const isPendingApproval = (a: Pick<Approval, 'status'>): boolean => PENDING_APPROVAL_STATUSES.includes(a.status);

/** The one overdue test: pending and due before the demo clock. */
export const isOverdueApproval = (a: Pick<Approval, 'status' | 'slaDueAt'>): boolean =>
  isPendingApproval(a) && isPastOnDemoClock(a.slaDueAt);

/** A campaign-asset approval raised on /execution, as far as counting needs it. */
export interface CountedExecutionApproval {
  id: string;
  assetId: string;
  brandId: string;
  campaignId: string;
  approverStakeholderId: string;
  dueAt: string;
  status: string;
}

/** Who an approval was escalated to, by the row it escalated. */
export interface CountedEscalation {
  rowId: string;
  toStakeholderId: string;
}

/** An open approval, whichever store it sits in. */
export interface OpenApproval {
  id: string;
  source: 'Approvals' | 'Execution';
  subjectEntity: EntityName;
  subjectId: string;
  approverStakeholderId: string;
  /** Empty when it has not been escalated. */
  escalatedToStakeholderId: string;
  status: ApprovalStatus;
  dueAt: string;
  /** The approval record, for a row from `approvals`. */
  approval: Approval | null;
}

export function openApprovals(input: {
  approvals: readonly Approval[];
  executionApprovals?: readonly CountedExecutionApproval[];
  escalations?: readonly CountedEscalation[];
}): OpenApproval[] {
  const escalations = input.escalations ?? [];
  const escalatedTo = (id: string): string => escalations.find((e) => e.rowId === id)?.toStakeholderId ?? '';
  const fromApprovals = input.approvals.filter(isPendingApproval).map(
    (a): OpenApproval => ({
      id: a.id,
      source: 'Approvals',
      subjectEntity: a.subjectEntity,
      subjectId: a.subjectId,
      approverStakeholderId: a.approverStakeholderId,
      escalatedToStakeholderId: escalatedTo(a.id),
      status: a.status,
      dueAt: a.slaDueAt,
      approval: a,
    }),
  );
  const fromExecution = (input.executionApprovals ?? [])
    .filter((e) => e.status === 'Pending')
    .map(
      (e): OpenApproval => ({
        id: e.id,
        source: 'Execution',
        subjectEntity: 'Asset',
        subjectId: e.assetId,
        approverStakeholderId: e.approverStakeholderId,
        escalatedToStakeholderId: escalatedTo(e.id),
        status: escalatedTo(e.id) ? 'Escalated' : 'In Review',
        dueAt: e.dueAt,
        approval: null,
      }),
    );
  return [...fromApprovals, ...fromExecution].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || a.id.localeCompare(b.id, DEFAULT_LOCALE));
}

/** Whether the approval's current step names this person. */
export const waitsOn = (item: Pick<OpenApproval, 'approverStakeholderId' | 'escalatedToStakeholderId'>, stakeholderId: string): boolean =>
  stakeholderId !== '' && (item.approverStakeholderId === stakeholderId || item.escalatedToStakeholderId === stakeholderId);

export const isPastSla = (item: Pick<OpenApproval, 'dueAt'>): boolean => isPastOnDemoClock(item.dueAt);

export interface ApprovalCounts {
  /** Open approvals whose current step names the reader, earliest due first. */
  waitingOnYou: OpenApproval[];
  /** Of those, past SLA. */
  waitingOnYouPastSla: OpenApproval[];
  /** Every open approval the reader may see. */
  openOnYourBrands: OpenApproval[];
  /** Of those, past SLA. */
  pastSla: OpenApproval[];
}

export function approvalCounts(items: readonly OpenApproval[], stakeholderId: string): ApprovalCounts {
  const waitingOnYou = items.filter((i) => waitsOn(i, stakeholderId));
  return {
    waitingOnYou,
    waitingOnYouPastSla: waitingOnYou.filter(isPastSla),
    openOnYourBrands: [...items],
    pastSla: items.filter(isPastSla),
  };
}

/** "2 waiting on you · 5 open on your brands": the same line on every page that counts. */
export function approvalCountsLine(counts: Pick<ApprovalCounts, 'waitingOnYou' | 'openOnYourBrands'>): string {
  return `${counts.waitingOnYou.length} waiting on you · ${counts.openOnYourBrands.length} open on your brands`;
}
