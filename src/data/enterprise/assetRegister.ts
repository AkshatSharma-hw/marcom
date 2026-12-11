/**
 * ASSET-006, ASSET-005, ASSET-001. One asset register, read the same way by the
 * asset library (/assets) and asset operations (/dam).
 *
 * The register is `dam.assets` (M6.3): one record per asset, with the approval
 * route in `dam.reviews`. The library's `assets` row with the same id is the
 * asset's card: its file name, media type, rights expiry and whether it has been
 * placed ("In Use"). Neither page keeps a status of its own. Both read
 * `assetStage`, and the library says the same stage in its own words through
 * `registerStatusOf` below, which also reads the approvals still open on the
 * asset (M7.1 execution approvals and the shared approvals inbox) so an asset
 * under rework is never offered for a new placement.
 *
 * Every id comes from `nextAssetId`, over both collections, so an upload on
 * either page gets the one next id and appears on the other.
 */

import { DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Approval, ApprovalStatus, MediaType, Notification, Stakeholder } from '@/data/types';
import { fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import { placementBlock } from '@/lib/assetRights';
import { missingAssetMetadata, type ManagedAsset } from './channelCreative';
import {
  DAM_MANAGER_ROLE, FULL_REVIEWER_ROLE, TEMPLATE_OWNER_ROLE, assetStage, canDecideReview, claimReviewSigners, reviewDecisionBlock, reviewOfVersion,
  type AssetReview, type AssetStage, type ReviewActor,
} from './dam';
import type { ExecutionApproval } from './execution';
import { narrowestHolder, stillToSign } from './orgApproval';

/* ------------------------------------------------------------------ */
/* One id sequence                                                     */
/* ------------------------------------------------------------------ */

export const ASSET_ID_PREFIX = 'AST-';

const EXTENSION_MEDIA: Readonly<Record<string, MediaType>> = {
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', svg: 'image', tif: 'image', tiff: 'image',
  mp4: 'video', mov: 'video', webm: 'video', avi: 'video', m4v: 'video',
  mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio',
  pdf: 'document', doc: 'document', docx: 'document', ppt: 'document', pptx: 'document', ai: 'document', indd: 'document',
};

/** ASSET-007. The media type a file name's extension says, or undefined when it says nothing. */
export function mediaTypeOfFilename(filename: string): MediaType | undefined {
  const ext = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase();
  return ext ? EXTENSION_MEDIA[ext] : undefined;
}

/** The next asset id across every list given, so the card and the register share it. */
export function nextAssetId(...lists: readonly (readonly { id: string }[])[]): string {
  const top = lists
    .flat()
    .reduce((max, row) => Math.max(max, row.id.startsWith(ASSET_ID_PREFIX) ? Number(row.id.match(/(\d+)$/)?.[1] ?? 0) : 0), 0);
  return `${ASSET_ID_PREFIX}${String(top + 1).padStart(3, '0')}`;
}

/* ------------------------------------------------------------------ */
/* One status, in the library's words                                  */
/* ------------------------------------------------------------------ */

/** Lifecycle order, which is the order the library's status cards read in. */
export const LIBRARY_STATUSES = [
  'Uploaded', 'Cataloged', 'Pending approval', 'Rejected', 'Approved', 'In Use', 'Held', 'Expired', 'Archived',
] as const;
export type LibraryStatus = (typeof LIBRARY_STATUSES)[number];

/**
 * The library's word for a register stage. "In Use" is an approved asset that has
 * been placed: the register has no placement, so the card says whether it was.
 */
export function libraryStatusOf(stage: AssetStage, placed: boolean): LibraryStatus {
  switch (stage) {
    case 'Held in intake': return 'Uploaded';
    case 'Ready for approval': return 'Cataloged';
    case 'In full review': return 'Pending approval';
    case 'Sent back': return 'Rejected';
    case 'Approved': return placed ? 'In Use' : 'Approved';
    case 'Held': return 'Held';
    case 'Expired': return 'Expired';
    case 'Retired': return 'Archived';
  }
}

/* ------------------------------------------------------------------ */
/* ASSET-005 Approvals still open on an asset                          */
/* ------------------------------------------------------------------ */

type Person = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds'>;

export interface PendingAssetApproval {
  id: string;
  approverStakeholderId: string;
  approverName: string;
  /** The Legal/Compliance Reviewer decides it. */
  legal: boolean;
  /** ISO timestamp */
  dueAt: string;
  overdue: boolean;
}

const OPEN_APPROVAL: readonly ApprovalStatus[] = ['Requested', 'In Review', 'Escalated'];

export interface ApprovalSources {
  executionApprovals: readonly Pick<ExecutionApproval, 'id' | 'assetId' | 'status' | 'approverStakeholderId' | 'approverRole' | 'dueAt'>[];
  approvals: readonly Pick<Approval, 'id' | 'subjectEntity' | 'subjectId' | 'status' | 'approverStakeholderId' | 'slaDueAt'>[];
  people: readonly Person[];
}

/** Every approval still waiting on a person for this asset, the soonest due first. */
export function pendingApprovalsOf(assetId: string, src: ApprovalSources, nowMs: number = DEMO_NOW_MS): PendingAssetApproval[] {
  const person = (id: string) => src.people.find((p) => p.id === id);
  const fromExecution = src.executionApprovals
    .filter((a) => a.assetId === assetId && a.status === 'Pending')
    .map((a) => ({ id: a.id, approverStakeholderId: a.approverStakeholderId, role: a.approverRole as string, dueAt: a.dueAt }));
  const fromInbox = src.approvals
    .filter((a) => a.subjectEntity === 'Asset' && a.subjectId === assetId && OPEN_APPROVAL.includes(a.status))
    .map((a) => ({ id: a.id, approverStakeholderId: a.approverStakeholderId, role: person(a.approverStakeholderId)?.role ?? '', dueAt: a.slaDueAt }));
  return [...fromExecution, ...fromInbox]
    .map((a) => ({
      id: a.id,
      approverStakeholderId: a.approverStakeholderId,
      approverName: person(a.approverStakeholderId)?.name ?? a.role,
      legal: a.role === FULL_REVIEWER_ROLE,
      dueAt: a.dueAt,
      overdue: Date.parse(a.dueAt) < nowMs,
    }))
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* ASSET-001 Who a review waits on                                     */
/* ------------------------------------------------------------------ */

/** A brand approval is due this many hours after submission. */
export const ASSET_REVIEW_HOURS = 48;

export const reviewDueAt = (review: Pick<AssetReview, 'submittedOn'>): string =>
  new Date(Date.parse(review.submittedOn) + ASSET_REVIEW_HOURS * 3_600_000).toISOString();

/**
 * The people an open review still needs, in order: on an asset with a claim the
 * Creative Lead and then the VP of Brand, as on /dam. With no claim, the brand's Brand
 * Manager it was sent to (WF-004). Otherwise a Creative Lead.
 * Each is the narrowest holder of the brand in that role, or the role when nobody holds it.
 * XC-001: `exceptIds` (the submitter and the uploader, who never decide their own asset)
 * are passed over, so a bell item never asks someone to approve their own work.
 */
export function reviewWaitsOn(
  review: Pick<AssetReview, 'signOffs' | 'approverStakeholderId'> & Partial<Pick<AssetReview, 'conflicts'>>,
  asset: Pick<ManagedAsset, 'brandId' | 'claimIds'>,
  people: readonly Person[],
  exceptIds: readonly (string | undefined)[] = [],
): { role: string; stakeholderId: string; name: string }[] {
  if (asset.claimIds.length === 0 && review.approverStakeholderId) {
    const approver = people.find((p) => p.id === review.approverStakeholderId);
    return [{ role: approver?.role ?? 'Brand Manager', stakeholderId: review.approverStakeholderId, name: approver?.name ?? 'Brand Manager' }];
  }
  const roles = asset.claimIds.length > 0 ? stillToSign(review.signOffs ?? [], claimReviewSigners(review)) : ['Creative Lead'];
  return roles.map((role) => {
    const found = narrowestHolder(people.filter((p) => p.role === role && p.brandIds.includes(asset.brandId) && !exceptIds.includes(p.id)));
    return { role, stakeholderId: found?.id ?? '', name: found?.name ?? role };
  });
}

/**
 * WF-004. The open reviews, of each asset's current version, that wait on this person:
 * what their Approvals queue lists beside its own approvals.
 */
export function reviewsWaitingOn<A extends Pick<ManagedAsset, 'id' | 'version' | 'brandId' | 'claimIds'>>(
  personId: string,
  reviews: readonly AssetReview[],
  register: readonly A[],
  people: readonly Person[],
): { review: AssetReview; asset: A }[] {
  return reviews.flatMap((review) => {
    const asset = register.find((a) => a.id === review.assetId);
    if (!asset || review.state !== 'In review' || review.version !== asset.version) return [];
    return reviewWaitsOn(review, asset, people).some((p) => p.stakeholderId === personId) ? [{ review, asset }] : [];
  });
}

/** Why this person does not get the approval checklist, or null when it is theirs. */
export function checklistBlock(
  review: AssetReview | undefined,
  asset: Pick<ManagedAsset, 'claimIds'>,
  actor: ReviewActor,
): string | null {
  if (!review || review.state !== 'In review') return 'Nothing on this asset is waiting on a decision.';
  return reviewDecisionBlock(review, asset, actor);
}

/* ------------------------------------------------------------------ */
/* The one status function                                             */
/* ------------------------------------------------------------------ */

export interface RegisterStatus {
  /** The register's word, which /dam shows. */
  stage: AssetStage;
  /** The same stage in the library's words. */
  status: LibraryStatus;
  /** What the asset waits on, for the line under its status. Null when nothing. */
  line: string | null;
  /** Why no new placement may start, or null. */
  hold: string | null;
  /** The review of the current version, when there is one. */
  review?: AssetReview;
}

export interface RegisterContext extends ApprovalSources {
  reviews: readonly AssetReview[];
  today?: string;
  nowMs?: number;
}

const when = (dueAt: string, overdue: boolean): string =>
  `${overdue ? 'overdue since' : 'due'} ${fmtDateShort(dueAt)}`;

/**
 * The status of one asset, for both pages. A review in progress names who it waits
 * on and when it is due. An approved asset with an approval still open on it (legal
 * rework, a renewal) says so and is held from new placements until it is decided.
 */
export function registerStatusOf(
  record: ManagedAsset,
  placed: boolean,
  ctx: RegisterContext,
): RegisterStatus {
  const nowMs = ctx.nowMs ?? DEMO_NOW_MS;
  const stage = assetStage(record, ctx.reviews, ctx.today ?? TODAY);
  const status = libraryStatusOf(stage, placed);
  const review = reviewOfVersion(record, ctx.reviews);

  if (stage === 'In full review' && review) {
    const due = reviewDueAt(review);
    const names = reviewWaitsOn(review, record, ctx.people).map((p) => p.name).join(', then ');
    return {
      stage, status, review,
      line: `In review · awaiting Brand approval · ${names} · ${when(due, Date.parse(due) < nowMs)}`,
      hold: `Blocked: brand approval pending (${review.id})`,
    };
  }
  if (stage === 'Held in intake') {
    return { stage, status, review, line: `Held in intake · missing ${missingAssetMetadata(record).join(', ')}`, hold: null };
  }
  if (stage === 'Sent back' && review) {
    return { stage, status, review, line: `Fixes requested${review.note ? `: ${review.note}` : ''}`, hold: null };
  }
  if (stage === 'Approved') {
    const [pending] = pendingApprovalsOf(record.id, ctx, nowMs);
    if (pending) {
      const kind = pending.legal ? 'legal' : 'brand';
      return {
        stage, status, review,
        line: placed
          ? `In use · re-approval pending (${pending.approverName}, ${when(pending.dueAt, pending.overdue)})`
          : `Awaiting ${pending.legal ? 'Legal' : 'Brand'} · ${pending.approverName} · ${when(pending.dueAt, pending.overdue)}`,
        hold: `Blocked: ${kind} approval pending (${pending.id})`,
      };
    }
  }
  return { stage, status, review, line: null, hold: null };
}

/**
 * GRD-010. Where an asset's approval stands, for the guardrails route column, from the
 * same live reviews and approvals the Approvals queue lists: "In approval: Brand approval,
 * Head of Brand, Meridian, due Nov 1". Null when nothing is waiting on anyone.
 */
export function approvalRouteLine(record: ManagedAsset, ctx: RegisterContext): string | null {
  const nowMs = ctx.nowMs ?? DEMO_NOW_MS;
  const stage = assetStage(record, ctx.reviews, ctx.today ?? TODAY);
  const review = reviewOfVersion(record, ctx.reviews);
  if (stage === 'In full review' && review) {
    const due = reviewDueAt(review);
    const names = reviewWaitsOn(review, record, ctx.people).map((p) => p.name).join(', then ');
    return `In approval: Brand approval, ${names}, ${when(due, Date.parse(due) < nowMs)}`;
  }
  const [pending] = pendingApprovalsOf(record.id, ctx, nowMs);
  if (!pending) return null;
  return `In approval: ${pending.legal ? 'Legal' : 'Brand'} approval, ${pending.approverName}, ${when(pending.dueAt, pending.overdue)}`;
}

/**
 * Why a new placement ("Mark in use") is refused, or null when it may go ahead:
 * only an approved asset, in its rights window, with no approval still open on it.
 */
export function placementRefusal(
  status: Pick<RegisterStatus, 'status' | 'hold'>,
  card: { rightsExpiry?: string },
  today: string = TODAY,
): string | null {
  if (status.status !== 'Approved') return 'Only an approved asset can be placed.';
  return status.hold ?? placementBlock(card, today);
}

/* ------------------------------------------------------------------ */
/* ASSET-002, ASSET-003, ASSET-009 Who moves an asset                   */
/* ------------------------------------------------------------------ */

/**
 * The roles that edit library assets: the DAM manager, the brand owners and the agency
 * designer, plus every structure role with an edit right on assets or asset operations.
 * The Platform Admin reads the library only (XC-020), and so do the VPs and the CMO.
 */
export const ASSET_EDIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>(
  ['Content Manager', 'Brand Manager', 'Agency User'],
  'assets',
  'E',
);

/** Archiving takes an asset out of every channel: the DAM manager or the brand's owner. */
export const ARCHIVE_ROLES: readonly AppRole[] = [DAM_MANAGER_ROLE, TEMPLATE_OWNER_ROLE];

export type LibraryAction = 'Catalog' | 'Submit' | 'Mark in use' | 'Mark expired' | 'Archive';

export interface LibraryActor {
  id: string;
  role: AppRole;
  /** Null holds every brand. */
  brandIds: readonly string[] | null;
  /** Null holds every region. */
  regionIds: readonly string[] | null;
}

export const READ_ONLY_LIBRARY = 'Your role views the asset library only.';
export const OTHER_BRAND_REFUSAL = "Only people who edit assets for this asset's brand can change it.";
export const OTHER_REGION_REFUSAL = 'This asset runs in no market you hold.';
export const ARCHIVE_REFUSAL = "Only the DAM manager or the brand's owner can archive an asset.";

/** Whether the person may run the advisory brand check: anyone who edits or approves assets. */
export const runsBrandCheck = (role: AppRole): boolean => ASSET_EDIT_ROLES.includes(role) || canDecideReview(role);

/**
 * Why this person may not take this action on this asset, or null when they may. The
 * rights come first (a role that edits assets, on a brand it holds, in a market it holds),
 * then what the action needs: archiving is the DAM manager's or the brand owner's, and
 * archiving, expiring or retiring waits while the asset is on legal hold.
 */
export function libraryActionRefusal(
  action: LibraryAction,
  actor: LibraryActor,
  asset: Pick<ManagedAsset, 'brandId' | 'markets'>,
  legalHold: string | null = null,
): string | null {
  if (!ASSET_EDIT_ROLES.includes(actor.role)) return READ_ONLY_LIBRARY;
  if (actor.brandIds !== null && !actor.brandIds.includes(asset.brandId)) return OTHER_BRAND_REFUSAL;
  if (actor.regionIds !== null && asset.markets.length > 0 && !asset.markets.some((m) => actor.regionIds?.includes(m))) {
    return OTHER_REGION_REFUSAL;
  }
  if (action === 'Archive' && !ARCHIVE_ROLES.includes(actor.role)) return ARCHIVE_REFUSAL;
  if ((action === 'Archive' || action === 'Mark expired') && legalHold) return legalHold;
  return null;
}

/** What an archive would break, for the confirm: the live campaigns and the open approvals. */
/** XC-004. What "Mark in use" does: where the asset goes live and who is told. */
export function placementConsequence(liveCampaignNames: readonly string[], toldName: string | null): string {
  const n = liveCampaignNames.length;
  const where = n > 0
    ? `It goes into market on ${n} live campaign${n === 1 ? '' : 's'} (${liveCampaignNames.join(', ')})`
    : 'It goes into market and can be placed on any channel';
  return `${where}, and archiving it later needs a retirement.${toldName ? ` ${toldName} is told.` : ''}`;
}

export function archiveConsequence(input: {
  liveCampaignNames: readonly string[];
  pendingApprovals: number;
}): string {
  const { liveCampaignNames, pendingApprovals } = input;
  const n = liveCampaignNames.length;
  const parts = [
    n > 0 ? `It is in use in ${n} live campaign${n === 1 ? '' : 's'} (${liveCampaignNames.join(', ')})` : '',
    pendingApprovals > 0 ? `has ${pendingApprovals} pending approval${pendingApprovals === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  if (parts.length === 0) return 'No live campaign uses it, so it is archived at once and leaves every channel picker.';
  const sentence = n > 0 ? parts.join(' and ') : `It ${parts[0]}`;
  return n > 0
    ? `${sentence}. Use Retirement instead: archiving starts a retirement that each campaign owner confirms, and the asset stays in place until then.`
    : `${sentence}. It is archived at once and the approval is left with nothing to decide.`;
}

/* ------------------------------------------------------------------ */
/* ASSET-010 Brand tone changes                                        */
/* ------------------------------------------------------------------ */

/** The roles that propose a brand tone change: the brand's Brand Manager, the VP of Brand and the CMO. */
export const TONE_CHANGE_ROLES: readonly AppRole[] = [TEMPLATE_OWNER_ROLE, 'VP of Brand', 'CMO'];

/** ASSET-010. A Brand Manager proposes for the brands they hold; the VP of Brand and the CMO for every brand. */
export function canProposeToneChange(actor: { role: AppRole; brandIds: readonly string[] }, brandId: string): boolean {
  if (!TONE_CHANGE_ROLES.includes(actor.role)) return false;
  return actor.role !== TEMPLATE_OWNER_ROLE || actor.brandIds.includes(brandId);
}

/** "Submit for approval" waits for a tone that differs from the current one. */
export const toneChanged = (current: string | undefined, proposed: string): boolean =>
  proposed.trim().length > 0 && proposed.trim() !== (current ?? '').trim();

/** ASSET-010, XC-NOTIF. The CMO is told a tone change waits on them, and by when. */
export function toneChangeNotice(input: {
  approvalId: string;
  cmoId: string;
  proposerName: string;
  brandName: string;
  dueAt: string;
  at: string;
}): Notification {
  const { approvalId, cmoId, proposerName, brandName, dueAt, at } = input;
  return {
    id: `NTF-TONE-${approvalId}`,
    recipientStakeholderId: cmoId,
    notifKind: 'approval-due',
    subjectEntity: 'Approval',
    subjectId: approvalId,
    message: `${proposerName} proposed a tone change for ${brandName}; your decision is due ${fmtDateShort(dueAt)}.`,
    read: false,
    at,
    createdAt: at,
    updatedAt: at,
  };
}
