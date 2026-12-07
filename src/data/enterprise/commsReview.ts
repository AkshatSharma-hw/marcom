/**
 * COMM-003. A submitted communication is reviewed by the Corporate Communications Lead:
 * submitting raises one approval at WF-003's "Comms director review" stage in their
 * Approvals, and their bell reads "COM-025 <subject> was submitted for review by <author>."
 * They Approve or Request changes (with a reason, the shared confirm), and the author is
 * told either way. Nobody reviews their own communication: an author who is the lead goes
 * to the CMO.
 */
import type { Approval, Communication, Notification, Stakeholder } from '@/data/types';
import { fmtDate } from '@/lib/format';
import type { AppRole } from '@/lib/rbac';
import { isOwnDecision, narrowestHolder } from './orgApproval';

/** WF-003 stage 2, assigned to the Corporate Communications Lead. */
export const COMMS_REVIEW_STAGE_ID = 'WFS-009';
export const COMMS_REVIEWER_ROLE: AppRole = 'Corporate Comms Manager';
const FALLBACK_REVIEWER_ROLE: AppRole = 'CMO';
export const COMMS_REVIEW_ASK_PREFIX = 'NTF-COMREV-ASK-';
export const COMMS_REVIEW_DECIDED_PREFIX = 'NTF-COMREV-DEC-';

type Person = Pick<Stakeholder, 'id' | 'role' | 'name' | 'brandIds'>;

export const isCommsReview = (a: Pick<Approval, 'subjectEntity' | 'workflowStageId'>): boolean =>
  a.subjectEntity === 'Communication' && a.workflowStageId === COMMS_REVIEW_STAGE_ID;

/** The Corporate Communications Lead holding the brand (any brand when it has none), never the author. */
export function commsReviewerFor(people: readonly Person[], brandId: string | undefined, authorId: string): Person | undefined {
  const holders = (role: AppRole) =>
    people.filter((p) => p.role === role && !isOwnDecision(authorId, p.id) && (!brandId || p.brandIds.length === 0 || p.brandIds.includes(brandId)));
  return narrowestHolder(holders(COMMS_REVIEWER_ROLE)) ?? narrowestHolder(holders(FALLBACK_REVIEWER_ROLE));
}

/** The open review of this communication, if one is waiting. */
export function openCommsReview<A extends Pick<Approval, 'subjectEntity' | 'subjectId' | 'workflowStageId' | 'status'>>(
  approvals: readonly A[],
  communicationId: string,
): A | undefined {
  return approvals.find((a) => isCommsReview(a) && a.subjectId === communicationId && (a.status === 'Requested' || a.status === 'In Review'));
}

/** The approval a submission raises, in the reviewer's Approvals. */
export function commsReviewApproval(input: {
  communicationId: string;
  approverId: string;
  authorId: string;
  at: string;
  slaHours?: number;
}): Omit<Approval, 'id'> {
  const { communicationId, approverId, authorId, at, slaHours = 12 } = input;
  return {
    subjectEntity: 'Communication',
    subjectId: communicationId,
    workflowStageId: COMMS_REVIEW_STAGE_ID,
    approverStakeholderId: approverId,
    requestedByStakeholderId: authorId,
    status: 'Requested',
    slaDueAt: new Date(Date.parse(at) + slaHours * 3_600_000).toISOString(),
    createdAt: at,
    updatedAt: at,
  };
}

const notice = (id: string, to: string, subjectEntity: Notification['subjectEntity'], subjectId: string, message: string, at: string, kind: Notification['notifKind']): Notification =>
  ({ id, recipientStakeholderId: to, notifKind: kind, subjectEntity, subjectId, message, read: false, at, createdAt: at, updatedAt: at });

/** The reviewer's bell: it opens Approvals. */
export const commsReviewAskNotice = (input: {
  approvalId: string;
  approverId: string;
  comm: Pick<Communication, 'id' | 'subject'>;
  authorName: string;
  at: string;
}): Notification =>
  notice(
    `${COMMS_REVIEW_ASK_PREFIX}${input.approvalId}`, input.approverId, 'Approval', input.approvalId,
    `${input.comm.id} ${input.comm.subject} was submitted for review by ${input.authorName}.`, input.at, 'approval-due',
  );

/**
 * The author hears the decision: "COM-025 was approved by Corporate Communications Lead,
 * Meridian on Oct 31, 2026." or "COM-025 needs changes from …: <reason>". The owner, where
 * not the author, already has the shared returned-work notice on a send-back.
 */
export function commsReviewDecidedNotices(input: {
  approval: Pick<Approval, 'id' | 'requestedByStakeholderId'>;
  decision: Approval['status'];
  comm: Pick<Communication, 'id' | 'ownerStakeholderId'>;
  deciderId: string;
  deciderName: string;
  comment?: string;
  at: string;
}): Notification[] {
  const { approval, decision, comm, deciderId, deciderName, comment, at } = input;
  const author = approval.requestedByStakeholderId ?? comm.ownerStakeholderId;
  const approved = decision === 'Approved';
  const recipients = (approved ? [author, comm.ownerStakeholderId] : [author].filter((id) => id !== comm.ownerStakeholderId))
    .filter((id, i, all): id is string => Boolean(id) && id !== deciderId && all.indexOf(id) === i);
  const reason = comment?.trim();
  const message = approved
    ? `${comm.id} was approved by ${deciderName} on ${fmtDate(at)}.`
    : `${comm.id} needs changes from ${deciderName}${reason ? `: ${reason}` : '.'}`;
  return recipients.map((id) => notice(`${COMMS_REVIEW_DECIDED_PREFIX}${approval.id}-${id}`, id, 'Communication', comm.id, message, at, 'assignment'));
}
