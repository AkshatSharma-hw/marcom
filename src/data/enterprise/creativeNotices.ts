/**
 * WF-002 steps 1-7, XC-NOTIF. The creative hand-offs as bell items, in the chain table's
 * words, from the brief to the decision that sends the work to production:
 *
 *   1. sent for review: the lead ("BRF-009 … is waiting on your review, due Nov 2.")
 *   2. the lead's decision: the author
 *   3. claims review: Claims Counsel on entry; the owner on clear or send back
 *   4. concept stage: the brand's Creative Lead, Copywriter and Graphic Designer
 *   5. concepts added: the Creative Lead
 *   6. results in: the brief owner and the Creative Lead
 *   7. the decision: the brief owner, the Copywriter and the Graphic Designer
 *
 * CRE-003 adds "Send to creative" (the assignee) and the visual request (the Graphic
 * Designer, then whoever asked); CRE-006 the copy deck (the Creative Lead, then the Copywriter).
 *
 * Pure. Each id names the tab the item opens on (`NTF-BRF-<tab>-…`), and is stable for
 * one event and recipient, so writing an event twice replaces rather than repeats it.
 */

import type { Notification, NotifKind } from '@/data/types';
import { fmtDate, fmtDateShort } from '@/lib/format';
import { notify } from '@/lib/notifyItem';
import { narrowestHolder, type LeadReview } from './orgApproval';

export const BRIEF_NOTICE_PREFIX = 'NTF-BRF-';

/** The creative tab a brief notice opens on, or 'approvals' for a review waiting on a lead. */
export function briefNoticeTab(id: string): string | null {
  return /^NTF-BRF-([a-z]+)-/.exec(id)?.[1] ?? null;
}

/** A lead has two working days to review a brief. */
export const BRIEF_REVIEW_HOURS = 48;

export const briefReviewDueAt = (review: Pick<LeadReview, 'submittedAt'>): string =>
  new Date(Date.parse(review.submittedAt) + BRIEF_REVIEW_HOURS * 3_600_000).toISOString();

interface Person {
  id: string;
  role: string;
  name: string;
  brandIds: readonly string[];
}

/** The person holding this role on the brand, the narrowest first. */
export const holderOf = <T extends Pick<Person, 'role' | 'brandIds'>>(role: string, brandId: string, people: readonly T[]): T | undefined =>
  narrowestHolder(people.filter((p) => p.role === role && p.brandIds.includes(brandId)));

/** WF-002 step 4. Who makes the creative for a brief: its brand's Creative Lead, Copywriter and Graphic Designer. */
export const CREATIVE_TEAM_ROLES: readonly string[] = ['Creative Lead', 'Copywriter', 'Graphic Designer'];

/* XC-001: every creative bell item is built by the shared builder. */
const bell = (
  id: string,
  recipientStakeholderId: string,
  notifKind: NotifKind,
  briefId: string,
  message: string,
  at: string,
): Notification => notify({ id, to: recipientStakeholderId, kind: notifKind, subjectEntity: 'Brief', subjectId: briefId, message, at });

const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** Everyone once, never the person who acted, never an empty id. */
const others = (ids: readonly (string | undefined)[], actorId: string): string[] =>
  [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];

interface BriefRef {
  id: string;
  title: string;
  brandId: string;
  ownerStakeholderId: string;
}

/**
 * Step 1. "BRF-009 Silk Hair Repair Ritual relaunch brief from Product Marketing Associate,
 * Beauty & Personal Care is waiting on your review, due Nov 2."
 */
export function briefReviewRequestNotice(brief: BriefRef, review: LeadReview, submitterName: string): Notification {
  return bell(
    `${BRIEF_NOTICE_PREFIX}approvals-${brief.id}-ask-${review.leadStakeholderId}`,
    review.leadStakeholderId,
    'approval-due',
    brief.id,
    `${brief.id} ${brief.title} from ${submitterName} is waiting on your review, due ${fmtDateShort(briefReviewDueAt(review))}.`,
    review.submittedAt,
  );
}

/**
 * Step 2. "Your brief BRF-009 was approved by Brand Manager, Beauty & Personal Care on Oct 31,
 * 2026." or "Your brief BRF-009 needs changes from Creative Lead, Enterprise Marketing: Add the
 * proof source beside the proof point."
 */
export function briefReviewDecisionNotice(brief: Pick<BriefRef, 'id'>, review: LeadReview, deciderName: string): Notification | null {
  if (review.state === 'Waiting' || !review.decidedAt) return null;
  const approved = review.state === 'Approved';
  const message = approved
    ? `Your brief ${brief.id} was approved by ${deciderName} on ${fmtDate(review.decidedAt)}.`
    : `Your brief ${brief.id} needs changes from ${deciderName}: ${sentence(review.note ?? '')}`;
  return bell(
    `${BRIEF_NOTICE_PREFIX}briefs-${brief.id}-${approved ? 'approved' : 'changes'}-${review.submittedBy}-${review.decidedAt}`,
    review.submittedBy,
    'assignment',
    brief.id,
    message,
    review.decidedAt,
  );
}

/** Step 3, on entry. "BRF-009 needs a claims review (CLM-007)." To the brand's Claims Counsel. */
export function claimsReviewRequestNotice(
  brief: Pick<BriefRef, 'id' | 'brandId'> & { claimIds: readonly string[] },
  counselId: string | undefined,
  actorId: string,
  at: string,
): Notification | null {
  if (!counselId || counselId === actorId || brief.claimIds.length === 0) return null;
  return bell(
    `${BRIEF_NOTICE_PREFIX}claims-${brief.id}-ask-${brief.claimIds.join('+')}-${counselId}`,
    counselId,
    'approval-due',
    brief.id,
    `${brief.id} needs a claims review (${brief.claimIds.join(', ')}).`,
    at,
  );
}

/**
 * Step 3, the outcome. "Claims on BRF-009 cleared by Claims Counsel, Enterprise Legal." or
 * "Claims on BRF-003 Hearth Tea club value were sent back: <note>." To the brief owner.
 */
export function claimsReviewOutcomeNotice(
  brief: BriefRef,
  state: 'Cleared' | 'Sent back',
  reviewer: { id: string; name: string },
  note: string,
  at: string,
): Notification | null {
  const [owner] = others([brief.ownerStakeholderId], reviewer.id);
  if (!owner) return null;
  const message =
    state === 'Cleared'
      ? `Claims on ${brief.id} cleared by ${reviewer.name}.`
      : `Claims on ${brief.id} ${brief.title} were sent back: ${sentence(note)}`;
  return bell(`${BRIEF_NOTICE_PREFIX}claims-${brief.id}-${state === 'Cleared' ? 'cleared' : 'back'}-${owner}-${at}`, owner, 'assignment', brief.id, message, at);
}

/**
 * Step 4. "BRF-009 Silk Hair Repair Ritual relaunch brief is ready for concepts, due Dec 15."
 * To the brand's Creative Lead, Copywriter and Graphic Designer.
 */
export function readyForConceptsNotices(
  brief: BriefRef & { deadline: string },
  people: readonly Person[],
  actorId: string,
  at: string,
): Notification[] {
  const team = others(CREATIVE_TEAM_ROLES.map((role) => holderOf(role, brief.brandId, people)?.id), actorId);
  return team.map((id) =>
    bell(
      `${BRIEF_NOTICE_PREFIX}concepts-${brief.id}-ready-${id}`,
      id,
      'assignment',
      brief.id,
      `${brief.id} ${brief.title} is ready for concepts, due ${fmtDateShort(brief.deadline)}.`,
      at,
    ),
  );
}

/**
 * Step 5. "2 concepts on BRF-009 are ready to test." To the brand's Creative Lead, one line
 * per brief that counts up as concepts arrive.
 */
export function conceptsReadyNotice(
  brief: Pick<BriefRef, 'id' | 'brandId'>,
  draftCount: number,
  people: readonly Person[],
  actorId: string,
  at: string,
): Notification | null {
  const [lead] = others([holderOf('Creative Lead', brief.brandId, people)?.id], actorId);
  if (!lead || draftCount <= 0) return null;
  const count = draftCount === 1 ? '1 concept' : `${draftCount} concepts`;
  return bell(
    `${BRIEF_NOTICE_PREFIX}concepts-${brief.id}-test-${lead}`,
    lead,
    'assignment',
    brief.id,
    `${count} on ${brief.id} ${draftCount === 1 ? 'is' : 'are'} ready to test.`,
    at,
  );
}

/**
 * Step 6. "CTS-004 results are in: Shine that lasts leads." To the brief owner and the
 * brand's Creative Lead. With no significant lead, it says so.
 */
export function resultsInNotices(
  test: { id: string; briefId: string },
  brief: Pick<BriefRef, 'brandId' | 'ownerStakeholderId'>,
  winnerHeadline: string | null,
  people: readonly Person[],
  actorId: string,
  at: string,
): Notification[] {
  const message = winnerHeadline ? `${test.id} results are in: ${winnerHeadline} leads.` : `${test.id} results are in: no concept leads clearly.`;
  return others([brief.ownerStakeholderId, holderOf('Creative Lead', brief.brandId, people)?.id], actorId).map((id) =>
    bell(`${BRIEF_NOTICE_PREFIX}results-${test.id}-in-${id}`, id, 'assignment', test.briefId, message, at),
  );
}

/**
 * Step 7. "Creative Lead, Enterprise Marketing chose Shine that lasts on BRF-009; produce the
 * asset." To the brief owner and the brand's Copywriter and Graphic Designer.
 */
export function decisionRecordedNotices(
  brief: BriefRef,
  conceptHeadline: string,
  decider: { id: string; name: string },
  people: readonly Person[],
  at: string,
): Notification[] {
  const to = others(
    [brief.ownerStakeholderId, holderOf('Copywriter', brief.brandId, people)?.id, holderOf('Graphic Designer', brief.brandId, people)?.id],
    decider.id,
  );
  return to.map((id) =>
    bell(
      `${BRIEF_NOTICE_PREFIX}decisions-${brief.id}-chosen-${id}`,
      id,
      'assignment',
      brief.id,
      `${decider.name} chose ${conceptHeadline} on ${brief.id}; produce the asset.`,
      at,
    ),
  );
}

/**
 * CRE-003, WF-002 step 4. "Send to creative": the assignee reads the step 4 line, and who
 * assigned it. It shares the step 4 id, so it replaces the team line rather than repeating it.
 */
export function sentToCreativeNotice(
  brief: Pick<BriefRef, 'id' | 'title'> & { deadline: string },
  assigneeId: string,
  sender: { id: string; name: string },
  at: string,
): Notification | null {
  if (!assigneeId || assigneeId === sender.id) return null;
  return bell(
    `${BRIEF_NOTICE_PREFIX}concepts-${brief.id}-ready-${assigneeId}`,
    assigneeId,
    'assignment',
    brief.id,
    `${brief.id} ${brief.title} is ready for concepts, due ${fmtDateShort(brief.deadline)}. ${sender.name} assigned it to you.`,
    at,
  );
}

/**
 * CRE-003. "Visual needed on CON-010 Shine that lasts (BRF-009), due Dec 10, from Creative
 * Lead, Enterprise Marketing." To the Graphic Designer it is assigned to.
 */
export function visualRequestNotice(
  concept: { id: string; briefId: string; headline: string },
  visual: { assigneeStakeholderId: string; due: string; note: string },
  requester: { id: string; name: string },
  at: string,
): Notification | null {
  if (visual.assigneeStakeholderId === requester.id) return null;
  const note = visual.note ? ` ${sentence(visual.note)}` : '';
  return bell(
    `${BRIEF_NOTICE_PREFIX}concepts-${concept.id}-visual-${visual.assigneeStakeholderId}-${at}`,
    visual.assigneeStakeholderId,
    'assignment',
    concept.briefId,
    `Visual needed on ${concept.id} ${concept.headline} (${concept.briefId}), due ${fmtDateShort(visual.due)}, from ${requester.name}.${note}`,
    at,
  );
}

/**
 * CRE-003. "Graphic Designer, Enterprise Marketing linked g4-silk-one-wash-key-visual.jpg
 * (AST-021) to CON-010 on BRF-009." To whoever asked for the visual. The asset's own
 * decision reaches the designer from Asset operations (WF-004).
 */
export function visualDeliveredNotice(
  concept: { id: string; briefId: string },
  visual: { requestedBy: string; assetId?: string; assetName?: string },
  designer: { id: string; name: string },
  at: string,
): Notification | null {
  if (!visual.assetId || visual.requestedBy === designer.id) return null;
  return bell(
    `${BRIEF_NOTICE_PREFIX}concepts-${concept.id}-visual-done-${visual.requestedBy}-${at}`,
    visual.requestedBy,
    'assignment',
    concept.briefId,
    `${designer.name} linked ${visual.assetName ?? visual.assetId} (${visual.assetId}) to ${concept.id} on ${concept.briefId}.`,
    at,
  );
}

/**
 * CRE-006, in the step 1 words. "BRF-009 copy deck from Copywriter, Enterprise Marketing is
 * waiting on your review, due Nov 2." To the Creative Lead; it opens Approvals.
 */
export function copyDeckRequestNotice(brief: Pick<BriefRef, 'id'>, review: LeadReview, writerName: string): Notification {
  return bell(
    `${BRIEF_NOTICE_PREFIX}approvals-${brief.id}-deck-ask-${review.leadStakeholderId}-${review.submittedAt}`,
    review.leadStakeholderId,
    'approval-due',
    brief.id,
    `${brief.id} copy deck from ${writerName} is waiting on your review, due ${fmtDateShort(briefReviewDueAt(review))}.`,
    review.submittedAt,
  );
}

/**
 * CRE-006, in the step 2 words. "Your copy deck on BRF-009 was approved by Creative Lead,
 * Enterprise Marketing on Oct 31, 2026." or "… needs changes from Creative Lead, Enterprise
 * Marketing: <note>." To the Copywriter.
 */
export function copyDeckDecisionNotice(brief: Pick<BriefRef, 'id'>, review: LeadReview, deciderName: string): Notification | null {
  if (review.state === 'Waiting' || !review.decidedAt) return null;
  const approved = review.state === 'Approved';
  const message = approved
    ? `Your copy deck on ${brief.id} was approved by ${deciderName} on ${fmtDate(review.decidedAt)}.`
    : `Your copy deck on ${brief.id} needs changes from ${deciderName}: ${sentence(review.note ?? '')}`;
  return bell(
    `${BRIEF_NOTICE_PREFIX}briefs-${brief.id}-deck-${approved ? 'approved' : 'changes'}-${review.submittedBy}-${review.decidedAt}`,
    review.submittedBy,
    'assignment',
    brief.id,
    message,
    review.decidedAt,
  );
}
