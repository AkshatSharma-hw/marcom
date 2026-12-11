/**
 * GRD-007 and CONT-010. Withdrawing a claim from the library, and what that does to
 * everything carrying it.
 *
 * Before this, Withdraw only set the claim's status. Briefs that made it mandatory stayed
 * "Cleared", published copy made from those briefs kept running, nobody was told and no
 * reason was kept. Now a withdrawal needs a reason and, in one statement here:
 *   - reopens the claims review of every open brief that makes the claim mandatory
 *     ("Claim withdrawn, choose another"), so Clear is not offered until it is replaced;
 *   - holds every content item made from those briefs ("Held: claim withdrawn (CLM-007)")
 *     until its copy changes. Published or approved copy goes back to Rework, so it is
 *     no longer out;
 *   - pauses the Live and Scheduled communications sending that content, and returns
 *     their queued executions to draft, so nothing carrying the claim sends;
 *   - tells each held item's owner and the brand's Brand Manager, and each brief owner;
 *   - R48: holds every approved asset that lists the claim (register status "Held", so no
 *     channel picker offers it) and every scheduled or published social post whose copy
 *     repeats it (status "Held"), and tells each post's author.
 *
 * A content item carries a claim through its brief: content records have no claim field
 * of their own. Assets carry it directly (their claim list), and are listed so the
 * withdrawer sees them; the asset library already flags an asset whose claim is dead.
 */

import type { ChannelExecution, Communication, Content, Notification, Stakeholder } from '@/data/types';
import type { ManagedAssetStatus } from './channelCreative';
import type { PostStatus, SocialPost } from './social';
import { reasonProblem } from '@/lib/decisionConfirm';
import { notify as notifyItem } from '@/lib/notify';
import { fmtDate } from '@/lib/format';
import type { AppRole } from '@/lib/rbac';
import type { ClaimReview, CreativeBrief } from './creative';
import { freezePatches } from './crisis';
import { canManageClaims, claimStatusOf, claimWordingKey, type ClaimRecord, type ClaimWithdrawal, type RuleRecord } from './guardrails';
import { narrowestHolder } from './orgApproval';

export const CLAIM_HOLDS_COLLECTION = 'guardrails.claimHolds';

/** Content past these is no longer worked on or sent, so a withdrawal leaves it alone. */
const ENDED_CONTENT: readonly Content['status'][] = ['Retired', 'Archived', 'Discarded'];
/** Copy that is out, or cleared to go out: a hold takes it back to Rework. */
const OUT_CONTENT: readonly Content['status'][] = ['Approved', 'Published'];
const SENDING: readonly Communication['status'][] = ['Live', 'Scheduled'];

export const HOLD_HINT = 'Change the copy and resubmit.';
export const WITHDRAWN_REVIEW_NOTE = 'Claim withdrawn, choose another';

/** One item held because a claim it carries was withdrawn. */
export interface ClaimHold {
  /** `HLD-<claim>-<subject>` */
  id: string;
  claimId: string;
  subjectEntity: 'Content' | 'Communication' | 'Asset' | 'SocialPost';
  subjectId: string;
  /** Content only: the version that carried the claim. A new version lifts the hold. */
  heldVersionId?: string;
  previousStatus: string;
  /** ISO timestamp */
  heldAt: string;
  heldByStakeholderId: string;
  reason: string;
  /** R54. What the hold reads when it is not a claim's, e.g. "Held: usage rights ended (AST-010)". */
  label?: string;
}

export const holdLabel = (claimId: string): string => `Held: claim withdrawn (${claimId})`;

/** The words a hold is shown in, whatever raised it. */
export const holdText = (hold: Pick<ClaimHold, 'claimId' | 'label'>): string => hold.label ?? holdLabel(hold.claimId);

/** The hold on this content item, while its copy is still the copy that carried the claim. */
export function activeContentHold(
  holds: readonly ClaimHold[],
  content: Pick<Content, 'id' | 'currentVersionId'>,
): ClaimHold | undefined {
  return holds.find(
    (h) => h.subjectEntity === 'Content' && h.subjectId === content.id && (!h.heldVersionId || h.heldVersionId === content.currentVersionId),
  );
}

type BriefRow = Pick<CreativeBrief, 'id' | 'title' | 'brandId' | 'ownerStakeholderId' | 'stage' | 'claimIds'>;
type ContentRow = Pick<Content, 'id' | 'title' | 'status' | 'briefId' | 'brandId' | 'ownerStakeholderId' | 'currentVersionId'>;
type CommRow = Pick<Communication, 'id' | 'subject' | 'status' | 'contentId' | 'ownerStakeholderId'>;
type PostRow = Pick<SocialPost, 'id' | 'brandId' | 'copy' | 'status' | 'authorStakeholderId'>;

/** R48. Posts that are out, or about to go out: a hold takes them off the schedule. */
const LIVE_POSTS: readonly PostStatus[] = ['Scheduled', 'Published'];

/** R48. Whether a post's copy repeats the claim's words, as the composer's claim check reads it. */
const postRepeats = (copy: string, wording: string): boolean => {
  const words = claimWordingKey(wording);
  return words.length > 0 && ` ${claimWordingKey(copy)} `.includes(` ${words} `);
};
type Person = Pick<Stakeholder, 'id' | 'role' | 'brandIds'>;

export interface WithdrawalRecords {
  rules: readonly Pick<RuleRecord, 'id' | 'claimId'>[];
  briefs: readonly BriefRow[];
  contents: readonly ContentRow[];
  communications: readonly CommRow[];
  executions: readonly ChannelExecution[];
  /** Asset register rows and the guardrails overlay: both list claim ids. Only register rows carry a status. */
  assets: readonly { id: string; claimIds: readonly string[]; status?: ManagedAssetStatus }[];
  /** R48. Social posts, whose copy may repeat the claim. */
  posts?: readonly PostRow[];
  people: readonly Person[];
}

/** Everything that carries the claim: what the withdraw confirm lists. */
export interface WithdrawalImpact {
  ruleIds: string[];
  briefs: BriefRow[];
  contents: ContentRow[];
  communications: CommRow[];
  assetIds: string[];
  /** R48. Approved register assets listing the claim: these are held. */
  heldAssetIds: string[];
  /** R48. Scheduled and published posts repeating the claim: these are held. */
  posts: PostRow[];
}

export function claimWithdrawalImpact(
  claimId: string,
  records: Omit<WithdrawalRecords, 'executions' | 'people'>,
  /** R48. The claim's words, so posts repeating them are found. */
  wording = '',
): WithdrawalImpact {
  const briefs = records.briefs.filter((b) => b.stage !== 'Closed' && b.claimIds.includes(claimId));
  const briefIds = new Set(briefs.map((b) => b.id));
  const contents = records.contents.filter((c) => c.briefId !== undefined && briefIds.has(c.briefId) && !ENDED_CONTENT.includes(c.status));
  const contentIds = new Set(contents.map((c) => c.id));
  return {
    ruleIds: records.rules.filter((r) => r.claimId === claimId).map((r) => r.id),
    briefs,
    contents,
    communications: records.communications.filter((c) => c.contentId !== undefined && contentIds.has(c.contentId) && SENDING.includes(c.status)),
    assetIds: [...new Set(records.assets.filter((a) => a.claimIds.includes(claimId)).map((a) => a.id))],
    heldAssetIds: [...new Set(records.assets.filter((a) => a.claimIds.includes(claimId) && a.status === 'Approved').map((a) => a.id))],
    posts: wording ? (records.posts ?? []).filter((p) => LIVE_POSTS.includes(p.status) && postRepeats(p.copy, wording)) : [],
  };
}

/** "CLM-007 was withdrawn by Claims Counsel on Oct 31, 2026. <item> uses it and is held until the copy is changed." */
export function withdrawalNotice(claimId: string, by: string, at: string, item: string): string {
  return `${claimId} was withdrawn by ${by} on ${fmtDate(at)}. ${item} uses it and is held until the copy is changed.`;
}

/**
 * WF-003, the chain table's line: "CLM-003 was withdrawn: <reason>. BRF-001, BRF-007, BRF-008
 * need a new mandatory claim." Assets that list the claim are named after the briefs.
 */
export function briefWithdrawalNotice(claimId: string, reason: string, briefIds: readonly string[], assetIds: readonly string[] = []): string {
  const parts = [`${claimId} was withdrawn: ${reason.replace(/[.!?]+$/, '')}.`];
  if (briefIds.length) parts.push(`${briefIds.join(', ')} ${briefIds.length === 1 ? 'needs' : 'need'} a new mandatory claim.`);
  if (assetIds.length) parts.push(`${assetIds.join(', ')} ${assetIds.length === 1 ? 'lists' : 'list'} it.`);
  return parts.join(' ');
}

export const WITHDRAW_ROLE_REFUSAL = 'Only Claims Counsel can withdraw a claim.';

export type WithdrawalPlan =
  | { ok: false; error: string }
  | {
      ok: true;
      impact: WithdrawalImpact;
      claimPatch: Pick<ClaimRecord, 'status'> & { withdrawal: ClaimWithdrawal };
      briefPatches: { id: string; patch: { claimReview: ClaimReview } }[];
      contentPatches: { id: string; patch: Pick<Content, 'status' | 'updatedAt'> }[];
      communicationPatches: { id: string; patch: Pick<Communication, 'status' | 'updatedAt'> }[];
      /** R48. Register assets held: no channel picker offers them until they are approved again. */
      assetPatches: { id: string; patch: { status: ManagedAssetStatus } }[];
      /** R48. Posts held: off the schedule and off the feed until the copy changes. */
      postPatches: { id: string; patch: { status: PostStatus } }[];
      executionIds: string[];
      holds: ClaimHold[];
      notices: Notification[];
    };

/**
 * Everything a withdrawal writes. Refused when the actor is not Legal, when the claim is
 * not in use, or without a reason (XC-004's rule). Each notice quotes the reason.
 */
export function planClaimWithdrawal(
  claim: Pick<ClaimRecord, 'id' | 'status' | 'expiresOn' | 'brandId'> & Partial<Pick<ClaimRecord, 'wording'>>,
  input: {
    reason: string;
    actor: { id: string; role: AppRole };
    /** How the withdrawer is named in the notices, e.g. "Claims Counsel". */
    actorLabel: string;
    /** ISO timestamp */
    at: string;
    records: WithdrawalRecords;
  },
): WithdrawalPlan {
  const { actor, at, records } = input;
  const reason = input.reason.trim();
  if (!canManageClaims(actor.role)) return { ok: false, error: WITHDRAW_ROLE_REFUSAL };
  if (claimStatusOf(claim, at.slice(0, 10)) !== 'Approved') return { ok: false, error: `${claim.id} is not in use, so there is nothing to withdraw.` };
  const problem = reasonProblem(reason, true);
  if (problem) return { ok: false, error: problem };

  const impact = claimWithdrawalImpact(claim.id, records, claim.wording ?? '');
  const day = at.slice(0, 10);
  const hold = (subjectEntity: ClaimHold['subjectEntity'], subjectId: string, previousStatus: string, heldVersionId?: string): ClaimHold => ({
    id: `HLD-${claim.id}-${subjectId}`,
    claimId: claim.id,
    subjectEntity,
    subjectId,
    ...(heldVersionId ? { heldVersionId } : {}),
    previousStatus,
    heldAt: at,
    heldByStakeholderId: actor.id,
    reason,
  });

  const brandManagerOf = (brandId: string): string | undefined =>
    narrowestHolder(records.people.filter((p) => p.role === 'Brand Manager' && p.brandIds.includes(brandId)))?.id;
  const notices = new Map<string, Notification>();
  const notify = (recipient: string | undefined, subjectEntity: Notification['subjectEntity'], subjectId: string, line: string) => {
    if (!recipient) return;
    const message = `${line} Reason: ${reason}`;
    const id = `NTF-CLM-${claim.id}-${subjectId}-${recipient}`;
    notices.set(id, {
      id, recipientStakeholderId: recipient, notifKind: 'assignment', subjectEntity, subjectId, message,
      read: false, at, createdAt: at, updatedAt: at,
    });
  };

  /* WF-003. One line per person, in the chain table's words: each brief owner hears of their
     briefs, and the brand's Brand Manager of the brand's briefs and the assets listing it. */
  const reached = new Map<string, { briefIds: string[]; assetIds: string[] }>();
  const reach = (recipient: string | undefined, kind: 'briefIds' | 'assetIds', id: string) => {
    if (!recipient) return;
    const entry = reached.get(recipient) ?? { briefIds: [], assetIds: [] };
    if (!entry[kind].includes(id)) entry[kind].push(id);
    reached.set(recipient, entry);
  };
  for (const brief of impact.briefs) {
    reach(brief.ownerStakeholderId, 'briefIds', brief.id);
    reach(brandManagerOf(brief.brandId), 'briefIds', brief.id);
  }
  if (claim.brandId) for (const id of impact.assetIds) reach(brandManagerOf(claim.brandId), 'assetIds', id);
  for (const [recipient, { briefIds, assetIds }] of reached) {
    const id = `NTF-CLM-${claim.id}-BRIEFS-${recipient}`;
    notices.set(id, {
      id, recipientStakeholderId: recipient, notifKind: 'assignment',
      subjectEntity: briefIds.length ? 'Brief' : 'Asset', subjectId: briefIds[0] ?? assetIds[0],
      message: briefWithdrawalNotice(claim.id, reason, briefIds, assetIds),
      read: false, at, createdAt: at, updatedAt: at,
    });
  }
  const contentById = new Map(impact.contents.map((c) => [c.id, c]));
  for (const content of impact.contents) {
    const message = withdrawalNotice(claim.id, input.actorLabel, at, `${content.title} (${content.id})`);
    notify(content.ownerStakeholderId, 'Content', content.id, message);
    notify(brandManagerOf(content.brandId), 'Content', content.id, message);
  }
  /* R48: each held post's author, and its brand's Brand Manager, hear of it with the reason. */
  for (const post of impact.posts) {
    const message = `${withdrawalNotice(claim.id, input.actorLabel, at, `Post ${post.id}`)} Reason: ${reason}`;
    for (const to of new Set([post.authorStakeholderId, brandManagerOf(post.brandId)].filter((id): id is string => Boolean(id)))) {
      const id = `NTF-CLM-${claim.id}-${post.id}-${to}`;
      notices.set(id, notifyItem({ id, to, subjectEntity: 'Brand', subjectId: post.brandId, message, at }));
    }
  }
  for (const comm of impact.communications) {
    const content = comm.contentId ? contentById.get(comm.contentId) : undefined;
    const message = withdrawalNotice(claim.id, input.actorLabel, at, `${comm.subject} (${comm.id})`);
    notify(comm.ownerStakeholderId, 'Communication', comm.id, message);
    if (content) notify(brandManagerOf(content.brandId), 'Communication', comm.id, message);
  }

  return {
    ok: true,
    impact,
    claimPatch: { status: 'Withdrawn', withdrawal: { at, byStakeholderId: actor.id, reason } },
    briefPatches: impact.briefs.map((b) => ({
      id: b.id,
      patch: { claimReview: { state: 'Claim withdrawn', reviewerStakeholderId: actor.id, reviewedOn: day, note: `${claim.id} withdrawn: ${reason}` } },
    })),
    contentPatches: impact.contents
      .filter((c) => OUT_CONTENT.includes(c.status))
      .map((c) => ({ id: c.id, patch: { status: 'Rework', updatedAt: at } })),
    communicationPatches: impact.communications.map((c) => ({ id: c.id, patch: { status: 'Paused', updatedAt: at } })),
    assetPatches: impact.heldAssetIds.map((id) => ({ id, patch: { status: 'Held' as const } })),
    postPatches: impact.posts.map((p) => ({ id: p.id, patch: { status: 'Held' as const } })),
    executionIds: freezePatches(impact.communications, records.executions).executionIds,
    holds: [
      ...impact.contents.map((c) => hold('Content', c.id, c.status, c.currentVersionId)),
      ...impact.communications.map((c) => hold('Communication', c.id, c.status)),
      ...impact.heldAssetIds.map((id) => hold('Asset', id, 'Approved')),
      ...impact.posts.map((p) => hold('SocialPost', p.id, p.status)),
    ],
    notices: [...notices.values()],
  };
}
