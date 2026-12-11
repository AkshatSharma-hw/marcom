/**
 * M9.3 Learning and Knowledge Base: post-launch reviews, stop records and
 * playbooks. This module is the source of truth for reviews. M1.2 intake and
 * M7.1 campaign setup read `learning.reviews` live, so a review submitted here
 * is suggested there straight away.
 *
 * Every rule and acceptance check is a pure function below. The page holds
 * state and calls them.
 *
 * Spec roles do not exist in `AppRole`, so they map to the nearest one:
 *   program owners        CMO, Campaign Manager, Brand Manager
 *   marketing operations  the CMO (the Platform Admin reads, XC-020)
 *   decision owner        whoever M9.2 recorded; writers are the M9.2 roles
 */

import { MASKED_FIELD } from '@/lib/restricted';
import { getPackDB } from '@/data/seed';
import { canSeeBudgetLine } from '@/lib/budgetAccess';
import { TODAY, campaignHealth } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import type { AppRole, Campaign, SeedDB } from '@/data/types';
import { isAgencyRestricted } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { businessModelOf, getEnterpriseDB } from './index';
import { getLoopSeed, type Program, type ProgramDecision, type StopRecord } from './loop';
import { MAX_LESSON_SUGGESTIONS, getPlanningSeed, type PostLaunchReview } from './planning';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, FocusArea } from './types';
import { brandLabel, overlayStakeholders } from '@/data/enterprise/accessUsers';
import { scopeLabelOf } from './scopeLabel';
import { OWN_DECISION_REFUSAL, functionHeadOf, isOwnDecision, narrowestHolder, stepDecisionRefusal, verdictNoteProblem } from './orgApproval';
import { reasonProblem } from '@/lib/decisionConfirm';
import { orgRoleOf } from '@/lib/orgRoles';
import type { Notification } from '@/data/types';

/** Stop records live under `LOOP_COLLECTIONS.stopRecords`; M9.3 owns the writes. */
export const LEARNING_COLLECTIONS = {
  reviews: 'learning.reviews',
  playbooks: 'learning.playbooks',
} as const;

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

/** Report R39: a reviewer may reject a review outright, with a reason. */
export type ReviewStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected';

/** Scenario coverage: B2B learns from wins and losses, B2C from promotions and launches. */
export type LessonSource = 'Win' | 'Loss' | 'Promotion' | 'Launch';

export const TAG_KINDS = ['channel', 'segment', 'stage', 'focusArea', 'brand', 'product', 'persona'] as const;
export type TagKind = (typeof TAG_KINDS)[number];

/** Brand is the review's own `brandId`, so it is not repeated in `ReviewTags`. */
export type ReviewTagKind = Exclude<TagKind, 'brand'>;
export const REVIEW_TAG_KINDS: readonly ReviewTagKind[] = ['channel', 'segment', 'stage', 'focusArea', 'product', 'persona'];

export const TAG_KIND_LABEL: Record<TagKind, string> = {
  channel: 'Channel',
  segment: 'Segment',
  stage: 'Stage',
  focusArea: 'Focus area',
  brand: 'Brand',
  product: 'Product',
  persona: 'Persona',
};

export type ReviewTags = Record<ReviewTagKind, string[]>;

/**
 * Extends M1.2's review so `openAndAttachLesson` keeps working on live records.
 * An empty `brandId` is an enterprise-wide review, shared with every brand. The
 * inherited `focusAreaId` and `channelKind` hold the first tag of that kind;
 * `tags` is what matching reads.
 */
export interface LearningReview extends PostLaunchReview {
  businessUnitId: string;
  regionIds: string[];
  learnedFrom: LessonSource;
  lessons: string[];
  tags: ReviewTags;
  status: ReviewStatus;
  /** Stakeholder id */
  approvedBy?: string;
  /** ISO date */
  approvedOn?: string;
  /** LRN-003. Who wrote and submitted it, and who it waits on: the author's VP or head. */
  submittedBy?: string;
  approverStakeholderId?: string;
  /** LRN-003. Set when the approver sends it back; the author sees the note. */
  changesRequested?: { by: string; note: string; on: string };
  /** Report R39. Set when the approver rejects it, with the reason. */
  rejected?: { by: string; note: string; on: string };
}

export interface PlaybookVersion {
  version: number;
  title: string;
  summary: string;
  steps: string[];
  ownerStakeholderId: string;
  sourceReviewIds: string[];
  /** ISO date */
  savedOn: string;
  /** Stakeholder id */
  savedBy: string;
  changeNote: string;
  /**
   * LRN-004. Absent on a seeded or CMO-saved version, which is approved. A draft waits on
   * `approverStakeholderId` and becomes the current version only once approved.
   */
  status?: PlaybookVersionStatus;
  approverStakeholderId?: string;
  decidedBy?: string;
  /** ISO date */
  decidedOn?: string;
  /** Set when the approver sends the draft back; the drafter sees the note. */
  changesRequested?: { by: string; note: string; on: string };
}

/** LRN-004. A draft waits on its approver; one sent back is with its drafter again. */
export type PlaybookVersionStatus = 'Draft' | 'Changes requested' | 'Approved';

export interface Playbook {
  id: string;
  /** Empty for an enterprise-wide playbook. */
  brandId: string;
  productIds: string[];
  /** Oldest first. The last entry is the current version; older ones never change. */
  versions: PlaybookVersion[];
}

export interface LearningSeed {
  reviews: LearningReview[];
  playbooks: Playbook[];
}

/* ------------------------------------------------------------------ */
/* Roles, access and scope                                             */
/* ------------------------------------------------------------------ */

/** LRN-005: the Performance Marketing Analyst records what a campaign of its brands showed. */
export const PROGRAM_OWNER_ROLES: readonly AppRole[] = ['CMO', 'Campaign Manager', 'Brand Manager', 'Performance Marketing Analyst'];
/** LRN-004, XC-020: marketing operations is the CMO here; the Platform Admin reads the learning base. */
export const MARKETING_OPS_ROLES: readonly AppRole[] = ['CMO'];
/** The roles that can reach M9.2, which sends them here when a close is blocked. */
export const STOP_RECORD_ROLES: readonly AppRole[] = ['CMO', 'Campaign Manager', 'Brand Manager', 'Executive'];

export const ROLE_MAPPING_NOTE =
  'Program owners are the CMO, Campaign Manager and Brand Manager here. Marketing operations is the CMO. The Platform Admin reads.';

export const canWriteReview = (role: AppRole): boolean =>
  PROGRAM_OWNER_ROLES.includes(role) || MARKETING_OPS_ROLES.includes(role);
export const canApproveReview = (role: AppRole): boolean => MARKETING_OPS_ROLES.includes(role);
export const canMaintainPlaybook = (role: AppRole): boolean => MARKETING_OPS_ROLES.includes(role);

/**
 * LRN-004 (Assumption). Who drafts a playbook, or a new version, for the brands they hold:
 * the Head of Brand and the Brand Managers (role Brand Manager), the VP of Brand and the
 * Campaign Manager. The CMO keeps "New playbook" for every brand and saves straight to the
 * current version. Everyone else reads.
 */
export const PLAYBOOK_DRAFT_ROLES: readonly AppRole[] = ['CMO', 'VP of Brand', 'Brand Manager', 'Campaign Manager'];
/** LRN-004. The approvers of a draft: the VP of Brand, and the CMO above it. */
export const PLAYBOOK_APPROVER_ROLES: readonly AppRole[] = ['CMO', 'VP of Brand'];

export const canDraftPlaybookRole = (role: AppRole): boolean => PLAYBOOK_DRAFT_ROLES.includes(role);
export const canApprovePlaybook = (role: AppRole): boolean => PLAYBOOK_APPROVER_ROLES.includes(role);

/**
 * LRN-004. Whether this person may draft a playbook for this brand: one they hold, or an
 * enterprise-wide one (no brand) when they hold every brand.
 */
export function canDraftPlaybook(
  role: AppRole,
  brandId: string,
  heldBrandIds: readonly string[],
  allBrandIds: readonly string[],
): boolean {
  if (!canDraftPlaybookRole(role)) return false;
  if (role === 'CMO') return true;
  if (!brandId) return allBrandIds.length > 0 && allBrandIds.every((id) => heldBrandIds.includes(id));
  return heldBrandIds.includes(brandId);
}

/** LRN-004. The CMO's own save is the current version at once; anyone else's waits on approval. */
export const playbookNeedsApproval = (role: AppRole): boolean => role !== 'CMO';

/**
 * LRN-004. Who approves a playbook draft: the VP of Brand, or the CMO for a draft by the VP
 * of Brand or an enterprise-wide playbook. Never the drafter. Undefined where nobody holds it.
 */
export function playbookApproverFor<T extends { id: string; role: string }>(
  author: T,
  brandId: string,
  people: readonly T[],
): T | undefined {
  const holder = (role: string) => people.find((p) => p.role === role && p.id !== author.id);
  if (author.role === 'CMO') return undefined;
  if (author.role === 'VP of Brand' || !brandId) return holder('CMO');
  return holder('VP of Brand') ?? holder('CMO');
}
export const canWriteStopRecord = (role: AppRole): boolean => STOP_RECORD_ROLES.includes(role);

interface ReviewPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

/** Whether `wide` holds every brand `narrow` does and more: the Head of Brand over a one-brand Brand Manager. */
const holdsWider = (wide: ReviewPerson, narrow: ReviewPerson): boolean =>
  wide.brandIds.length > narrow.brandIds.length && narrow.brandIds.every((b) => wide.brandIds.includes(b));

/**
 * LRN-003, LRN-005, WF-002 step 13. Who approves a review: the author's VP or head. A
 * one-brand Brand Manager goes to the Head of Brand, the Head of Brand to the VP of Brand,
 * a structure role to the VP of its function (the Performance Marketing Analyst to the VP
 * of Digital Marketing), the Campaign Manager and the VPs to the CMO, and the CMO to the
 * Chief Executive. Never the author. Undefined where nobody holds the role.
 */
export function reviewApproverFor<T extends ReviewPerson>(author: T, people: readonly T[]): T | undefined {
  const holder = (role: string) => people.find((p) => p.role === role && p.id !== author.id);
  if (author.role === 'Brand Manager') {
    const head = narrowestHolder(people.filter((p) => p.role === author.role && p.id !== author.id && holdsWider(p, author)));
    return head ?? holder('VP of Brand') ?? holder('CMO');
  }
  if (author.role === 'CMO') return holder('Executive');
  const head = functionHeadOf(author.role);
  return (head && head !== author.role ? holder(head) : undefined) ?? holder('CMO');
}

/**
 * LRN-003. Who a review may be filed under: the author, and the people who answer to the
 * author on the author's brands. Never someone above the author.
 */
export function reviewOwnerOptions<T extends ReviewPerson>(author: T, people: readonly T[]): T[] {
  const below = (p: T): boolean => {
    if (p.id === author.id) return false;
    if (p.role === author.role) return holdsWider(author, p);
    for (let role = orgRoleOf(p.role)?.reportsTo ?? undefined; role; role = orgRoleOf(role)?.reportsTo ?? undefined) {
      if (role === author.role) return p.brandIds.some((b) => author.brandIds.includes(b));
    }
    return false;
  };
  return [author, ...people.filter(below)];
}

/**
 * LRN-006. Who may file a review for every brand: the CMO, and the Head of Brand (a Brand
 * Manager holding every brand another Brand Manager holds, and more). Everyone else picks a brand.
 */
export function canShareEnterpriseWide<T extends ReviewPerson>(person: T, people: readonly T[]): boolean {
  if (person.role === 'CMO') return true;
  if (person.role !== 'Brand Manager') return false;
  return people.some((p) => p.id !== person.id && p.role === person.role && holdsWider(person, p));
}

/** LRN-003. "Submitted · waiting on VP of Brand, Meridian". */
export function reviewStatusLine(review: Pick<LearningReview, 'status' | 'approverStakeholderId'>, personName: (id: string) => string): string {
  if (review.status !== 'Submitted') return review.status;
  return review.approverStakeholderId ? `Submitted · waiting on ${personName(review.approverStakeholderId)}` : 'Submitted · waiting on marketing operations';
}

/** LRN-003. Ids of the review notices; NotificationPopover routes on them. */
export const REVIEW_ASK_PREFIX = 'NTF-LRN-ASK-';
export const REVIEW_DECISION_PREFIX = 'NTF-LRN-DEC-';

const reviewBell = (id: string, recipient: string, kind: Notification['notifKind'], reviewId: string, message: string, at: string): Notification => ({
  id, recipientStakeholderId: recipient, notifKind: kind, subjectEntity: 'Approval', subjectId: reviewId, message, read: false, at, createdAt: at, updatedAt: at,
});

/** WF-002 step 12. "PLR-030 <title> from Head of Brand, Meridian is waiting on your approval." */
export function reviewSubmittedNotice(review: Pick<LearningReview, 'id' | 'title' | 'approverStakeholderId'>, authorName: string, at: string): Notification | null {
  if (!review.approverStakeholderId) return null;
  return reviewBell(`${REVIEW_ASK_PREFIX}${review.id}-${review.approverStakeholderId}`, review.approverStakeholderId, 'approval-due', review.id,
    `${review.id} ${review.title} from ${authorName} is waiting on your approval.`, at);
}

/**
 * WF-002 step 13. "Your review PLR-030 was approved by VP of Brand, Meridian and is now in
 * the learning base." or "Your review PLR-030 needs changes from VP of Brand, Meridian: <note>."
 */
export function reviewDecidedNotice(
  review: Pick<LearningReview, 'id' | 'submittedBy' | 'ownerStakeholderId'>,
  decision: 'Approved' | 'Changes requested' | 'Rejected',
  decider: { id: string; name: string },
  note: string,
  at: string,
): Notification | null {
  const author = review.submittedBy || review.ownerStakeholderId;
  if (!author || author === decider.id) return null;
  const message = decision === 'Approved'
    ? `Your review ${review.id} was approved by ${decider.name} and is now in the learning base.`
    : decision === 'Rejected'
      ? `Your review ${review.id} was rejected by ${decider.name}: ${note.trim().replace(/[.!?]$/, '')}.`
      : `Your review ${review.id} needs changes from ${decider.name}: ${note.trim().replace(/[.!?]$/, '')}.`;
  return reviewBell(`${REVIEW_DECISION_PREFIX}${review.id}-${decision === 'Approved' ? 'approved' : decision === 'Rejected' ? 'rejected' : 'changes'}-${author}-${at}`, author, 'assignment', review.id, message, at);
}

/** An approved review may back a playbook, so it stops changing. */
export const canEditReview = (review: LearningReview, role: AppRole): boolean =>
  canWriteReview(role) && review.status !== 'Approved';
/** Only a draft: nothing can link to one, since drafts are never suggested or built on. */
export const canDeleteReview = (review: LearningReview, role: AppRole): boolean =>
  canWriteReview(role) && review.status === 'Draft';

export interface LearningAccess {
  /** True for a role limited to its assigned brands. */
  restricted: boolean;
  /** The stakeholder's assigned brands (FR-X4.03). Only read when restricted. */
  brandIds: readonly string[];
  budgetVisible: boolean;
}

/** XC-019: the one word for a masked field. */
export const MASKED_LABEL = MASKED_FIELD;

export function learningAccess(db: Pick<SeedDB, 'stakeholders'>, role: AppRole): LearningAccess {
  const restricted = isAgencyRestricted(role);
  const brandIds = restricted ? (db.stakeholders.find((s) => s.role === role)?.brandIds ?? []) : [];
  return { restricted, brandIds, budgetVisible: canSeeBudgetLine(role) };
}

/**
 * A restricted role sees its assigned brands plus enterprise-wide records,
 * which are shared with every brand. With no assignment it sees nothing, the
 * same fail-closed rule as `agencyScopeForRole`.
 */
export function canSeeBrand(access: LearningAccess, brandId: string): boolean {
  if (!access.restricted) return true;
  if (access.brandIds.length === 0) return false;
  return !brandId || access.brandIds.includes(brandId);
}

/** What an export or a cell may show. The masked value never leaves this function. */
export function maskedBudget(value: number, access: LearningAccess): number | string {
  return access.budgetVisible ? value : MASKED_LABEL;
}

export interface LearningScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** XC-003: the shared scope line. */
export function learningScopeLabel(scope: LearningScope, db: Pick<SeedDB, 'brands' | 'businessUnits' | 'regions'>): string {
  return scopeLabelOf(scope, db);
}

/** A review with no brand, unit or region is shared, so it shows under every scope. */
export function reviewInScope(review: LearningReview, scope: LearningScope): boolean {
  if (scope.brandId && review.brandId && review.brandId !== scope.brandId) return false;
  if (scope.businessUnitId && review.businessUnitId && review.businessUnitId !== scope.businessUnitId) return false;
  if (scope.regionId && review.regionIds.length > 0 && !review.regionIds.includes(scope.regionId)) return false;
  return true;
}

export function visibleReviews(
  reviews: readonly LearningReview[],
  access: LearningAccess,
  scope: LearningScope,
): LearningReview[] {
  return reviews.filter((r) => canSeeBrand(access, r.brandId) && reviewInScope(r, scope));
}

export function programInScope(
  program: Program,
  scope: LearningScope,
  campaigns: readonly Pick<Campaign, 'id' | 'regionIds'>[],
): boolean {
  if (scope.brandId && program.brandId !== scope.brandId) return false;
  if (scope.businessUnitId && program.businessUnitId !== scope.businessUnitId) return false;
  if (!scope.regionId) return true;
  const regions = campaigns.filter((c) => program.campaignIds.includes(c.id)).flatMap((c) => c.regionIds);
  return regions.length === 0 || regions.includes(scope.regionId);
}

export function visiblePrograms(
  programs: readonly Program[],
  access: LearningAccess,
  scope: LearningScope,
  campaigns: readonly Pick<Campaign, 'id' | 'regionIds'>[],
): Program[] {
  return programs.filter((p) => canSeeBrand(access, p.brandId) && programInScope(p, scope, campaigns));
}

export function visiblePlaybooks(
  playbooks: readonly Playbook[],
  access: LearningAccess,
  scope: LearningScope,
): Playbook[] {
  return playbooks.filter(
    (p) => canSeeBrand(access, p.brandId) && (!scope.brandId || !p.brandId || p.brandId === scope.brandId),
  );
}

/* ------------------------------------------------------------------ */
/* Tags                                                                */
/* ------------------------------------------------------------------ */

export interface TagOption {
  ref: string;
  kind: TagKind;
  id: string;
  label: string;
}

export const tagRef = (kind: TagKind, id: string): string => `${kind}:${id}`;
export const emptyTags = (): ReviewTags => ({ channel: [], segment: [], stage: [], focusArea: [], product: [], persona: [] });

/** Every tag a review can carry on this pack. `focusAreas` is live, since M1.1 can add one. */
export function tagOptions(
  db: Pick<SeedDB, 'brands' | 'segments' | 'lifecycleStages' | 'customerPersonas'>,
  edb: Pick<EnterpriseDB, 'channelProfiles' | 'products'>,
  focusAreas: readonly FocusArea[],
): TagOption[] {
  const option = (kind: TagKind, id: string, label: string): TagOption => ({ ref: tagRef(kind, id), kind, id, label });
  return [
    ...edb.channelProfiles.map((c) => option('channel', c.kind, c.name)),
    ...db.segments.map((s) => option('segment', s.id, s.name)),
    ...db.lifecycleStages.map((s) => option('stage', s.id, s.name)),
    ...focusAreas.map((f) => option('focusArea', f.id, f.name)),
    ...db.brands.map((b) => option('brand', b.id, b.name)),
    ...edb.products.map((p) => option('product', p.id, p.name)),
    ...db.customerPersonas.map((p) => option('persona', p.id, p.name)),
  ];
}

export function reviewTagRefs(review: Pick<LearningReview, 'brandId' | 'tags'>): string[] {
  return [
    ...(review.brandId ? [tagRef('brand', review.brandId)] : []),
    ...REVIEW_TAG_KINDS.flatMap((kind) => review.tags[kind].map((id) => tagRef(kind, id))),
  ];
}

export const reviewHasTag = (review: LearningReview, ref: string): boolean => reviewTagRefs(review).includes(ref);

/** What the "one tag" check counts. Brand is excluded: it arrives from scope, not by choice. */
export const tagCount = (tags: ReviewTags): number =>
  REVIEW_TAG_KINDS.reduce((total, kind) => total + tags[kind].length, 0);

/** The tags present on these reviews, with how many carry each. */
export function tagFacets(
  reviews: readonly LearningReview[],
  options: readonly TagOption[],
): (TagOption & { count: number })[] {
  const counts = new Map<string, number>();
  for (const review of reviews) {
    for (const ref of reviewTagRefs(review)) counts.set(ref, (counts.get(ref) ?? 0) + 1);
  }
  return options.flatMap((o) => {
    const count = counts.get(o.ref);
    return count ? [{ ...o, count }] : [];
  });
}

/* ------------------------------------------------------------------ */
/* FR-9.3.01 Review form                                               */
/* ------------------------------------------------------------------ */

export interface ReviewDraft {
  id?: string;
  title: string;
  campaignId: string;
  brandId: string;
  ownerStakeholderId: string;
  learnedFrom: LessonSource;
  whatWorked: string;
  whatSlipped: string;
  whatToChange: string;
  lessons: string[];
  tags: ReviewTags;
  /** Kept when a submitted review is edited, so a correction does not re-date it. */
  completedOn?: string;
}

export type ReviewField = 'title' | 'campaignId' | 'ownerStakeholderId' | 'whatWorked' | 'whatSlipped' | 'whatToChange' | 'lessons' | 'tags';

/**
 * LRN-002 (decided). A post-launch review looks back on a campaign that has run, so it may
 * not link to one still live: "Sparkle Dish Multi-buy Season — India is live. A post-launch
 * review links to a campaign once it has ended." Null when the link is allowed.
 */
export function liveCampaignRefusal(campaign: Pick<Campaign, 'name' | 'status'> | undefined): string | null {
  return campaign?.status === 'Live' ? `${campaign.name} is live. A post-launch review links to a campaign once it has ended.` : null;
}
export type ReviewErrors = Partial<Record<ReviewField, string>>;

const LESSON_SOURCES: Record<BusinessModel, LessonSource[]> = {
  B2B: ['Win', 'Loss'],
  B2C: ['Promotion', 'Launch'],
  mixed: ['Win', 'Loss', 'Promotion', 'Launch'],
};

/** No brand means an enterprise-wide review, which can draw on any source. */
export function lessonSourcesFor(brandId: string, edb: EnterpriseDB = getEnterpriseDB()): LessonSource[] {
  return LESSON_SOURCES[brandId ? businessModelOf(brandId, edb) : 'mixed'];
}

export function emptyReviewDraft(brandId: string, ownerStakeholderId: string, edb?: EnterpriseDB): ReviewDraft {
  return {
    title: '',
    campaignId: '',
    brandId,
    ownerStakeholderId,
    learnedFrom: lessonSourcesFor(brandId, edb)[0],
    whatWorked: '',
    whatSlipped: '',
    whatToChange: '',
    lessons: [''],
    tags: emptyTags(),
  };
}

export function draftFromReview(review: LearningReview): ReviewDraft {
  const { id, title, campaignId, brandId, ownerStakeholderId, learnedFrom, whatWorked, whatSlipped, whatToChange, completedOn } = review;
  return {
    id, title, campaignId, brandId, ownerStakeholderId, learnedFrom, whatWorked, whatSlipped, whatToChange, completedOn,
    lessons: review.lessons.length > 0 ? [...review.lessons] : [''],
    tags: { ...emptyTags(), ...review.tags },
  };
}

export const cleanLessons = (lessons: readonly string[]): string[] =>
  lessons.map((lesson) => lesson.trim()).filter((lesson) => lesson !== '');

/** A draft only needs a name; everything else can wait. */
export function validateReviewDraft(draft: ReviewDraft): ReviewErrors {
  return draft.title.trim() === '' ? { title: 'Give the review a title.' } : {};
}

/** FR-9.3.01: no submission without at least one lesson and one tag. */
export function validateReviewSubmission(draft: ReviewDraft): ReviewErrors {
  const errors: ReviewErrors = { ...validateReviewDraft(draft) };
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose who owns this review.';
  if (draft.whatWorked.trim() === '') errors.whatWorked = 'Say what worked.';
  if (draft.whatSlipped.trim() === '') errors.whatSlipped = 'Say what slipped.';
  if (draft.whatToChange.trim() === '') errors.whatToChange = 'Say what to change.';
  if (cleanLessons(draft.lessons).length === 0) errors.lessons = 'Add at least one lesson.';
  if (tagCount(draft.tags) === 0) {
    errors.tags = 'Add at least one tag: channel, segment, stage, focus area, product or persona.';
  }
  return errors;
}

export type ReviewWrite =
  | { ok: true; record: Omit<LearningReview, 'id'> }
  | { ok: false; errors: ReviewErrors };

/** The only way a review record is built, so the checks cannot be skipped. */
export function buildReview(
  draft: ReviewDraft,
  status: 'Draft' | 'Submitted',
  campaigns: readonly Campaign[],
  today: string = TODAY,
): ReviewWrite {
  const errors = status === 'Submitted' ? validateReviewSubmission(draft) : validateReviewDraft(draft);
  const campaign = campaigns.find((c) => c.id === draft.campaignId);
  const live = liveCampaignRefusal(campaign);
  if (live) errors.campaignId = live;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      title: draft.title.trim(),
      focusAreaId: draft.tags.focusArea[0] ?? '',
      channelKind: draft.tags.channel[0] ?? '',
      brandId: campaign?.brandId ?? draft.brandId,
      campaignId: campaign?.id ?? '',
      businessUnitId: campaign?.businessUnitId ?? '',
      regionIds: campaign?.regionIds ?? [],
      ownerStakeholderId: draft.ownerStakeholderId,
      completedOn: status === 'Submitted' ? draft.completedOn || today : '',
      learnedFrom: draft.learnedFrom,
      whatWorked: draft.whatWorked.trim(),
      whatSlipped: draft.whatSlipped.trim(),
      whatToChange: draft.whatToChange.trim(),
      lessons: cleanLessons(draft.lessons),
      tags: draft.tags,
      status,
    },
  };
}

export type ReviewApproval =
  | { ok: true; patch: Pick<LearningReview, 'status' | 'approvedBy' | 'approvedOn'> }
  | { ok: false; error: string };

/**
 * LRN-003. Why this person cannot decide this review, or null. A routed review waits on
 * its approver alone; a seeded one with no route still waits on marketing operations.
 */
export function reviewDecisionBlock(
  review: Pick<LearningReview, 'status' | 'approverStakeholderId' | 'submittedBy' | 'ownerStakeholderId'>,
  role: AppRole,
  actorId: string,
): string | null {
  if (review.status !== 'Submitted') return 'Only a submitted review can be approved.';
  /* Report R38: neither its author nor its owner decides a review, the CMO included. */
  if (isOwnDecision(actorId, review.submittedBy, review.ownerStakeholderId)) return OWN_DECISION_REFUSAL;
  if (review.approverStakeholderId) return actorId === review.approverStakeholderId ? null : 'This review waits on its routed approver.';
  return canApproveReview(role) ? null : 'Only marketing operations can approve a review.';
}

export function approveReview(
  review: LearningReview,
  role: AppRole,
  approverId: string,
  today: string = TODAY,
): ReviewApproval {
  const blocked = reviewDecisionBlock(review, role, approverId);
  if (blocked) return { ok: false, error: blocked };
  return { ok: true, patch: { status: 'Approved', approvedBy: approverId, approvedOn: today } };
}

export type ReviewReturn =
  | { ok: true; patch: Pick<LearningReview, 'status' | 'changesRequested'> }
  | { ok: false; error: string };

/** LRN-003. The approver sends a review back to its author with a note; it is a draft again. */
export function requestReviewChanges(
  review: LearningReview,
  role: AppRole,
  actorId: string,
  note: string,
  today: string = TODAY,
): ReviewReturn {
  const blocked = reviewDecisionBlock(review, role, actorId);
  if (blocked) return { ok: false, error: blocked === 'Only a submitted review can be approved.' ? 'Only a submitted review can be sent back.' : blocked };
  if (!note.trim()) return { ok: false, error: 'Say what needs to change.' };
  return { ok: true, patch: { status: 'Draft', changesRequested: { by: actorId, note: note.trim(), on: today } } };
}

/** Report R39. The approver rejects a review outright, with a reason; it leaves the queue. */
export function rejectReview(
  review: LearningReview,
  role: AppRole,
  actorId: string,
  note: string,
  today: string = TODAY,
): { ok: true; patch: Pick<LearningReview, 'status' | 'rejected'> } | { ok: false; error: string } {
  const blocked = reviewDecisionBlock(review, role, actorId);
  if (blocked) return { ok: false, error: blocked === 'Only a submitted review can be approved.' ? 'Only a submitted review can be rejected.' : blocked };
  const problem = verdictNoteProblem('Rejected', note);
  if (problem) return { ok: false, error: problem };
  return { ok: true, patch: { status: 'Rejected', rejected: { by: actorId, note: note.trim(), on: today } } };
}

/* ------------------------------------------------------------------ */
/* FR-9.3.02 Search and suggestions                                    */
/* ------------------------------------------------------------------ */

export interface ReviewFilters {
  query: string;
  status: string;
  learnedFrom: string;
  /** Every one of these must be on the review. */
  tags: readonly string[];
}

export interface ReviewLookup {
  options: readonly TagOption[];
  db: Pick<SeedDB, 'campaigns' | 'stakeholders'>;
}

/** Every word a review can be found by: its text, its tags' names and ids, its links. */
export function reviewSearchText(review: LearningReview, lookup: ReviewLookup): string {
  const carried = new Set(reviewTagRefs(review));
  const tags = lookup.options.filter((o) => carried.has(o.ref)).flatMap((o) => [o.label, o.id]);
  return [
    review.id,
    review.title,
    review.whatWorked,
    review.whatSlipped,
    review.whatToChange,
    ...review.lessons,
    review.learnedFrom,
    review.status,
    review.brandId ? '' : 'enterprise-wide',
    lookup.db.campaigns.find((c) => c.id === review.campaignId)?.name ?? '',
    lookup.db.stakeholders.find((s) => s.id === review.ownerStakeholderId)?.name ?? '',
    ...tags,
    /* A tag with no option yet, such as a focus area removed in M1.1, stays findable. */
    ...reviewTagRefs(review).map((ref) => ref.slice(ref.indexOf(':') + 1)),
  ]
    .join(' ')
    .toLowerCase();
}

/** Every word of the query must appear, in any order. */
export function matchesQuery(text: string, query: string): boolean {
  const lower = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => lower.includes(word));
}

export function searchReviews(
  reviews: readonly LearningReview[],
  filters: ReviewFilters,
  lookup: ReviewLookup,
): LearningReview[] {
  return reviews.filter(
    (r) =>
      (!filters.status || r.status === filters.status) &&
      (!filters.learnedFrom || r.learnedFrom === filters.learnedFrom) &&
      filters.tags.every((ref) => reviewHasTag(r, ref)) &&
      matchesQuery(reviewSearchText(r, lookup), filters.query),
  );
}

/**
 * LRN-003. Only an approved review is published: a draft is unfinished and a submitted one
 * not yet agreed, so both are searchable here but never suggested in intake or campaign setup.
 */
export const isPublished = (review: Pick<LearningReview, 'status'>): boolean => review.status === 'Approved';

export const newestFirst = (a: LearningReview, b: LearningReview): number =>
  b.completedOn.localeCompare(a.completedOn, DEFAULT_LOCALE) || a.id.localeCompare(b.id, DEFAULT_LOCALE);

/** FR-1.2.06: up to five published reviews tagged with both the focus area and the channel. */
export function suggestForIntake(
  reviews: readonly LearningReview[],
  focusAreaId: string,
  channelKind: string,
): LearningReview[] {
  if (!focusAreaId || !channelKind) return [];
  return reviews
    .filter((r) => isPublished(r) && r.tags.focusArea.includes(focusAreaId) && r.tags.channel.includes(channelKind))
    .sort(newestFirst)
    .slice(0, MAX_LESSON_SUGGESTIONS);
}

export interface CampaignSetup {
  brandId?: string;
  channelKind?: string;
  focusAreaId?: string;
}

/**
 * FR-9.3.02 in campaign setup. The brand narrows the list and enterprise-wide
 * reviews always pass it; a channel or focus area, where the draft has one, must
 * then match. The closest matches lead.
 */
export function suggestForCampaign(reviews: readonly LearningReview[], setup: CampaignSetup): LearningReview[] {
  const { brandId, channelKind, focusAreaId } = setup;
  if (!brandId && !channelKind && !focusAreaId) return [];
  const channelHit = (r: LearningReview): boolean => !!channelKind && r.tags.channel.includes(channelKind);
  const focusHit = (r: LearningReview): boolean => !!focusAreaId && r.tags.focusArea.includes(focusAreaId);
  const closeness = (r: LearningReview): number =>
    (r.brandId === brandId ? 1 : 0) + (channelHit(r) ? 1 : 0) + (focusHit(r) ? 1 : 0);
  return reviews
    .filter((r) => isPublished(r))
    .filter((r) => !brandId || !r.brandId || r.brandId === brandId)
    .filter((r) => (!channelKind && !focusAreaId) || channelHit(r) || focusHit(r))
    .sort((a, b) => closeness(b) - closeness(a) || newestFirst(a, b))
    .slice(0, MAX_LESSON_SUGGESTIONS);
}

/* ------------------------------------------------------------------ */
/* FR-9.3.03 Stop records                                              */
/* ------------------------------------------------------------------ */

export interface StopContext {
  programs: readonly Program[];
  decisions: readonly ProgramDecision[];
  stopRecords: readonly StopRecord[];
}

const stopDecisionsFor = (programId: string, decisions: readonly ProgramDecision[]): ProgramDecision[] =>
  decisions.filter((d) => d.programId === programId && d.decision === 'Stop');

const sequenceOf = (id: string): number => Number(id.replace(/\D/g, ''));

/** Whether a later decision on the program replaced this one, as M9.2 reads it. */
function isSuperseded(decision: ProgramDecision, decisions: readonly ProgramDecision[]): boolean {
  return decisions.some(
    (d) =>
      d.programId === decision.programId &&
      (d.decidedOn > decision.decidedOn ||
        (d.decidedOn === decision.decidedOn && sequenceOf(d.id) > sequenceOf(decision.id))),
  );
}

/**
 * FR-9.3.03: Stop decisions that still stand and have no record yet. Each one
 * holds its program open, and M9.2's `closeBlockers` refuses the close.
 */
export function decisionsAwaitingRecord(
  decisions: readonly ProgramDecision[],
  stopRecords: readonly StopRecord[],
): ProgramDecision[] {
  return decisions.filter(
    (d) => d.decision === 'Stop' && !stopRecords.some((r) => r.decisionId === d.id) && !isSuperseded(d, decisions),
  );
}

export interface StopDraft {
  id?: string;
  programId: string;
  decisionId: string;
  reason: string;
  evidence: string;
  decisionOwnerStakeholderId: string;
  /** Raw input, so an unreadable amount is a field error and not a NaN. */
  budgetText: string;
  /** ISO date */
  recordedOn: string;
}

export type StopField = 'decisionId' | 'reason' | 'evidence' | 'decisionOwnerStakeholderId' | 'budgetText';
export type StopErrors = Partial<Record<StopField, string>>;

/** The prefill: what the program's budget has not yet committed. */
export function unspentBudget(program: Program, db: SeedDB): number {
  const committed = program.campaignIds.reduce((total, id) => {
    const campaign = db.campaigns.find((c) => c.id === id);
    return total + (campaign ? (campaignHealth(db, id)?.budgetBurn ?? 0) * campaign.budgetAllocation : 0);
  }, 0);
  return Math.max(0, Math.round(program.budget - committed));
}

export function stopDraftFor(decision: ProgramDecision, program: Program, db: SeedDB, today: string = TODAY): StopDraft {
  return {
    programId: program.id,
    decisionId: decision.id,
    reason: decision.reason,
    evidence: decision.evidenceLink,
    decisionOwnerStakeholderId: decision.ownerStakeholderId,
    budgetText: String(unspentBudget(program, db)),
    recordedOn: today,
  };
}

export function draftFromStopRecord(record: StopRecord): StopDraft {
  const { budgetReleased, ...fields } = record;
  return { ...fields, budgetText: String(budgetReleased) };
}

export type StopOpening =
  | { kind: 'new'; draft: StopDraft; program: Program; decision: ProgramDecision }
  | { kind: 'existing'; record: StopRecord; program: Program }
  | { kind: 'refused'; error: string };

/** What `?program=<id>` opens. Only a program with a Stop decision can have a record. */
export function openStopForm(programId: string, context: StopContext, db: SeedDB, today: string = TODAY): StopOpening {
  const program = context.programs.find((p) => p.id === programId);
  if (!program) return { kind: 'refused', error: `No program has the id ${programId}.` };
  const stops = stopDecisionsFor(programId, context.decisions);
  if (stops.length === 0) {
    return { kind: 'refused', error: `${program.name} has no Stop decision, so it cannot have a stop record.` };
  }
  const [pending] = decisionsAwaitingRecord(stops, context.stopRecords);
  if (pending) return { kind: 'new', draft: stopDraftFor(pending, program, db, today), program, decision: pending };
  const record = context.stopRecords.find((r) => stops.some((d) => d.id === r.decisionId)) as StopRecord;
  return { kind: 'existing', record, program };
}

export interface StopLinkOutcome {
  /** The form to open, prefilled. */
  draft?: StopDraft;
  /** Why it did not open. */
  notice?: string;
}

/** The deep link for this viewer: the form when they may use it, a reason when not. */
export function stopLinkOutcome(
  programId: string,
  context: StopContext,
  db: SeedDB,
  access: LearningAccess,
  role: AppRole,
  today: string = TODAY,
): StopLinkOutcome {
  const known = context.programs.find((p) => p.id === programId);
  if (known && !canSeeBrand(access, known.brandId)) return { notice: 'This program is outside your assigned brands.' };
  const opening = openStopForm(programId, context, db, today);
  if (opening.kind === 'refused') return { notice: opening.error };
  if (!canWriteStopRecord(role)) {
    return { notice: 'Your role can read stop records but not write them. The roles that run program reviews write them.' };
  }
  if (opening.kind === 'new') return { draft: opening.draft };
  return canEditStopRecord(opening.program, role)
    ? { draft: draftFromStopRecord(opening.record) }
    : { notice: `${opening.program.name} is closed, so stop record ${opening.record.id} can no longer change.` };
}

export function validateStopDraft(draft: StopDraft, context: StopContext): StopErrors {
  const errors: StopErrors = {};
  const decision = context.decisions.find((d) => d.id === draft.decisionId);
  const program = context.programs.find((p) => p.id === draft.programId);
  if (!decision || decision.decision !== 'Stop' || decision.programId !== draft.programId) {
    errors.decisionId = 'A stop record must belong to a Stop decision on this program.';
  } else if (context.stopRecords.some((r) => r.decisionId === draft.decisionId && r.id !== draft.id)) {
    errors.decisionId = 'This Stop decision already has a stop record.';
  }
  if (draft.reason.trim() === '') errors.reason = 'State the reason.';
  if (draft.evidence.trim() === '') errors.evidence = 'Link or describe the evidence.';
  if (!draft.decisionOwnerStakeholderId) errors.decisionOwnerStakeholderId = 'Choose the decision owner.';
  const amount = draft.budgetText.trim() === '' ? Number.NaN : Number(draft.budgetText);
  if (!Number.isFinite(amount) || amount < 0) {
    errors.budgetText = 'Enter the budget released as a number of 0 or more.';
  } else if (program && amount > program.budget) {
    errors.budgetText = 'The budget released cannot be more than the program budget.';
  }
  return errors;
}

export type StopWrite =
  | { ok: true; record: Omit<StopRecord, 'id'> }
  | { ok: false; errors: StopErrors };

export function buildStopRecord(draft: StopDraft, context: StopContext): StopWrite {
  const errors = validateStopDraft(draft, context);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      programId: draft.programId,
      decisionId: draft.decisionId,
      reason: draft.reason.trim(),
      evidence: draft.evidence.trim(),
      decisionOwnerStakeholderId: draft.decisionOwnerStakeholderId,
      budgetReleased: Number(draft.budgetText),
      recordedOn: draft.recordedOn,
    },
  };
}

/** Closing rests on the record, and M9.2's pool reads its amount, so closed means fixed. */
export const canEditStopRecord = (program: Program | undefined, role: AppRole): boolean =>
  canWriteStopRecord(role) && program?.status !== 'Closed';

/* ------------------------------------------------------------------ */
/* FR-9.3.04 Playbooks                                                 */
/* ------------------------------------------------------------------ */

const isApproved = (v: PlaybookVersion): boolean => (v.status ?? 'Approved') === 'Approved';

/**
 * The current version: the newest approved one (LRN-004: a draft is not current until
 * approved). A playbook still in its first draft reads that draft.
 */
export const currentVersion = (playbook: Playbook): PlaybookVersion =>
  [...playbook.versions].reverse().find(isApproved) ?? playbook.versions[playbook.versions.length - 1];

/** LRN-004. The draft after the current version, waiting on approval or sent back, if any. */
export const pendingVersion = (playbook: Playbook): PlaybookVersion | undefined => {
  const last = playbook.versions[playbook.versions.length - 1];
  return last && !isApproved(last) ? last : undefined;
};

/** LRN-004. A playbook with no approved version yet is not in use. */
export const isDraftPlaybook = (playbook: Playbook): boolean => !playbook.versions.some(isApproved);

/** LRN-004. "Draft · waiting on VP of Brand, Meridian", "Changes requested", "Review due" or "Current". */
export function playbookStateOf(playbook: Playbook, today: string = TODAY): 'Awaiting approval' | 'Changes requested' | 'Review due' | 'Current' {
  const pending = pendingVersion(playbook);
  if (pending?.status === 'Draft') return 'Awaiting approval';
  if (pending?.status === 'Changes requested') return 'Changes requested';
  return playbookNeedsReview(playbook, today) ? 'Review due' : 'Current';
}

/** LRN-004. "Version 2 draft by Brand Manager, Home Care · waiting on VP of Brand, Meridian". */
export function playbookWaitingLine(version: PlaybookVersion, personName: (id: string) => string): string {
  const by = `Version ${version.version} draft by ${personName(version.savedBy)}`;
  if (version.status === 'Changes requested' && version.changesRequested) {
    return `${by} · changes requested by ${personName(version.changesRequested.by)}: ${version.changesRequested.note}`;
  }
  return version.approverStakeholderId ? `${by} · waiting on ${personName(version.approverStakeholderId)}` : by;
}

/** The same date one year back. ISO dates compare as strings, so no clock is needed. */
const twelveMonthsBefore = (today: string): string => `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;

/** FR-9.3.04: more than 12 months since the current version. Exactly 12 is not yet due. */
export function playbookNeedsReview(playbook: Playbook, today: string = TODAY): boolean {
  return currentVersion(playbook).savedOn < twelveMonthsBefore(today);
}

export interface PlaybookDraft {
  id?: string;
  title: string;
  summary: string;
  brandId: string;
  ownerStakeholderId: string;
  sourceReviewIds: string[];
  /** One step per line. */
  stepsText: string;
  changeNote: string;
}

export type PlaybookField = 'title' | 'summary' | 'ownerStakeholderId' | 'sourceReviewIds' | 'stepsText' | 'changeNote';
export type PlaybookErrors = Partial<Record<PlaybookField, string>>;

export function emptyPlaybookDraft(brandId: string, ownerStakeholderId: string): PlaybookDraft {
  return { title: '', summary: '', brandId, ownerStakeholderId, sourceReviewIds: [], stepsText: '', changeNote: '' };
}

export function draftFromPlaybook(playbook: Playbook): PlaybookDraft {
  /* LRN-004: a draft still open is revised from its own words. */
  const { title, summary, ownerStakeholderId, sourceReviewIds, steps } = pendingVersion(playbook) ?? currentVersion(playbook);
  return {
    id: playbook.id,
    title,
    summary,
    brandId: playbook.brandId,
    ownerStakeholderId,
    sourceReviewIds: [...sourceReviewIds],
    stepsText: steps.join('\n'),
    changeNote: '',
  };
}

const parseSteps = (text: string): string[] => cleanLessons(text.split('\n'));

/** The reviews a playbook for this brand may draw on. */
export function playbookSources(reviews: readonly LearningReview[], brandId: string): LearningReview[] {
  return reviews
    .filter((r) => r.status === 'Approved' && (!brandId || !r.brandId || r.brandId === brandId))
    .sort(newestFirst);
}

/** The starting plan: each distinct lesson of the chosen reviews, in order. */
export function stepsFromReviews(reviews: readonly LearningReview[]): string {
  return [...new Set(reviews.flatMap((r) => r.lessons))].join('\n');
}

export function validatePlaybookDraft(draft: PlaybookDraft, reviews: readonly LearningReview[]): PlaybookErrors {
  const errors: PlaybookErrors = {};
  const allowed = new Set(playbookSources(reviews, draft.brandId).map((r) => r.id));
  if (draft.title.trim() === '') errors.title = 'Give the playbook a title.';
  if (draft.summary.trim() === '') errors.summary = 'Say what this plan is for.';
  if (!draft.ownerStakeholderId) errors.ownerStakeholderId = 'Choose an owner.';
  if (draft.sourceReviewIds.length === 0) {
    errors.sourceReviewIds = 'Choose at least one approved review.';
  } else if (!draft.sourceReviewIds.every((id) => allowed.has(id))) {
    errors.sourceReviewIds = 'A playbook is built only from approved reviews of its brand or enterprise-wide.';
  }
  if (parseSteps(draft.stepsText).length === 0) errors.stepsText = 'Add at least one step.';
  if (draft.id && draft.changeNote.trim() === '') errors.changeNote = 'Say what changed, or that the plan was reviewed with no change.';
  return errors;
}

function versionFrom(draft: PlaybookDraft, version: number, actorId: string, today: string, approverId?: string): PlaybookVersion {
  return {
    ...(approverId ? { status: 'Draft' as const, approverStakeholderId: approverId } : {}),
    version,
    title: draft.title.trim(),
    summary: draft.summary.trim(),
    steps: parseSteps(draft.stepsText),
    ownerStakeholderId: draft.ownerStakeholderId,
    sourceReviewIds: draft.sourceReviewIds,
    savedOn: today,
    savedBy: actorId,
    changeNote: draft.changeNote.trim() || 'First version.',
  };
}

const productsOf = (reviewIds: readonly string[], reviews: readonly LearningReview[]): string[] => [
  ...new Set(reviews.filter((r) => reviewIds.includes(r.id)).flatMap((r) => r.tags.product)),
];

export type PlaybookWrite =
  | { ok: true; record: Omit<Playbook, 'id'> }
  | { ok: false; errors: PlaybookErrors };

/** LRN-004: with an approver, the first version is a draft that waits on them. */
export function buildPlaybook(
  draft: PlaybookDraft,
  reviews: readonly LearningReview[],
  actorId: string,
  today: string = TODAY,
  approverId?: string,
): PlaybookWrite {
  const errors = validatePlaybookDraft(draft, reviews);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    record: {
      brandId: draft.brandId,
      productIds: productsOf(draft.sourceReviewIds, reviews),
      versions: [versionFrom(draft, 1, actorId, today, approverId)],
    },
  };
}

export type PlaybookEdit =
  | { ok: true; patch: Pick<Playbook, 'productIds' | 'versions'> }
  | { ok: false; errors: PlaybookErrors };

/**
 * FR-9.3.04: an edit never touches an approved version, it adds the next one. LRN-004: with
 * an approver the next version is a draft; a draft still open (waiting or sent back) is
 * replaced by the new one, so there is never more than one.
 */
export function newPlaybookVersion(
  playbook: Playbook,
  draft: PlaybookDraft,
  reviews: readonly LearningReview[],
  actorId: string,
  today: string = TODAY,
  approverId?: string,
): PlaybookEdit {
  const errors = validatePlaybookDraft(draft, reviews);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const kept = pendingVersion(playbook) ? playbook.versions.slice(0, -1) : playbook.versions;
  const approved = [...kept].reverse().find(isApproved);
  const next = (approved?.version ?? 0) + 1;
  return {
    ok: true,
    patch: {
      productIds: productsOf(draft.sourceReviewIds, reviews),
      versions: [...kept, versionFrom(draft, next, actorId, today, approverId)],
    },
  };
}

export type PlaybookDecision = 'Approved' | 'Changes requested';

/**
 * LRN-004. The routed approver approves a draft, which becomes the current version, or
 * sends it back with a note. Only the person it is routed to decides, never its drafter.
 */
export function decidePlaybook(
  playbook: Playbook,
  decision: PlaybookDecision,
  actorId: string,
  note: string,
  today: string = TODAY,
): { ok: true; patch: Pick<Playbook, 'versions'>; version: PlaybookVersion } | { ok: false; error: string } {
  const pending = pendingVersion(playbook);
  if (!pending || pending.status !== 'Draft') return { ok: false, error: 'No draft of this playbook is waiting on approval.' };
  const refusal = stepDecisionRefusal({ routedTo: pending.approverStakeholderId ?? '', raisedBy: pending.savedBy }, actorId);
  if (refusal) return { ok: false, error: refusal };
  if (decision === 'Changes requested') {
    const problem = reasonProblem(note, true);
    if (problem) return { ok: false, error: problem };
  }
  const decided: PlaybookVersion = decision === 'Approved'
    ? { ...pending, status: 'Approved', decidedBy: actorId, decidedOn: today }
    : { ...pending, status: 'Changes requested', changesRequested: { by: actorId, note: note.trim(), on: today } };
  return { ok: true, patch: { versions: [...playbook.versions.slice(0, -1), decided] }, version: decided };
}

/** LRN-004. Ids of the playbook draft notices; the bell opens the Playbooks tab on them. */
export const PLAYBOOK_ASK_PREFIX = 'NTF-LRN-PBK-ASK-';
export const PLAYBOOK_DECISION_PREFIX = 'NTF-LRN-PBK-DEC-';

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

export interface LearningKpis {
  published: number;
  awaitingApproval: number;
  stopRecordsNeeded: number;
  playbooksDue: number;
}

export function learningKpis(
  reviews: readonly LearningReview[],
  playbooks: readonly Playbook[],
  awaiting: readonly ProgramDecision[],
  today: string = TODAY,
): LearningKpis {
  return {
    published: reviews.filter(isPublished).length,
    awaitingApproval: reviews.filter((r) => r.status === 'Submitted').length,
    stopRecordsNeeded: awaiting.length,
    playbooksDue: playbooks.filter((p) => playbookNeedsReview(p, today)).length,
  };
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const pad = (value: number, width = 3): string => String(value).padStart(width, '0');

function pickOne<T>(items: readonly T[], key: string): T | undefined {
  return items[Math.floor(stableFraction(key) * items.length)];
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The audiences a campaign's communications actually went to. */
function audienceIdsOf(campaign: Campaign, db: SeedDB): string[] {
  const activities = new Set(db.campaignActivities.filter((a) => a.campaignId === campaign.id).map((a) => a.id));
  return [
    ...new Set(
      db.communications
        .filter((c) => c.campaignActivityId && activities.has(c.campaignActivityId))
        .map((c) => c.audienceId),
    ),
  ];
}

function seedTags(review: PostLaunchReview, campaign: Campaign | undefined, db: SeedDB, edb: EnterpriseDB): ReviewTags {
  const audienceIds = campaign ? audienceIdsOf(campaign, db) : [];
  const linkedPersona = db.customerPersonas.find((p) => audienceIds.includes(p.audienceId));
  const linkedSegments = db.audiences.filter((a) => audienceIds.includes(a.id)).flatMap((a) => a.segmentIds);
  const persona = linkedPersona ?? pickOne(db.customerPersonas, `${review.id}-persona`);
  const segment = linkedSegments[0] ?? pickOne(db.segments, `${review.id}-segment`)?.id;
  const stage = pickOne(db.lifecycleStages, `${review.id}-stage`);
  const linkedProduct = edb.campaignProducts.find((link) => link.id === campaign?.id)?.productId;
  const product =
    linkedProduct ?? pickOne(edb.products.filter((p) => p.brandId === review.brandId), `${review.id}-product`)?.id;
  return {
    channel: [review.channelKind],
    focusArea: [review.focusAreaId],
    segment: segment ? [segment] : [],
    stage: stage ? [stage.id] : [],
    product: product ? [product] : [],
    persona: persona ? [persona.id] : [],
  };
}

function seedSource(review: PostLaunchReview, campaign: Campaign | undefined, edb: EnterpriseDB): LessonSource {
  const sources = lessonSourcesFor(review.brandId, edb);
  if (sources.length > 2 && campaign?.campaignType === 'product-launch') return 'Launch';
  if (sources.length > 2 && campaign?.campaignType === 'seasonal') return 'Promotion';
  return pickOne(sources.slice(0, 2), `${review.id}-source`) ?? sources[0];
}

/** Every fifth seeded review is still with marketing operations. */
const SUBMITTED_EVERY = 5;

function extendReviews(base: PostLaunchReview[], db: SeedDB, edb: EnterpriseDB, approverId: string): LearningReview[] {
  return base.map((review, index) => {
    const campaign = db.campaigns.find((c) => c.id === review.campaignId);
    const channel = edb.channelProfiles.find((c) => c.kind === review.channelKind)?.name ?? review.channelKind;
    const submitted = index % SUBMITTED_EVERY === SUBMITTED_EVERY - 1;
    return {
      ...review,
      businessUnitId: campaign?.businessUnitId ?? '',
      regionIds: campaign?.regionIds ?? [],
      learnedFrom: seedSource(review, campaign, edb),
      lessons: [review.whatToChange, `Repeat on the next ${channel.toLowerCase()} plan: ${review.whatWorked}`],
      tags: seedTags(review, campaign, db, edb),
      status: submitted ? 'Submitted' : 'Approved',
      ...(submitted ? {} : { approvedBy: approverId, approvedOn: addDays(review.completedOn, 3) }),
    };
  });
}

/* Older than every M1.2 review, so they trail them in suggestions, and old
   enough to back the playbook that is due for review. */
const ENTERPRISE_REVIEWS = [
  {
    topic: 'approval lead times across brands',
    kind: 'email',
    completedOn: demoDate(-513),
    whatWorked: 'A shared review calendar let every brand see the same legal slots.',
    whatSlipped: 'Brands booked those slots late, so reviews bunched in the final week.',
    whatToChange: 'Hold a standing review slot for each brand every fortnight.',
  },
  {
    topic: 'shared asset handover',
    kind: 'web',
    completedOn: demoDate(-478),
    whatWorked: 'One asset checklist cut rework between agencies and regional teams.',
    whatSlipped: 'Teams kept private copies, so old versions reached two markets.',
    whatToChange: 'Publish approved assets from one place and retire local copies.',
  },
];

function enterpriseReviews(firstIndex: number, db: SeedDB, edb: EnterpriseDB, ownerId: string, approverId: string): LearningReview[] {
  return ENTERPRISE_REVIEWS.map((plan, offset): LearningReview => {
    const focus = edb.focusAreas[offset % edb.focusAreas.length];
    const stub: PostLaunchReview = {
      id: `PLR-${pad(firstIndex + offset)}`,
      title: `${focus.name}: ${plan.topic}`,
      focusAreaId: focus.id,
      channelKind: plan.kind,
      brandId: '',
      campaignId: '',
      ownerStakeholderId: ownerId,
      completedOn: plan.completedOn,
      whatWorked: plan.whatWorked,
      whatSlipped: plan.whatSlipped,
      whatToChange: plan.whatToChange,
    };
    return {
      ...stub,
      businessUnitId: '',
      regionIds: [],
      learnedFrom: lessonSourcesFor(db.brands[0].id, edb)[0],
      lessons: [plan.whatToChange],
      tags: seedTags(stub, undefined, db, edb),
      status: 'Approved',
      approvedBy: approverId,
      approvedOn: addDays(plan.completedOn, 3),
    };
  });
}

/** Opens on first load as the review nobody can submit yet: no lesson, no tag. */
function unfinishedReview(index: number, db: SeedDB, edb: EnterpriseDB): LearningReview {
  const campaign = db.campaigns.find((c) => c.status === 'Completed') ?? db.campaigns[0];
  return {
    id: `PLR-${pad(index)}`,
    title: `${campaign.name}: post-launch review`,
    focusAreaId: '',
    channelKind: '',
    brandId: campaign.brandId,
    campaignId: campaign.id,
    businessUnitId: campaign.businessUnitId,
    regionIds: campaign.regionIds,
    ownerStakeholderId: campaign.ownerStakeholderId,
    completedOn: '',
    learnedFrom: lessonSourcesFor(campaign.brandId, edb)[0],
    whatWorked: 'The core message held across every market.',
    whatSlipped: '',
    whatToChange: '',
    lessons: [],
    tags: emptyTags(),
    status: 'Draft',
  };
}

function buildPlaybooks(reviews: LearningReview[], db: SeedDB, edb: EnterpriseDB, approverId: string): Playbook[] {
  const approved = reviews.filter((r) => r.status === 'Approved').sort(newestFirst);
  const brandIds = [...new Set(approved.map((r) => r.brandId).filter(Boolean))];
  const ofBrand = (brandId: string): LearningReview[] => approved.filter((r) => r.brandId === brandId);
  const [largest, second] = [...brandIds].sort(
    (a, b) => ofBrand(b).length - ofBrand(a).length || a.localeCompare(b, DEFAULT_LOCALE),
  );
  const channelName = (kind: string): string =>
    (edb.channelProfiles.find((c) => c.kind === kind)?.name ?? kind).toLowerCase();
  const titleFor = (brandId: string, source: LearningReview): string =>
    `${brandLabel(db.brands, brandId)} ${channelName(source.channelKind)} playbook`;
  const version = (
    number: number,
    title: string,
    sources: LearningReview[],
    savedOn: string,
    changeNote: string,
  ): PlaybookVersion => ({
    version: number,
    title,
    summary: `The plan drawn from ${sources.length === 1 ? 'one approved review' : `${sources.length} approved reviews`}, to reuse on the next round of this work.`,
    steps: [...new Set(sources.flatMap((r) => r.lessons))],
    ownerStakeholderId: sources[0].ownerStakeholderId,
    sourceReviewIds: sources.map((r) => r.id),
    savedOn,
    savedBy: approverId,
    changeNote,
  });
  const playbook = (index: number, brandId: string, versions: PlaybookVersion[]): Playbook => ({
    id: `PBK-${pad(index)}`,
    brandId,
    productIds: productsOf(versions[versions.length - 1].sourceReviewIds, reviews),
    versions,
  });

  /* Two versions on the first, so a history is there to open on first load. */
  const lead = ofBrand(largest).slice(0, 3);
  const earlier = lead.slice(1);
  const leadTitle = titleFor(largest, lead[0]);
  const runnerUp = ofBrand(second).slice(0, 2);
  const shared = approved.filter((r) => !r.brandId);
  const sharedFocus = edb.focusAreas.find((f) => f.id === shared[0].focusAreaId)?.name ?? shared[0].focusAreaId;

  return [
    playbook(1, largest, [
      version(1, leadTitle, earlier, addDays(earlier[0].completedOn, 7), 'First version.'),
      version(2, leadTitle, lead, addDays(lead[0].completedOn, 7), 'Added the lessons from the latest review.'),
    ]),
    playbook(2, second, [
      version(1, titleFor(second, runnerUp[0]), runnerUp, addDays(runnerUp[0].completedOn, 7), 'First version.'),
    ]),
    playbook(3, '', [
      version(1, `${sharedFocus}: enterprise playbook`, shared, addDays(shared[0].completedOn, 7), 'First version.'),
    ]),
  ];
}

/**
 * LRN-002. Meridian's planning seed names "Silk Hair Winter Repair — US: Lifecycle email
 * review" three times (PLR-013, PLR-023, PLR-024), and no review comes from India trade.
 * The two repeats become India trade reviews, both approved as before, so the counts the
 * other checks name (23 published, 5 awaiting) and the playbooks stay as they are.
 *
 * They carry the brand and the India scope of CMP-001 and CMP-006 (`scopeOf`) but no
 * campaign link: both campaigns are still live, and a linked review would mark their
 * close-out review as filed before they end (EXEC-010).
 */
const INDIA_TRADE_REVIEWS: Partial<Record<DemoPackId, Record<string, Partial<PostLaunchReview> & { scopeOf: string }>>> = {
  cpg: {
    'PLR-023': {
      title: 'Sparkle Dish Multi-buy Season — India: post-launch review',
      brandId: 'BRD-001',
      campaignId: '',
      scopeOf: 'CMP-001',
      ownerStakeholderId: 'STK-007',
      whatWorked: 'Multi-buy shelf strips in modern trade lifted the big pack in the first two weeks.',
      whatSlipped: 'Store stock of the 750 ml pack ran short before the second weekend.',
      whatToChange: 'Book the replenishment order with the distributor before the promotion starts.',
    },
    'PLR-024': {
      title: 'Silk Hair 2+1 at Bazaar Square: post-promotion review',
      brandId: 'BRD-005',
      campaignId: '',
      scopeOf: 'CMP-006',
      /* The Trade Marketer, India (overlay STK-G04), who runs the store promotion. */
      ownerStakeholderId: 'STK-G04',
      whatWorked: 'The 2+1 offer at the end cap moved more repair shampoo than the price cut did.',
      whatSlipped: 'Store staff were briefed late, so the offer was not set up in every store on day one.',
      whatToChange: 'Send the store checklist a week before the offer goes live.',
    },
  },
};

const cache = new Map<DemoPackId, LearningSeed>();

function build(pack: DemoPackId): LearningSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const holderOf = (role: AppRole): string => (db.stakeholders.find((s) => s.role === role) ?? db.stakeholders[0]).id;
  const local = INDIA_TRADE_REVIEWS[pack] ?? {};
  const base = getPlanningSeed(pack).reviews.map((r) => {
    const plan = local[r.id];
    if (!plan) return r;
    const { scopeOf: _scope, ...fields } = plan;
    return { ...r, ...fields };
  });
  const approverId = holderOf('Platform Admin');
  const scoped = (review: LearningReview): LearningReview => {
    const like = db.campaigns.find((c) => c.id === local[review.id]?.scopeOf);
    return like ? { ...review, businessUnitId: like.businessUnitId, regionIds: like.regionIds } : review;
  };
  const reviews = [
    ...extendReviews(base, db, edb, approverId).map(scoped),
    ...enterpriseReviews(base.length + 1, db, edb, holderOf('Campaign Manager'), approverId),
    unfinishedReview(base.length + ENTERPRISE_REVIEWS.length + 1, db, edb),
  ];
  return { reviews, playbooks: buildPlaybooks(reviews, db, edb, approverId) };
}

/** M9.3's seed for a pack, defaulting to the active one. */
export function getLearningSeed(pack: DemoPackId = activeDemoPackId()): LearningSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in the seed against its pack. Empty means healthy. */
export function assertLearningLinks(seed: LearningSeed, db: SeedDB, edb: EnterpriseDB, pack: DemoPackId): string[] {
  const problems: string[] = [];
  /* The organisation's overlay people own records too (LRN-002: the Trade Marketer, India). */
  const owners = new Set([...db.stakeholders, ...overlayStakeholders(pack)].map((s) => s.id));
  const options = new Set(tagOptions(db, edb, edb.focusAreas).map((o) => o.ref));
  for (const review of seed.reviews) {
    if (review.brandId && !db.brands.some((b) => b.id === review.brandId)) problems.push(`${review.id} -> brand`);
    if (review.campaignId && !db.campaigns.some((c) => c.id === review.campaignId)) problems.push(`${review.id} -> campaign`);
    if (!owners.has(review.ownerStakeholderId)) problems.push(`${review.id} -> owner`);
    for (const ref of reviewTagRefs(review)) if (!options.has(ref)) problems.push(`${review.id} -> ${ref}`);
  }
  for (const playbook of seed.playbooks) {
    for (const version of playbook.versions) {
      if (!db.stakeholders.some((s) => s.id === version.ownerStakeholderId)) problems.push(`${playbook.id} -> owner`);
      for (const id of version.sourceReviewIds) {
        if (seed.reviews.find((r) => r.id === id)?.status !== 'Approved') problems.push(`${playbook.id} -> ${id}`);
      }
    }
  }
  const loop = getLoopSeed(pack);
  for (const record of loop.stopRecords) {
    if (loop.decisions.find((d) => d.id === record.decisionId)?.decision !== 'Stop') problems.push(`${record.id} -> Stop decision`);
  }
  return problems;
}
