/**
 * M6.1 Creative Briefing and Testing: every rule the page shows, as pure functions,
 * plus the records only this module reads.
 *
 * Results are simulated. No panel exists, so a launched test waits for the labelled
 * simulate control, and every result, seeded or simulated, goes through the same
 * two-proportion test as M8.2 (`testResult` in loop.ts) before any winner is named.
 *
 * Links out of this module:
 *   - a decision writes a reference onto a named asset in `CREATIVE_COLLECTIONS.assets`
 *   - a concept test run for a positioning returns through M3.2's `simulatedResult`
 *     and `statusAfterResult`, so `stp.conceptTests` and the positioning both update
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a draft brief with no proof point, which cannot move to concept stage
 *   - a brief with five concepts, a clear-winner test and no decision yet, so it
 *     cannot close until one is recorded
 *   - a brief with a test that has no winner, and a running test below minimum sample
 *
 * No decision is seeded: its reference lives on the shared asset seed, which this
 * module does not own, so the first decision is always a real write.
 */

import { getPackDB } from '@/data/seed';
import { creativeBriefTexts, creativeConceptTexts, type CreativeBriefText, type CreativeConceptText } from '@/data/seed/packs/cpg/creative';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Brief, Campaign, SeedDB } from '@/data/types';
import { agencyScopeForRole, isAgencyRestricted } from '@/lib/agencyScope';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { withOrgRights } from '@/lib/orgRoles';
import type { DecisionEvent } from '@/lib/notifyItem';
import { BRIEF_NOTICE_PREFIX, CREATIVE_TEAM_ROLES, holderOf } from './creativeNotices';
import { leadReviewFor, type LeadReview } from './orgApproval';
import type { AppRole } from '@/lib/rbac';
import {
  getBrandMarketSeed, isSelectableClaim,
  type ApprovalState, type Claim, type PersonaProfile, type TargetSegment,
} from './brandMarket';
import {
  getChannelCreativeSeed, selectableChannels,
  type ChannelRegisterEntry, type ManagedAsset,
} from './channelCreative';
import { assetStatusOf } from './dam';
import { LEGAL_REVIEWER_ROLE, claimBlockMessage } from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import { SIGNIFICANCE_ALPHA, requiredSamplePerArm, testResult } from './loop';
import type { DraftErrors } from './programs';
import {
  CONCEPT_TEST_PASS_PCT, INSIGHTS_ANALYST_ROLE, simulatedResult, statusAfterResult,
  type ConceptTest, type ConceptTestOutcome,
} from './stp';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, Product } from './types';
import { TRADE_ONLY_CHANNEL_KINDS, consumerFacingModel, sellsThroughRetail } from './vocabulary';

export const BRIEF_COLLECTIONS = {
  briefs: 'creative.briefs',
  concepts: 'creative.concepts',
  tests: 'creative.tests',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles do not exist, so each maps to its nearest `AppRole`. */
export const BRIEF_OWNER_ROLES: readonly AppRole[] = withOrgRights<AppRole>(['Campaign Manager', 'Brand Manager'], 'creative', 'C', 'E');
export const CREATIVE_DIRECTOR_ROLE: AppRole = 'Content Manager';
export const TEST_ANALYST_ROLE: AppRole = INSIGHTS_ANALYST_ROLE;
export const CLAIMS_REVIEWER_ROLE: AppRole = LEGAL_REVIEWER_ROLE;

/** SC-16 and FR-X4.03: a role counts only on the brands the person holds. */
export interface BriefActor {
  role: AppRole;
  brandIds: readonly string[];
  /** Null unless the role is agency-restricted. */
  agencyCampaignIds: ReadonlySet<string> | null;
}

type BriefLink = Pick<CreativeBrief, 'brandId' | 'campaignId' | 'stage'>;

export const canCreateBrief = (actor: BriefActor): boolean => BRIEF_OWNER_ROLES.includes(actor.role);

export const isBriefOwner = (actor: BriefActor, brief: Pick<CreativeBrief, 'brandId'>): boolean =>
  BRIEF_OWNER_ROLES.includes(actor.role) && actor.brandIds.includes(brief.brandId);

/** SC-04. An agency's reach comes from its assigned campaigns, everyone else's from their brands. */
export function briefVisibleTo(actor: BriefActor, brief: Pick<CreativeBrief, 'brandId' | 'campaignId'>): boolean {
  if (actor.agencyCampaignIds) return actor.agencyCampaignIds.has(brief.campaignId);
  return actor.brandIds.includes(brief.brandId);
}

/** Brief fields and concepts. An agency works only on its assigned campaigns' briefs. */
export function canWorkOnBrief(actor: BriefActor, brief: BriefLink): boolean {
  if (brief.stage === 'Closed') return false;
  return isBriefOwner(actor, brief) || (actor.agencyCampaignIds?.has(brief.campaignId) ?? false);
}

/** M6.1: the Copywriter and the Product Marketing Associate submit for review. */
const BRIEF_SUBMIT_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'creative', 'S');

export const canSubmitBrief = (actor: BriefActor, brief: Pick<CreativeBrief, 'brandId' | 'stage' | 'leadReview'>): boolean =>
  BRIEF_SUBMIT_ROLES.includes(actor.role) &&
  actor.brandIds.includes(brief.brandId) &&
  brief.stage !== 'Closed' &&
  brief.leadReview?.state !== 'Waiting' &&
  /* CRE-002: once the lead has approved it, there is nothing left to send. */
  brief.leadReview?.state !== 'Approved';

/** XC-001: `event` names the brief row; its bell item goes to the lead the review names. */
export type BriefSubmission = { ok: true; leadReview: LeadReview; event: DecisionEvent } | { ok: false; error: string };

/** A specialist's work reaches their lead: a Copywriter's brief, the Creative Lead. */
export function submitBrief(
  brief: Pick<CreativeBrief, 'brandId' | 'stage' | 'leadReview'> & { id?: string },
  actor: BriefActor & { id: string },
  people: readonly { id: string; role: string; brandIds: readonly string[] }[],
  at: string,
): BriefSubmission {
  if (!canSubmitBrief(actor, brief)) return { ok: false, error: 'You cannot send this brief for review.' };
  const leadReview = leadReviewFor({ id: actor.id, role: actor.role }, brief.brandId, people, at);
  if (!leadReview) return { ok: false, error: 'No one on your reporting line holds this brand.' };
  return {
    ok: true,
    leadReview,
    event: { notice: BRIEF_NOTICE_PREFIX, kind: 'waiting', subjectId: brief.id ?? '', actorId: actor.id, outcome: 'Sent for review' },
  };
}

/* ------------------------------------------------------------------ */
/* CRE-003 Hand a brief to creative; CRE-006 the copy deck              */
/* ------------------------------------------------------------------ */

export const CREATIVE_LEAD_ROLE = 'Creative Lead';
export const VISUAL_MAKER_ROLE = 'Graphic Designer';
export const COPYWRITER_ROLE = 'Copywriter';

interface TeamPerson {
  id: string;
  role: string;
  brandIds: readonly string[];
}

/** Who a brief can be assigned to: its brand's Creative Lead, Copywriter and Graphic Designer, the lead first. */
export function assigneeOptions<T extends TeamPerson>(brandId: string, people: readonly T[]): T[] {
  return CREATIVE_TEAM_ROLES.flatMap((role) => people.filter((p) => p.role === role && p.brandIds.includes(brandId)));
}

/** CRE-003. The brand's Creative Lead, the narrowest holder first. */
export const defaultAssignee = <T extends TeamPerson>(brandId: string, people: readonly T[]): T | undefined =>
  holderOf(CREATIVE_LEAD_ROLE, brandId, people);

export type SendToCreative = { ok: true; patch: Pick<CreativeBrief, 'assigneeStakeholderId' | 'sentToCreative'> } | { ok: false; error: string };

/** CRE-003. The brief owner hands a brief at concept stage to one person on the brand's creative team. */
export function sendToCreative(
  brief: Pick<CreativeBrief, 'brandId' | 'stage'>,
  assigneeId: string,
  actor: BriefActor & { id: string },
  people: readonly TeamPerson[],
  at: string,
): SendToCreative {
  if (!isBriefOwner(actor, brief)) return { ok: false, error: 'Only the brief owner sends a brief to creative.' };
  if (brief.stage !== 'Concept') return { ok: false, error: 'Move this brief to concept stage before sending it to creative.' };
  if (!assigneeOptions(brief.brandId, people).some((p) => p.id === assigneeId)) {
    return { ok: false, error: "Assign it to the brand's Creative Lead, Copywriter or Graphic Designer." };
  }
  return { ok: true, patch: { assigneeStakeholderId: assigneeId, sentToCreative: { by: actor.id, at } } };
}

/**
 * CRE-003. Concepts: the brief owners, the brand's Creative Lead, and whoever the brief is
 * assigned to. The Creative Lead edits concepts, not the brief.
 */
export function canWorkOnConcepts(
  actor: BriefActor & { id?: string },
  brief: BriefLink & Pick<CreativeBrief, 'assigneeStakeholderId'>,
): boolean {
  if (brief.stage === 'Closed') return false;
  if (canWorkOnBrief(actor, brief)) return true;
  if (!actor.brandIds.includes(brief.brandId)) return false;
  return (actor.role as string) === CREATIVE_LEAD_ROLE || (!!actor.id && brief.assigneeStakeholderId === actor.id);
}

/** CRE-003. Only a brand's Graphic Designer is asked for a visual. */
export const visualMakers = <T extends TeamPerson>(brandId: string, people: readonly T[]): T[] =>
  people.filter((p) => p.role === VISUAL_MAKER_ROLE && p.brandIds.includes(brandId));

/** CRE-003. Why this person cannot ask for a visual on this concept, or null. */
export function visualRequestBlock(
  actor: BriefActor & { id: string },
  brief: BriefLink & Pick<CreativeBrief, 'assigneeStakeholderId'>,
  concept: Pick<CreativeConcept, 'id' | 'visual'>,
  tests: readonly Pick<CreativeTest, 'conceptIds' | 'status'>[],
): string | null {
  if (!canWorkOnConcepts(actor, brief) || (actor.role as string) === VISUAL_MAKER_ROLE) return 'You cannot ask for a visual on this brief.';
  if (concept.visual && !concept.visual.deliveredAt) return `A visual is already requested for ${concept.id}.`;
  return conceptEditBlock(concept, tests);
}

export interface VisualDraft {
  assigneeStakeholderId: string;
  due: string;
  note: string;
}

export function validateVisualDraft(
  draft: VisualDraft,
  brandId: string,
  people: readonly TeamPerson[],
  today: string = TODAY,
): DraftErrors {
  const errors: DraftErrors = {};
  if (!visualMakers(brandId, people).some((p) => p.id === draft.assigneeStakeholderId)) {
    errors.assigneeStakeholderId = "Assign it to a Graphic Designer on this brief's brand.";
  }
  if (draft.due === '') errors.due = 'Due date is required.';
  else if (draft.due < today) errors.due = 'The due date cannot be in the past.';
  return errors;
}

export const visualFromDraft = (draft: VisualDraft, requestedBy: string, at: string): VisualRequest => ({
  assigneeStakeholderId: draft.assigneeStakeholderId,
  requestedBy,
  requestedAt: at,
  due: draft.due,
  note: draft.note.trim(),
});

/**
 * CRE-003. The visual is the asset the designer makes, so it may still be in intake or
 * review: any of the brand's assets that has not expired or retired.
 */
export const visualAssetOptions = <T extends ManagedAsset>(assets: readonly T[], brandId: string, today: string = TODAY): T[] =>
  assets.filter((a) => a.brandId === brandId && ['Intake', 'Approved'].includes(assetStatusOf(a, today)));

/** CRE-003. Why this person cannot link a visual to this concept, or null. Only the assigned designer links it. */
export function visualDeliveryBlock(
  actorId: string,
  concept: Pick<CreativeConcept, 'id' | 'visual'>,
  assetId: string,
  options: readonly Pick<ManagedAsset, 'id'>[],
  tests: readonly Pick<CreativeTest, 'conceptIds' | 'status'>[],
): string | null {
  if (!concept.visual) return `No visual was requested for ${concept.id}.`;
  if (concept.visual.assigneeStakeholderId !== actorId) return 'Only the Graphic Designer it is assigned to links the visual.';
  if (!options.some((a) => a.id === assetId)) return "Link an asset of this brief's brand that has not expired or retired.";
  return conceptEditBlock(concept, tests);
}

/** CRE-006. The Copywriter on the brief's brand writes its copy deck, until it is with the lead or approved. */
export const canWriteCopyDeck = (actor: BriefActor, brief: Pick<CreativeBrief, 'brandId' | 'stage' | 'copyDeck'>): boolean =>
  (actor.role as string) === COPYWRITER_ROLE &&
  actor.brandIds.includes(brief.brandId) &&
  brief.stage !== 'Closed' &&
  brief.copyDeck?.review?.state !== 'Waiting' &&
  brief.copyDeck?.review?.state !== 'Approved';

export type CopyDeckDraft = Pick<CopyDeck, 'headlines' | 'body' | 'claimWording' | 'claimId'>;

export const COPY_DECK_HEADLINES = 3;

export const copyDeckDraftOf = (deck?: CopyDeck): CopyDeckDraft => ({
  headlines: Array.from({ length: COPY_DECK_HEADLINES }, (_, i) => deck?.headlines[i] ?? ''),
  body: deck?.body ?? '',
  claimWording: deck?.claimWording ?? '',
  claimId: deck?.claimId ?? '',
});

/** CRE-006. Claim wording needs its source, and the source a selectable claim of the brand. */
export function validateCopyDeck(
  draft: CopyDeckDraft,
  brandId: string,
  claims: readonly Pick<Claim, 'id' | 'brandId' | 'status' | 'expiresOn'>[],
  today: string = TODAY,
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.headlines.some((h) => h.trim() !== '')) errors.headlines = 'Write at least one headline.';
  if (draft.body.trim() === '') errors.body = 'Body copy is required.';
  const wording = draft.claimWording.trim() !== '';
  if (wording && !draft.claimId) errors.claimId = 'Name the claim this wording comes from.';
  else if (!wording && draft.claimId) errors.claimWording = 'Write the claim wording, or clear its source.';
  else if (draft.claimId && !claimOptions(claims, brandId, today).some((c) => c.id === draft.claimId)) {
    errors.claimId = `${draft.claimId} is not an approved, in-date claim of this brand.`;
  }
  return errors;
}

export const copyDeckFromDraft = (draft: CopyDeckDraft, authorId: string, at: string): CopyDeck => ({
  headlines: draft.headlines.map((h) => h.trim()).filter((h) => h !== ''),
  body: draft.body.trim(),
  claimWording: draft.claimWording.trim(),
  claimId: draft.claimId,
  authorStakeholderId: authorId,
  savedAt: at,
});

export type CopyDeckSubmission = { ok: true; copyDeck: CopyDeck } | { ok: false; error: string };

/** CRE-006. The Copywriter's deck goes to their lead, the brand's Creative Lead, as a brief does. */
export function submitCopyDeck(
  brief: Pick<CreativeBrief, 'brandId' | 'stage' | 'copyDeck'>,
  draft: CopyDeckDraft,
  actor: BriefActor & { id: string },
  people: readonly TeamPerson[],
  claims: readonly Pick<Claim, 'id' | 'brandId' | 'status' | 'expiresOn'>[],
  at: string,
): CopyDeckSubmission {
  if (!canWriteCopyDeck(actor, brief)) return { ok: false, error: 'You cannot submit a copy deck on this brief.' };
  const errors = validateCopyDeck(draft, brief.brandId, claims);
  const first = Object.values(errors).find(Boolean);
  if (first) return { ok: false, error: first };
  const review = leadReviewFor({ id: actor.id, role: actor.role }, brief.brandId, people, at);
  if (!review) return { ok: false, error: 'No one on your reporting line holds this brand.' };
  return { ok: true, copyDeck: { ...copyDeckFromDraft(draft, actor.id, at), review } };
}

export const canRunTests = (actor: BriefActor, brandId: string): boolean =>
  actor.role === TEST_ANALYST_ROLE && actor.brandIds.includes(brandId);

/**
 * M6.1: the Creative Lead and the VP of Brand approve concepts for their brands. CRE-010
 * (decided): the Content Lead (Content Manager) reads decisions only; the role matrix agrees.
 */
const DECISION_ROLES: readonly AppRole[] = withOrgRights<AppRole>([], 'creative', 'A');

export const canApproveDecision = (actor: BriefActor, brandId: string): boolean =>
  DECISION_ROLES.includes(actor.role) && actor.brandIds.includes(brandId);

export const canReviewClaims = (actor: BriefActor, brandId: string): boolean =>
  actor.role === CLAIMS_REVIEWER_ROLE && actor.brandIds.includes(brandId);

/** Agencies have no budget or audience visibility, so a test's cost and target are masked. */
export const canSeeTestDetail = (role: AppRole): boolean => !isAgencyRestricted(role);

/** Positioning is audience strategy, which agencies do not see. */
export const canSeePositioningTests = (role: AppRole): boolean => !isAgencyRestricted(role);

/**
 * CRE-010. Where the structure names a Creative Lead, the banners name the company's own
 * roles: the Creative Lead approves decisions and the claims reviewer is named.
 */
export interface CreativeOrgNames {
  creativeLead: boolean;
  /** The claims reviewer's title, e.g. "Claims Counsel". */
  claimsReviewer?: string;
}

export function creativeRoleNote(role: AppRole, org?: CreativeOrgNames): string {
  if (org?.creativeLead && !isAgencyRestricted(role)) {
    const counsel = org.claimsReviewer ?? 'Legal';
    if (role === CREATIVE_DIRECTOR_ROLE) return 'View only: the Creative Lead approves decisions.';
    if (role === 'Brand Manager') return 'You own briefs and run tests on your brands. The Creative Lead approves decisions.';
    if (role === 'Campaign Manager') return 'You own briefs on your brands. Brand Managers run tests and the Creative Lead approves decisions.';
    if (role !== 'Creative Lead' && !DECISION_ROLES.includes(role) && !BRIEF_SUBMIT_ROLES.includes(role) && role !== CLAIMS_REVIEWER_ROLE) {
      return `View only. Brand Managers own briefs and run tests; the Creative Lead approves decisions; ${counsel} reviews claims.`;
    }
  }
  if (isAgencyRestricted(role)) {
    return 'Agency User: you work only on briefs for your assigned campaigns. The brief owner removes concepts, moves stages and closes briefs.';
  }
  if (role === CREATIVE_DIRECTOR_ROLE) return 'View only: the Creative Lead approves decisions.';
  if (role === 'Creative Lead') return 'The Creative Lead approves each decision as creative director, and reviews the briefs your team sends.';
  if (DECISION_ROLES.includes(role)) return 'You approve concepts and creative briefs on your brands.';
  if (BRIEF_SUBMIT_ROLES.includes(role)) return 'You write briefs on your brand and send them to your lead for review. You do not approve.';
  if (role === CLAIMS_REVIEWER_ROLE) return 'Legal/Compliance Reviewer: you review each brief\'s mandatory claims.';
  if (role === 'Brand Manager') return 'Brand Manager acts as brief owner and as insights analyst here: you edit briefs and run tests on your brands.';
  if (role === 'Campaign Manager') return 'Campaign Manager acts as brief owner here: you edit briefs on your brands. Brand Manager runs tests and the Creative Lead approves decisions.';
  return 'View only. Campaign Manager and Brand Manager own briefs, Brand Manager runs tests, the Creative Lead approves decisions and Legal reviews claims.';
}

/* ------------------------------------------------------------------ */
/* FR-6.1.01 Brief form                                                */
/* ------------------------------------------------------------------ */

export type BriefStage = 'Draft' | 'Concept' | 'Closed';
export type BriefSide = 'B2B' | 'B2C';
/** 'Claim withdrawn': a mandatory claim was withdrawn after review (GRD-007); the owner picks another. */
export type ClaimReviewState = 'Awaiting review' | 'Cleared' | 'Sent back' | 'Claim withdrawn';

export interface ClaimReview {
  state: ClaimReviewState;
  reviewerStakeholderId?: string;
  /** ISO date */
  reviewedOn?: string;
  note?: string;
}

/** FR-6.1.05. Saved on the brief; `AssetDecisionRef` is its copy on the asset. */
export interface DecisionRecord {
  conceptId: string;
  conceptHeadline: string;
  reason: string;
  approverStakeholderId: string;
  /** ISO date */
  decidedOn: string;
  assetId: string;
  assetName: string;
  /** The test that informed it, when there was one. */
  testId: string;
}

/** Extends a seed Brief; `id` is the brief id. Unit and regions come from the campaign. */
export interface CreativeBrief {
  id: string;
  title: string;
  brandId: string;
  /** Empty only when the brand has no products. */
  productId: string;
  campaignId: string;
  businessUnitId: string;
  regionIds: string[];
  ownerStakeholderId: string;
  /** Fixed by the brand's model, chosen on a mixed brand. */
  side: BriefSide;
  objective: string;
  audience: string;
  message: string;
  proofPoint: string;
  callToAction: string;
  tone: string;
  /** Channel register ids */
  channelIds: string[];
  /** Mandatory claim ids */
  claimIds: string[];
  /** ISO date */
  deadline: string;
  stage: BriefStage;
  claimReview: ClaimReview;
  decision?: DecisionRecord;
  /** M6.1 in the structure: a writer's brief goes to their lead. */
  leadReview?: LeadReview;
  /** CRE-003. Who on the brand's creative team makes the work; the Creative Lead by default. */
  assigneeStakeholderId?: string;
  /** CRE-003. Set by "Send to creative". */
  sentToCreative?: { by: string; at: string };
  /** CRE-006 (Assumption). The Copywriter's copy, reviewed by the Creative Lead. */
  copyDeck?: CopyDeck;
}

/** CRE-006 (Assumption). Headline variants, body copy and claim wording with its source. */
export interface CopyDeck {
  headlines: string[];
  body: string;
  claimWording: string;
  /** The library claim the wording comes from. Empty when the deck carries no claim. */
  claimId: string;
  authorStakeholderId: string;
  /** ISO timestamp */
  savedAt: string;
  review?: LeadReview;
}

/** Scenario coverage: B2B briefs read technical and ROI-led, B2C benefit and emotion-led. */
export const BRIEF_GUIDES: Record<BriefSide, {
  label: string; tones: readonly string[]; objective: string; message: string; proof: string; cta: string;
}> = {
  B2B: {
    label: 'Technical and ROI-led',
    tones: ['Technical and ROI-led', 'Technical', 'ROI-led'],
    objective: 'Name the technical problem and the return it should deliver.',
    message: 'Lead with how it works and what it pays back.',
    proof: 'A benchmark, certification or customer ROI figure.',
    cta: 'A next step for a buying committee, such as a technical briefing.',
  },
  B2C: {
    label: 'Benefit and emotion-led',
    tones: ['Benefit and emotion-led', 'Benefit-led', 'Emotion-led'],
    objective: 'Name the benefit people should feel and the behaviour to change.',
    message: 'Lead with the benefit and the feeling it gives.',
    proof: 'A customer result, rating or demonstration of the benefit.',
    cta: 'One simple action, such as try, buy or join.',
  },
};

export const sidesFor = (model: BusinessModel): BriefSide[] => (model === 'mixed' ? ['B2B', 'B2C'] : [model]);

/**
 * CRE-004. The styles the brief form offers. A company that sells through retailers briefs
 * its mixed brands as consumer brands: a new brief opens on B2C with no choice; a brief
 * already written B2B keeps both, so it can be moved to B2C.
 */
export function formSidesFor(model: BusinessModel, current: BriefSide | null = null, pack: DemoPackId = activeDemoPackId()): BriefSide[] {
  const shown = sidesFor(consumerFacingModel(model, pack));
  return current && !shown.includes(current) && sidesFor(model).includes(current) ? sidesFor(model) : shown;
}

/**
 * CRE-004. The channels the brief form offers: what the brand's model may use and, for a
 * consumer-facing brand of a retailer-selling company, no trade channel. Channels already on
 * the brief stay on offer.
 */
export function formChannelOptions(
  channels: readonly ChannelRegisterEntry[],
  model: BusinessModel,
  selected: readonly string[] = [],
  pack: DemoPackId = activeDemoPackId(),
): ChannelRegisterEntry[] {
  const consumer = consumerFacingModel(model, pack) === 'B2C' && sellsThroughRetail(pack);
  return channelOptions(channels, model).filter((c) => !consumer || !TRADE_ONLY_CHANNEL_KINDS.includes(c.kind) || selected.includes(c.id));
}
export const toneOptions = (side: BriefSide): readonly string[] => BRIEF_GUIDES[side].tones;

/** SC-09. What a brand may pick, from the live channel register. */
export const channelOptions = (channels: readonly ChannelRegisterEntry[], model: BusinessModel): ChannelRegisterEntry[] =>
  selectableChannels(channels, model);

/** A brief may require the brand's own claims and corporate ones, while they can be selected. */
export function claimOptions<T extends Pick<Claim, 'brandId' | 'status' | 'expiresOn'>>(
  claims: readonly T[],
  brandId: string,
  today: string = TODAY,
): T[] {
  return claims.filter((c) => (c.brandId === '' || c.brandId === brandId) && isSelectableClaim(c, today));
}

export type BriefDraft = Pick<
  CreativeBrief,
  | 'title' | 'brandId' | 'productId' | 'campaignId' | 'side' | 'objective' | 'audience' | 'message'
  | 'proofPoint' | 'callToAction' | 'tone' | 'channelIds' | 'claimIds' | 'deadline'
>;

export function emptyBriefDraft(brandId = '', side: BriefSide = 'B2B'): BriefDraft {
  return {
    title: '', brandId, productId: '', campaignId: '', side, objective: '', audience: '', message: '',
    proofPoint: '', callToAction: '', tone: '', channelIds: [], claimIds: [], deadline: '',
  };
}

export function draftFromBrief(brief: CreativeBrief): BriefDraft {
  const {
    title, brandId, productId, campaignId, side, objective, audience, message,
    proofPoint, callToAction, tone, channelIds, claimIds, deadline,
  } = brief;
  return {
    title, brandId, productId, campaignId, side, objective, audience, message,
    proofPoint, callToAction, tone, channelIds, claimIds, deadline,
  };
}

/** A new brand can leave picks behind that it may not use, so they go when it changes. */
export function draftForBrand(draft: BriefDraft, brandId: string, side: BriefSide): BriefDraft {
  return { ...draft, brandId, side, productId: '', campaignId: '', tone: '', channelIds: [], claimIds: [] };
}

export interface BriefDraftContext {
  model: BusinessModel;
  productIds: readonly string[];
  campaigns: readonly Pick<Campaign, 'id' | 'brandId'>[];
  channels: readonly ChannelRegisterEntry[];
  claims: readonly Claim[];
  /** Set for an agency, whose briefs must sit on its assigned campaigns. */
  agencyCampaignIds?: ReadonlySet<string> | null;
  today?: string;
}

const REQUIRED_TEXT: readonly (readonly [keyof BriefDraft, string])[] = [
  ['title', 'Title'], ['objective', 'Objective'], ['audience', 'Audience'], ['message', 'Message'],
  ['callToAction', 'Call to action'],
];

/** A draft may save without a proof point. FR-6.1.01's block is at the stage change. */
export function validateBriefDraft(draft: BriefDraft, ctx: BriefDraftContext): DraftErrors {
  const errors: DraftErrors = {};
  for (const [key, label] of REQUIRED_TEXT) {
    if (String(draft[key]).trim() === '') errors[key] = `${label} is required.`;
  }
  if (!draft.brandId) errors.brandId = 'Brand is required.';
  if (ctx.productIds.length > 0 && !ctx.productIds.includes(draft.productId)) errors.productId = 'Link a product of this brand.';
  const campaign = ctx.campaigns.find((c) => c.id === draft.campaignId);
  if (!campaign || campaign.brandId !== draft.brandId) errors.campaignId = 'Link a campaign of this brand.';
  else if (ctx.agencyCampaignIds && !ctx.agencyCampaignIds.has(campaign.id)) errors.campaignId = 'This campaign is not assigned to your agency.';
  if (!sidesFor(ctx.model).includes(draft.side)) errors.side = `This brand cannot run a ${draft.side} brief.`;
  if (!toneOptions(draft.side).includes(draft.tone)) errors.tone = `Choose a ${BRIEF_GUIDES[draft.side].label.toLowerCase()} tone.`;
  if (draft.deadline === '') errors.deadline = 'Deadline is required.';

  const allowed = new Set(channelOptions(ctx.channels, ctx.model).map((c) => c.id));
  const refused = draft.channelIds.filter((id) => !allowed.has(id));
  if (draft.channelIds.length === 0) errors.channelIds = 'Choose at least one channel.';
  else if (refused.length > 0) {
    const names = refused.map((id) => ctx.channels.find((c) => c.id === id)?.name ?? id);
    errors.channelIds = `${names.join(', ')} cannot be selected for this brand.`;
  }

  for (const id of draft.claimIds) {
    const claim = ctx.claims.find((c) => c.id === id);
    if (!claim) errors.claimIds = `${id} is not in the claim library.`;
    else if (claim.brandId !== '' && claim.brandId !== draft.brandId) errors.claimIds = `${id} belongs to another brand.`;
    else errors.claimIds = errors.claimIds ?? claimBlockMessage(claim, ctx.today) ?? undefined;
  }
  return errors;
}

export function briefFromDraft(
  draft: BriefDraft,
  campaign: Pick<Campaign, 'businessUnitId' | 'regionIds'>,
  ownerStakeholderId: string,
): Omit<CreativeBrief, 'id'> {
  return {
    ...draft,
    businessUnitId: campaign.businessUnitId,
    regionIds: campaign.regionIds,
    ownerStakeholderId,
    stage: 'Draft',
    claimReview: { state: 'Awaiting review' },
  };
}

/** A review covers the claims it read, so changing them sends the brief back to legal. */
export function briefPatchFromDraft(
  before: CreativeBrief,
  draft: BriefDraft,
  campaign: Pick<Campaign, 'businessUnitId' | 'regionIds'>,
): Partial<CreativeBrief> {
  const sameClaims = before.claimIds.length === draft.claimIds.length && draft.claimIds.every((id) => before.claimIds.includes(id));
  return {
    ...draft,
    businessUnitId: campaign.businessUnitId,
    regionIds: campaign.regionIds,
    claimReview: sameClaims ? before.claimReview : { state: 'Awaiting review' },
  };
}

/** CRE-002. Why a brief that went to a lead waits. */
export const LEAD_APPROVAL_WAIT = "Waiting on the lead's approval.";
/** Report R37. What a specialist reads before the brief has been to their lead. */
export const LEAD_REVIEW_FIRST = 'Send this brief to your lead for review first: it moves to concept stage once the lead approves it.';
/** Report R37. A brief closes on evidence: at least one concept test has run on it. */
export const NO_TEST_TO_CLOSE = 'Run a concept test before closing: no test has run on this brief.';

/** FR-6.1.01. Everything stopping a draft reaching concept stage. A proof point comes first. */
export function moveToConceptBlockers(
  brief: CreativeBrief,
  claims: readonly Pick<Claim, 'id' | 'status' | 'expiresOn'>[],
  today: string = TODAY,
  /** Report R37. Who is moving it: a role that submits to a lead needs the lead's approval first. */
  actorRole?: string,
): string[] {
  if (brief.stage !== 'Draft') return ['This brief has already left the draft stage.'];
  const missing = brief.proofPoint.trim() === '' ? ['Add a proof point before moving to concept stage.'] : [];
  /* CRE-002 (Assumption): a brief sent to a lead moves on once the lead approves it. */
  const waiting = brief.leadReview && brief.leadReview.state !== 'Approved' ? [LEAD_APPROVAL_WAIT] : [];
  /* Report R37: a specialist's brief never skips its lead: with no review at all, it is sent first. */
  const unsent = !brief.leadReview && actorRole !== undefined && BRIEF_SUBMIT_ROLES.includes(actorRole as AppRole) ? [LEAD_REVIEW_FIRST] : [];
  const review = [...waiting, ...unsent];
  return [...missing, ...review, ...lapsedClaims(brief.claimIds, claims, today)];
}

/** A claim can lapse after it was picked. Each message says why it no longer stands. */
export function lapsedClaims(
  claimIds: readonly string[],
  claims: readonly Pick<Claim, 'id' | 'status' | 'expiresOn'>[],
  today: string = TODAY,
): string[] {
  return claimIds.flatMap((id) => {
    const claim = claims.find((c) => c.id === id);
    const blocked = claim ? claimBlockMessage(claim, today) : `${id} is not in the claim library.`;
    return blocked ? [blocked] : [];
  });
}

export const claimReviewNeeded = (brief: Pick<CreativeBrief, 'claimIds'>): boolean => brief.claimIds.length > 0;

/** GRD-007. Legal cannot clear a brief while a mandatory claim of it is withdrawn, expired or in review. */
export const clearBlockers = (
  brief: Pick<CreativeBrief, 'claimIds'>,
  claims: readonly Pick<Claim, 'id' | 'status' | 'expiresOn'>[],
  today: string = TODAY,
): string[] => lapsedClaims(brief.claimIds, claims, today);

/**
 * CRE-012. An active incident on the brief's brand, which Legal must acknowledge with a
 * note before clearing. Null when the brand has none.
 */
export function clearIncident<T extends { id: string; title: string; status: string; affectedBrandIds: readonly string[] }>(
  brief: Pick<CreativeBrief, 'brandId'>,
  incidents: readonly T[],
): T | null {
  return incidents.find((i) => i.status === 'Active' && i.affectedBrandIds.includes(brief.brandId)) ?? null;
}

export const clearIncidentText = (incident: { id: string; title: string }): string =>
  `${incident.id} (${incident.title}) is active on this brand and holds sends that lean on its claims. Clear anyway?`;

export function claimReviewPatch(state: 'Cleared' | 'Sent back', reviewerStakeholderId: string, note: string): ClaimReview {
  return { state, reviewerStakeholderId, reviewedOn: TODAY, note: note.trim() };
}

export const sendBackNoteError = (note: string): string | undefined =>
  note.trim() === '' ? 'Say what must change before the claims can clear.' : undefined;

/** FR-6.1.05. Everything stopping a brief closing. The decision record comes first. */
export function closeBlockers(
  brief: Pick<CreativeBrief, 'id' | 'stage' | 'decision' | 'claimIds' | 'claimReview'>,
  tests: readonly Pick<CreativeTest, 'briefId' | 'status'>[],
): string[] {
  if (brief.stage === 'Closed') return ['This brief is already closed.'];
  if (brief.stage === 'Draft') return ['A draft cannot close. Move it to concept stage first.', 'Record a decision before closing: no decision record exists.'];
  const blockers: string[] = [];
  if (!brief.decision) blockers.push('Record a decision before closing: no decision record exists.');
  if (claimReviewNeeded(brief) && brief.claimReview.state !== 'Cleared') blockers.push('Legal has not cleared the mandatory claims.');
  if (tests.some((t) => t.briefId === brief.id && t.status === 'Running')) blockers.push('A test on this brief is still running.');
  else if (!tests.some((t) => t.briefId === brief.id)) blockers.push(NO_TEST_TO_CLOSE);
  return blockers;
}

export type BriefProgress = 'Draft' | 'Concepts' | 'In test' | 'Results in' | 'Decided' | 'Closed';

export function briefProgress(
  brief: Pick<CreativeBrief, 'id' | 'stage' | 'decision'>,
  tests: readonly Pick<CreativeTest, 'briefId' | 'status'>[],
): BriefProgress {
  if (brief.stage === 'Closed') return 'Closed';
  if (brief.stage === 'Draft') return 'Draft';
  if (brief.decision) return 'Decided';
  const own = tests.filter((t) => t.briefId === brief.id);
  if (own.some((t) => t.status === 'Running')) return 'In test';
  return own.length > 0 ? 'Results in' : 'Concepts';
}

export interface BriefScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** The scope switcher, on the fields a brief carries. */
export function briefInScope(
  brief: Pick<CreativeBrief, 'brandId' | 'businessUnitId' | 'regionIds'>,
  scope: BriefScope,
): boolean {
  return (
    (!scope.brandId || brief.brandId === scope.brandId) &&
    (!scope.businessUnitId || brief.businessUnitId === scope.businessUnitId) &&
    (!scope.regionId || brief.regionIds.includes(scope.regionId))
  );
}

/* ------------------------------------------------------------------ */
/* FR-6.1.02 Concept board                                             */
/* ------------------------------------------------------------------ */

export const MAX_CONCEPTS = 5;

export type ConceptStatus = 'Draft' | 'In test' | 'Tested' | 'Chosen' | 'Not chosen';

export interface CreativeConcept {
  id: string;
  briefId: string;
  headline: string;
  rationale: string;
  /** Image or file name. Uploads are simulated, so a file is named, never stored. */
  fileName: string;
  /** Optional link to the managed asset the file is, which the decision form offers first. */
  assetId: string;
  /** CRE-006: a copy concept (headline and line) needs no file. */
  copyOnly?: boolean;
  status: ConceptStatus;
  /** CRE-003. "Visual needed": a Graphic Designer makes it, by a due date, and links the asset. */
  visual?: VisualRequest;
}

/** CRE-003. A visual asked of a Graphic Designer for one concept, and the asset it became. */
export interface VisualRequest {
  assigneeStakeholderId: string;
  requestedBy: string;
  /** ISO timestamp */
  requestedAt: string;
  /** ISO date */
  due: string;
  note: string;
  /** The asset the designer linked; it goes through its own approval in Asset operations. */
  assetId?: string;
  assetName?: string;
  deliveredAt?: string;
}

export const conceptsOf = <T extends Pick<CreativeConcept, 'id' | 'briefId'>>(briefId: string, concepts: readonly T[]): T[] =>
  concepts.filter((c) => c.briefId === briefId).sort((a, b) => a.id.localeCompare(b.id, DEFAULT_LOCALE));

export const SIXTH_CONCEPT_MESSAGE = `This brief already has ${MAX_CONCEPTS} concepts. The brief owner must remove one before another can be added.`;

/** FR-6.1.02. Why a concept cannot be added, or null when it can. */
export function conceptAddBlock(
  brief: Pick<CreativeBrief, 'id' | 'stage'>,
  concepts: readonly Pick<CreativeConcept, 'id' | 'briefId'>[],
): string | null {
  if (brief.stage === 'Draft') return 'Move this brief to concept stage before adding concepts.';
  if (brief.stage === 'Closed') return 'This brief is closed.';
  return conceptsOf(brief.id, concepts).length >= MAX_CONCEPTS ? SIXTH_CONCEPT_MESSAGE : null;
}

export type ConceptDraft = Pick<CreativeConcept, 'headline' | 'rationale' | 'fileName' | 'assetId' | 'copyOnly'>;

export const emptyConceptDraft = (): ConceptDraft => ({ headline: '', rationale: '', fileName: '', assetId: '' });

export function validateConceptDraft(draft: ConceptDraft): DraftErrors {
  const errors: DraftErrors = {};
  /* CRE-006: a copy concept is words only, so it names no file. */
  if (!draft.copyOnly && draft.fileName.trim() === '') errors.fileName = 'Name the image or file, or mark the concept copy only.';
  if (draft.headline.trim() === '') errors.headline = 'Headline is required.';
  if (draft.rationale.trim() === '') errors.rationale = 'Rationale is required.';
  return errors;
}

/** The tests a concept appears in, listed before a removal. */
export const conceptTestLinks = <T extends Pick<CreativeTest, 'conceptIds'>>(conceptId: string, tests: readonly T[]): T[] =>
  tests.filter((t) => t.conceptIds.includes(conceptId));

/** Why a concept cannot go, or null. Results keep the headline, so a finished test does not block. */
export function conceptRemoveBlock(
  concept: Pick<CreativeConcept, 'id'>,
  brief: Pick<CreativeBrief, 'decision'>,
  tests: readonly Pick<CreativeTest, 'conceptIds' | 'status'>[],
): string | null {
  if (brief.decision?.conceptId === concept.id) return 'This concept is the recorded decision and cannot be removed.';
  if (conceptTestLinks(concept.id, tests).some((t) => t.status === 'Running')) return 'This concept is in a running test and cannot be removed until results return.';
  return null;
}

/** CRE-007. A concept in a running test keeps the words and file that were tested. */
export const RUNNING_TEST_EDIT_MESSAGE = 'This concept is in a running test and cannot be changed until results return.';

export const conceptEditBlock = (
  concept: Pick<CreativeConcept, 'id'>,
  tests: readonly Pick<CreativeTest, 'conceptIds' | 'status'>[],
): string | null => (conceptTestLinks(concept.id, tests).some((t) => t.status === 'Running') ? RUNNING_TEST_EDIT_MESSAGE : null);

/** CRE-007. A new concept on a brief with a running test is not in that test, so the author is warned. */
export function runningTestWarning(
  brief: Pick<CreativeBrief, 'id'>,
  tests: readonly Pick<CreativeTest, 'id' | 'briefId' | 'status'>[],
): string | null {
  const running = tests.filter((t) => t.briefId === brief.id && t.status === 'Running').map((t) => t.id);
  return running.length > 0 ? `${brief.id} has a running test (${running.join(', ')}). New concepts are not in that test.` : null;
}

/* ------------------------------------------------------------------ */
/* FR-6.1.03 Test setup                                                */
/* ------------------------------------------------------------------ */

export const TEST_TYPES = ['Concept', 'Message', 'In-market'] as const;
export type TestType = (typeof TEST_TYPES)[number];

export const MEASURES = ['comprehension', 'distinctiveness', 'purchaseIntent'] as const;
export type Measure = (typeof MEASURES)[number];

export const MEASURE_LABELS: Record<Measure, string> = {
  comprehension: 'Comprehension',
  distinctiveness: 'Distinctiveness',
  purchaseIntent: 'Purchase intent',
};

/** Each measure's norm and the relative gap the sample must detect, in percent. */
export const MEASURE_PLAN: Record<Measure, { baselinePct: number; mdePct: number }> = {
  comprehension: { baselinePct: 70, mdePct: 15 },
  distinctiveness: { baselinePct: 40, mdePct: 25 },
  purchaseIntent: { baselinePct: 30, mdePct: 30 },
};

/** FR-6.1.03. The sample per concept the hardest chosen measure needs, at 80 percent power. */
export function minimumSample(measures: readonly Measure[]): number {
  return Math.max(0, ...measures.map((m) => requiredSamplePerArm(MEASURE_PLAN[m].baselinePct, MEASURE_PLAN[m].mdePct)));
}

/** FR-6.1.03. A warning, not a block: the owner of the risk may still choose to run it. */
export function sampleWarning(sampleSize: number, measures: readonly Measure[]): string | null {
  const minimum = minimumSample(measures);
  if (measures.length === 0 || sampleSize >= minimum) return null;
  const labels = measures.map((m) => MEASURE_LABELS[m].toLowerCase()).join(', ');
  return `${sampleSize} per concept is below the ${minimum} needed for ${labels}. A real difference may not reach significance.`;
}

/**
 * CRE-008. The shortfall in words: what the minimum buys. The hardest chosen measure sets it,
 * and its lead in points is the measure's norm times the relative gap it must detect.
 */
export function sampleShortfall(sampleSize: number, measures: readonly Measure[]): string | null {
  if (!sampleWarning(sampleSize, measures)) return null;
  const minimum = minimumSample(measures);
  const hardest = measures.find((m) => requiredSamplePerArm(MEASURE_PLAN[m].baselinePct, MEASURE_PLAN[m].mdePct) === minimum) ?? measures[0];
  const lead = Math.round((MEASURE_PLAN[hardest].baselinePct * MEASURE_PLAN[hardest].mdePct) / 100);
  const confidence = Math.round((1 - SIGNIFICANCE_ALPHA) * 100);
  return `Sample ${sampleSize} is below the ${minimum} needed for ${confidence}% confidence on a ${lead}-point lead in ${MEASURE_LABELS[hardest].toLowerCase()}.`;
}

/** Planning rates, in US dollars. No panel exists to quote one. */
export const COST_PER_COMPLETE: Record<BriefSide, number> = { B2B: 42, B2C: 9 };
const TYPE_COST: Record<TestType, { multiplier: number; setupFee: number }> = {
  Concept: { multiplier: 1, setupFee: 1500 },
  Message: { multiplier: 0.8, setupFee: 1000 },
  'In-market': { multiplier: 1.5, setupFee: 4000 },
};

export interface SampleCost {
  completes: number;
  perComplete: number;
  setupFee: number;
  total: number;
}

/** FR-6.1.03. Shown before launch. B2B respondents cost more to reach than B2C ones. */
export function estimateSampleCost(type: TestType, side: BriefSide, sampleSize: number, cells: number): SampleCost {
  const completes = Math.max(0, sampleSize) * Math.max(0, cells);
  const perComplete = COST_PER_COMPLETE[side] * TYPE_COST[type].multiplier;
  const setupFee = TYPE_COST[type].setupFee;
  return { completes, perComplete, setupFee, total: Math.round(setupFee + completes * perComplete) };
}

export type CreativeTestStatus = 'Running' | 'Results in';

/** One concept's answers. The headline is kept so a result outlives its concept. */
export interface TestCell {
  conceptId: string;
  headline: string;
  respondents: number;
  positives: Record<Measure, number>;
}

export interface CreativeTest {
  id: string;
  name: string;
  brandId: string;
  /** Empty for a test run for a positioning, which has no brief. */
  briefId: string;
  type: TestType;
  /** Per concept */
  sampleSize: number;
  targetSegmentId: string;
  /** Scenario coverage: concept tests run against the target persona. */
  personaId: string;
  measures: Measure[];
  /** The measure a winner is named on. */
  decisionMeasure: Measure;
  conceptIds: string[];
  side: BriefSide;
  estimatedCost: number;
  status: CreativeTestStatus;
  /** No panel exists, so this is always true. */
  simulated: true;
  /** Empty until results return. */
  cells: TestCell[];
  /** ISO dates */
  launchedOn: string;
  launchedByStakeholderId: string;
  resultsOn?: string;
  /** The `stp.conceptTests` record this run answers. */
  conceptTestId?: string;
  positioningId?: string;
}

export interface TestDraft {
  type: TestType;
  sampleSize: string;
  targetSegmentId: string;
  personaId: string;
  measures: Measure[];
  decisionMeasure: Measure;
  conceptIds: string[];
}

export function emptyTestDraft(conceptIds: string[] = []): TestDraft {
  return {
    type: 'Concept',
    sampleSize: String(minimumSample(MEASURES)),
    targetSegmentId: '',
    personaId: '',
    measures: [...MEASURES],
    decisionMeasure: 'purchaseIntent',
    conceptIds,
  };
}

export const sampleOf = (draft: Pick<TestDraft, 'sampleSize'>): number => {
  /* Whole digits only, so "0x10" or "1e7" is not read as a sample. */
  const text = String(draft.sampleSize).trim();
  if (!/^\d+$/.test(text)) return 0;
  const size = Number(text);
  return Number.isSafeInteger(size) && size > 0 ? size : 0;
};

/**
 * Report R32. The largest sample per concept a test launches with from here. A larger panel is
 * agreed with Consumer Insights and its budget approved first, so a typed slip of ten million
 * respondents (and a quarter of a billion in cost) never launches.
 */
export const MAX_SAMPLE_PER_CONCEPT = 5_000;

export const sampleLimitProblem = (sampleSize: number): string | null =>
  sampleSize > MAX_SAMPLE_PER_CONCEPT
    ? `Above ${MAX_SAMPLE_PER_CONCEPT.toLocaleString('en-US')} per concept a test is not launched here: agree the larger panel and its cost with Consumer Insights and the budget owner first.`
    : null;

/** A segment reaches a brief when it belongs to the brand or to nobody, and fits the side. */
export function segmentOptions<T extends Pick<TargetSegment, 'brandIds' | 'applies' | 'ownerBrandIds'>>(
  segments: readonly T[],
  brandId: string,
  side: BriefSide,
): T[] {
  return segments.filter(
    (s) => segmentOfBrand(s, brandId) && (s.applies === 'both' || s.applies === side),
  );
}

/** CRE-015. A segment a pack gives an owner brand is that brand's alone; otherwise a shared one fits every brand. */
export function segmentOfBrand(segment: Pick<TargetSegment, 'brandIds' | 'ownerBrandIds'>, brandId: string): boolean {
  if (segment.ownerBrandIds) return segment.ownerBrandIds.includes(brandId);
  return segment.brandIds.length === 0 || segment.brandIds.includes(brandId);
}

/** SC-06. A persona carries a business model, so a brief only offers its own side's. */
export const personaOptions = <T extends Pick<PersonaProfile, 'businessModel'>>(personas: readonly T[], side: BriefSide): T[] =>
  personas.filter((p) => p.businessModel === side);

/** `standalone` is a positioning's statement, a single cell with nothing to compare. */
export function validateTestDraft(draft: TestDraft, options: { standalone?: boolean } = {}): DraftErrors {
  const errors: DraftErrors = {};
  if (sampleOf(draft) === 0) errors.sampleSize = 'Enter a whole number above zero.';
  else {
    const tooLarge = sampleLimitProblem(sampleOf(draft));
    if (tooLarge) errors.sampleSize = tooLarge;
  }
  if (!draft.targetSegmentId) errors.targetSegmentId = 'Choose the target segment.';
  if (draft.type === 'Concept' && !draft.personaId) errors.personaId = 'A concept test needs a target persona.';
  if (draft.measures.length === 0) errors.measures = 'Choose at least one measure.';
  else if (!draft.measures.includes(draft.decisionMeasure)) errors.decisionMeasure = 'Name the winner on a chosen measure.';
  if (!options.standalone && draft.conceptIds.length < 2) errors.conceptIds = 'Choose at least two concepts to compare.';
  return errors;
}

export function testLaunchBlock(brief: Pick<CreativeBrief, 'stage'>): string | null {
  if (brief.stage === 'Draft') return 'Move this brief to concept stage before launching a test.';
  return brief.stage === 'Closed' ? 'This brief is closed.' : null;
}

export function testFromDraft(
  draft: TestDraft,
  link: Pick<CreativeTest, 'name' | 'brandId' | 'briefId' | 'side' | 'conceptTestId' | 'positioningId'>,
  launchedByStakeholderId: string,
): Omit<CreativeTest, 'id'> {
  const sampleSize = sampleOf(draft);
  const cells = Math.max(1, draft.conceptIds.length);
  return {
    ...link,
    type: draft.type,
    sampleSize,
    targetSegmentId: draft.targetSegmentId,
    personaId: draft.type === 'Concept' ? draft.personaId : '',
    measures: draft.measures,
    decisionMeasure: draft.decisionMeasure,
    conceptIds: draft.conceptIds,
    estimatedCost: estimateSampleCost(draft.type, link.side, sampleSize, cells).total,
    status: 'Running',
    simulated: true,
    cells: [],
    launchedOn: TODAY,
    launchedByStakeholderId,
  };
}

/* ------------------------------------------------------------------ */
/* FR-6.1.04 Results view                                              */
/* ------------------------------------------------------------------ */

const Z_95 = 1.959964;

export const fmtRate = (pct: number): string => `${pct.toFixed(1)}%`;

export interface RateView {
  ratePct: number;
  lowPct: number;
  highPct: number;
}

/** A share with its 95 percent interval, held inside 0 to 100. */
export function rateOf(cell: Pick<TestCell, 'respondents' | 'positives'>, measure: Measure): RateView {
  if (cell.respondents <= 0) return { ratePct: 0, lowPct: 0, highPct: 0 };
  const p = cell.positives[measure] / cell.respondents;
  const margin = Z_95 * Math.sqrt((p * (1 - p)) / cell.respondents);
  return {
    ratePct: p * 100,
    lowPct: Math.max(0, p - margin) * 100,
    highPct: Math.min(1, p + margin) * 100,
  };
}

export interface MeasureLead {
  leaderId: string;
  runnerUpId: string;
  /** Percentage points between leader and runner-up. */
  gapPts: number;
  /** The weakest of the leader's comparisons. */
  pValue: number;
  significant: boolean;
}

/**
 * The leader against every other concept, with `testResult`'s two-proportion test.
 * Picking the best of several inflates false wins, so the threshold is divided by
 * the number of comparisons. Fewer than two concepts is no comparison.
 */
export function measureLead(cells: readonly TestCell[], measure: Measure): MeasureLead | null {
  if (cells.length < 2) return null;
  const share = (c: TestCell) => (c.respondents > 0 ? c.positives[measure] / c.respondents : 0);
  const [leader, ...others] = [...cells].sort((a, b) => share(b) - share(a));
  const arm = (c: TestCell) => ({ exposed: c.respondents, conversions: c.positives[measure] });
  const compared = others.map((other) => testResult({ control: arm(other), treatment: arm(leader) }));
  const threshold = SIGNIFICANCE_ALPHA / others.length;
  return {
    leaderId: leader.conceptId,
    runnerUpId: others[0].conceptId,
    gapPts: (share(leader) - share(others[0])) * 100,
    pValue: Math.max(...compared.map((r) => r?.pValue ?? 1)),
    significant: compared.every((r) => r !== null && r.liftPct > 0 && r.pValue < threshold),
  };
}

/** FR-6.1.04. A concept id only when its lead on the decision measure is significant. */
export function winnerOf(test: Pick<CreativeTest, 'cells' | 'decisionMeasure'>): string | null {
  const lead = measureLead(test.cells, test.decisionMeasure);
  return lead?.significant ? lead.leaderId : null;
}

export function resultVerdict(test: CreativeTest): string {
  const lead = measureLead(test.cells, test.decisionMeasure);
  const measure = MEASURE_LABELS[test.decisionMeasure].toLowerCase();
  if (!lead) return 'A single statement has no comparison, so no winner applies.';
  const headline = test.cells.find((c) => c.conceptId === lead.leaderId)?.headline ?? lead.leaderId;
  const gap = `${lead.gapPts.toFixed(1)} points`;
  return lead.significant
    ? `${headline} leads on ${measure} by ${gap}, a significant difference at 95 percent confidence.`
    : `No winner: a lead of ${gap} on ${measure} is not significant at 95 percent confidence.`;
}

export type SimulatedShape = 'clear' | 'close';

const NORM: Record<Measure, number> = { comprehension: 72, distinctiveness: 41, purchaseIntent: 32 };
const CLEAR_LIFT: Record<Measure, number> = { comprehension: 12, distinctiveness: 14, purchaseIntent: 16 };

function simulatedRate(key: string, measure: Measure, base: number): number {
  return base + (stableFraction(`${key}-${measure}`) - 0.5) * 2;
}

/**
 * The labelled control's answers, the same every time for the same test. It sets the
 * rates only: whether a winner follows is still decided by `winnerOf` on the sample
 * launched, so a clear gap on a small sample can still end with no winner.
 */
export function simulateCells(
  test: Pick<CreativeTest, 'id' | 'sampleSize' | 'measures'>,
  concepts: readonly Pick<CreativeConcept, 'id' | 'headline'>[],
  shape: SimulatedShape,
): TestCell[] {
  const leader = Math.floor(stableFraction(`${test.id}-leader`) * concepts.length);
  return concepts.map((concept, index) => {
    const lift = (m: Measure) => (shape === 'clear' && index === leader ? CLEAR_LIFT[m] : 0);
    const count = (m: Measure) => Math.round((simulatedRate(`${test.id}-${concept.id}`, m, NORM[m] + lift(m)) / 100) * test.sampleSize);
    return {
      conceptId: concept.id,
      headline: concept.headline,
      respondents: test.sampleSize,
      positives: { comprehension: count('comprehension'), distinctiveness: count('distinctiveness'), purchaseIntent: count('purchaseIntent') },
    };
  });
}

export const resultsPatch = (cells: TestCell[]): Pick<CreativeTest, 'cells' | 'status' | 'resultsOn'> => ({
  cells, status: 'Results in', resultsOn: TODAY,
});

/* ------------------------------------------------------------------ */
/* FR-6.1.05 Decision record                                           */
/* ------------------------------------------------------------------ */

/** The reference the decision leaves on the asset in M6.3. */
export interface AssetDecisionRef {
  briefId: string;
  briefTitle: string;
  conceptId: string;
  conceptHeadline: string;
  reason: string;
  approverStakeholderId: string;
  decidedOn: string;
}

/** Adds to the shared record: optional, so other readers can ignore it. */
export interface CreativeAsset extends ManagedAsset {
  creativeDecisions?: AssetDecisionRef[];
}

/**
 * CRE-013. A concept or decision links only to an approved, in-date asset of the brief's
 * own brand. Another brand's asset is not offered even when it is shared for reuse: a
 * Silk Hair concept must never land on the Hearth Tea label at the centre of a crisis.
 */
export function decisionAssetOptions<T extends ManagedAsset>(
  assets: readonly T[],
  brandId: string,
  today: string = TODAY,
): T[] {
  return assets.filter((a) => a.brandId === brandId && assetStatusOf(a, today) === 'Approved');
}

export interface DecisionDraft {
  conceptId: string;
  reason: string;
  assetId: string;
}

/** Why no decision can be recorded on this brief, or null. */
export function decisionBlock(
  brief: Pick<CreativeBrief, 'id' | 'stage' | 'decision'>,
  concepts: readonly Pick<CreativeConcept, 'id' | 'briefId'>[],
  tests: readonly Pick<CreativeTest, 'id' | 'briefId' | 'status'>[] = [],
): string | null {
  if (brief.decision) return 'A decision is already recorded on this brief.';
  if (brief.stage !== 'Concept') return 'A decision needs a brief at concept stage.';
  if (conceptsOf(brief.id, concepts).length === 0) return 'Add a concept before recording a decision.';
  /* CRE-009: a decision follows the results, so it waits while a test on the brief runs. */
  const running = tests.find((t) => t.briefId === brief.id && t.status === 'Running');
  return running ? `Wait for ${running.id} results.` : null;
}

export function validateDecisionDraft(
  draft: DecisionDraft,
  conceptIds: readonly string[],
  assetIds: readonly string[],
): DraftErrors {
  const errors: DraftErrors = {};
  if (!conceptIds.includes(draft.conceptId)) errors.conceptId = 'Choose the concept.';
  if (draft.reason.trim() === '') errors.reason = 'Give the reason.';
  if (!assetIds.includes(draft.assetId)) errors.assetId = 'Name the asset this decision is saved to.';
  return errors;
}

export function decisionFromDraft(
  draft: DecisionDraft,
  concept: Pick<CreativeConcept, 'id' | 'headline'>,
  asset: Pick<ManagedAsset, 'id' | 'name'>,
  approverStakeholderId: string,
  testId: string,
): DecisionRecord {
  return {
    conceptId: concept.id,
    conceptHeadline: concept.headline,
    reason: draft.reason.trim(),
    approverStakeholderId,
    decidedOn: TODAY,
    assetId: asset.id,
    assetName: asset.name,
    testId,
  };
}

export function assetDecisionPatch(
  asset: Pick<CreativeAsset, 'creativeDecisions'>,
  brief: Pick<CreativeBrief, 'id' | 'title'>,
  decision: DecisionRecord,
): Pick<CreativeAsset, 'creativeDecisions'> {
  const { conceptId, conceptHeadline, reason, approverStakeholderId, decidedOn } = decision;
  return {
    creativeDecisions: [
      ...(asset.creativeDecisions ?? []),
      { briefId: brief.id, briefTitle: brief.title, conceptId, conceptHeadline, reason, approverStakeholderId, decidedOn },
    ],
  };
}

/** Whether the choice follows the evidence, said plainly on the form and the record. */
export function decisionEvidence(conceptId: string, test: CreativeTest | undefined): string {
  if (!test || test.cells.length === 0) return 'No test result stands behind this choice.';
  const winner = winnerOf(test);
  if (!winner) return `${test.id} produced no winner, so the reason carries this choice.`;
  return winner === conceptId ? `Matches the winner of ${test.id}.` : `Differs from the winner of ${test.id}, so the reason must explain why.`;
}

/** The newest test with results, which the decision form reads. */
export function latestResult<T extends Pick<CreativeTest, 'id' | 'briefId' | 'status'>>(briefId: string, tests: readonly T[]): T | undefined {
  return tests
    .filter((t) => t.briefId === briefId && t.status === 'Results in')
    .sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE))[0];
}

/* ------------------------------------------------------------------ */
/* FR-3.2.05 The positioning link                                      */
/* ------------------------------------------------------------------ */

/** The positioning's persona if it fits, since a concept test runs against the target persona. */
export function positioningTestDraft(
  record: Pick<ConceptTest, 'personaIds'>,
  targetSegmentId: string,
  personas: readonly Pick<PersonaProfile, 'id'>[],
): TestDraft {
  return {
    ...emptyTestDraft(),
    targetSegmentId,
    personaId: record.personaIds.find((id) => personas.some((p) => p.id === id)) ?? personas[0]?.id ?? '',
  };
}

/** The running test that answers a record, if there is one. */
export const runFor = <T extends Pick<CreativeTest, 'conceptTestId' | 'status'>>(record: Pick<ConceptTest, 'id'>, tests: readonly T[]): T | undefined =>
  tests.find((t) => t.conceptTestId === record.id && t.status === 'Running');

/** The statement as one cell, on the side of M3.2's pass mark the control asks for. */
export function simulateStatementCell(
  test: Pick<CreativeTest, 'id' | 'sampleSize' | 'positioningId' | 'decisionMeasure'>,
  statement: string,
  outcome: ConceptTestOutcome,
): TestCell {
  const base = CONCEPT_TEST_PASS_PCT + (outcome === 'Passed' ? 8 : -12);
  const count = (m: Measure) => {
    const rate = m === test.decisionMeasure ? base : NORM[m];
    return Math.round((simulatedRate(test.id, m, rate) / 100) * test.sampleSize);
  };
  return {
    conceptId: test.positioningId ?? test.id,
    headline: statement,
    respondents: test.sampleSize,
    positives: { comprehension: count('comprehension'), distinctiveness: count('distinctiveness'), purchaseIntent: count('purchaseIntent') },
  };
}

/** The measured share decides the outcome, against M3.2's own pass mark. */
export const statementOutcome = (ratePct: number): ConceptTestOutcome =>
  ratePct >= CONCEPT_TEST_PASS_PCT ? 'Passed' : 'Failed';

/**
 * What goes back to M3.2, through its own `simulatedResult` and `statusAfterResult`.
 * The share and the respondents are the ones this test measured, so the two records agree.
 */
export function positioningReturn(
  record: Pick<ConceptTest, 'id'>,
  positioningStatus: ApprovalState,
  cell: Pick<TestCell, 'respondents' | 'positives'>,
  measure: Measure,
): { testPatch: ReturnType<typeof simulatedResult>; status: ApprovalState } {
  const topBoxPct = Math.round(rateOf(cell, measure).ratePct * 10) / 10;
  const outcome = statementOutcome(topBoxPct);
  return {
    testPatch: { ...simulatedResult(record, outcome), topBoxPct, respondents: cell.respondents },
    status: statusAfterResult(positioningStatus, outcome),
  };
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface CreativeSeed {
  briefs: CreativeBrief[];
  concepts: CreativeConcept[];
  tests: CreativeTest[];
}

const ANGLES: Record<BriefSide, readonly { angle: string; rationale: string }[]> = {
  B2B: [
    { angle: 'the numbers your finance team will ask for', rationale: 'Leads with the return, so the business case is the first thing a buying committee sees.' },
    { angle: 'proven in production', rationale: 'Puts the technical proof up front for evaluators who distrust claims without evidence.' },
    { angle: 'payback you can model', rationale: 'Turns the ROI into something a buyer can test against their own figures.' },
    { angle: 'built the way your engineers work', rationale: 'Speaks to the technical evaluator and shows how it fits the existing stack.' },
    { angle: 'risk, measured', rationale: 'Frames the decision as lower risk, which is what procurement has to defend.' },
  ],
  B2C: [
    { angle: 'feel the difference from day one', rationale: 'Leads with the feeling, so the benefit lands in a single look.' },
    { angle: 'more of what you love', rationale: 'Ties the benefit to everyday moments people already enjoy.' },
    { angle: 'the easy choice', rationale: 'Takes away effort, which is the main reason people put this off.' },
    { angle: 'made for real life', rationale: 'Warm and familiar, built around how people actually live.' },
    { angle: 'small change, big smile', rationale: 'A light, emotional promise that is easy to remember and repeat.' },
  ],
};

const CTA_SEEDS: Record<BriefSide, string> = { B2B: 'Book a technical briefing', B2C: 'Try it today' };

function isoFromToday(days: number): string {
  return new Date(Date.parse(TODAY) + days * 86_400_000).toISOString().slice(0, 10);
}

function sideOf(model: BusinessModel, id: string): BriefSide {
  if (model !== 'mixed') return model;
  return stableFraction(`${id}-side`) < 0.5 ? 'B2B' : 'B2C';
}

function ownerFor(db: SeedDB, brandId: string, authorId: string): string {
  const isOwner = (id: string) => {
    const person = db.stakeholders.find((s) => s.id === id);
    return person !== undefined && BRIEF_OWNER_ROLES.includes(person.role) && person.brandIds.includes(brandId);
  };
  if (isOwner(authorId)) return authorId;
  const holders = BRIEF_OWNER_ROLES.flatMap((role) => db.stakeholders.filter((s) => s.role === role));
  return (holders.find((s) => s.brandIds.includes(brandId)) ?? holders[0] ?? db.stakeholders[0]).id;
}

/** The product a brief is about: its campaign's link, or one its title names. */
function namedProduct(brief: Pick<CreativeBrief, 'title' | 'campaignId'>, edb: EnterpriseDB): Product | undefined {
  const linked = edb.campaignProducts.find((l) => l.id === brief.campaignId)?.productId;
  return edb.products.find((p) => p.id === linked) ?? edb.products.find((p) => brief.title.includes(p.name));
}

/** CRE-005. A company's own brief and concept texts, where the generated ones read wrong. */
const BRIEF_TEXTS: Partial<Record<DemoPackId, Readonly<Record<string, CreativeBriefText>>>> = { cpg: creativeBriefTexts };
const CONCEPT_TEXTS: Partial<Record<DemoPackId, Readonly<Record<string, CreativeConceptText>>>> = { cpg: creativeConceptTexts };

function buildBriefs(db: SeedDB, edb: EnterpriseDB, pack: DemoPackId): CreativeBrief[] {
  const market = getBrandMarketSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  return db.briefs.map((seed, index): CreativeBrief => {
    const campaign = db.campaigns.find((c) => c.id === seed.campaignId) as Campaign;
    const brandId = campaign.brandId;
    const model = businessModelOf(brandId, edb);
    const own = BRIEF_TEXTS[pack]?.[seed.id];
    const side = own?.side && sidesFor(model).includes(own.side) ? own.side : sideOf(model, seed.id);
    const claims = claimOptions(market.claims, brandId);
    const brandClaim = claims.find((c) => c.brandId === brandId) ?? claims[0];
    const segments = segmentOptions(market.targetSegments, brandId, side);
    const offered = channelOptions(channels, model).filter((c) => c.applies === 'both' || c.applies === side);
    const ordered = [...offered].sort((a, b) => Number(b.applies === side) - Number(a.applies === side));
    return {
      id: seed.id,
      title: seed.title,
      brandId,
      productId: namedProduct(seed, edb)?.id ?? edb.products.find((p) => p.brandId === brandId)?.id ?? '',
      campaignId: campaign.id,
      businessUnitId: campaign.businessUnitId,
      regionIds: campaign.regionIds,
      ownerStakeholderId: ownerFor(db, brandId, seed.authorStakeholderId),
      side,
      objective: seed.objective,
      audience: own?.audience ?? segments[index % Math.max(1, segments.length)]?.name ?? seed.title,
      message: seed.keyMessages[0] ?? seed.objective,
      proofPoint: brandClaim?.wording ?? seed.keyMessages[1] ?? seed.objective,
      callToAction: own?.callToAction ?? CTA_SEEDS[side],
      tone: BRIEF_GUIDES[side].tones[0],
      channelIds: ordered.slice(0, 3).map((c) => c.id),
      claimIds: brandClaim ? [brandClaim.id] : [],
      deadline: isoFromToday(10 + (index % 6) * 7),
      stage: seed.status === 'Approved' ? 'Concept' : 'Draft',
      claimReview: { state: 'Awaiting review' },
    };
  });
}

/** Three briefs on a brand the first analyst and director both hold, so every role can act. */
function pickDemoBriefs(briefs: CreativeBrief[], db: SeedDB): [CreativeBrief, CreativeBrief, CreativeBrief] {
  const holds = (role: AppRole, brandId: string) => db.stakeholders.find((s) => s.role === role)?.brandIds.includes(brandId) ?? false;
  const shared = briefs.filter((b) => holds(TEST_ANALYST_ROLE, b.brandId) && holds(CREATIVE_DIRECTOR_ROLE, b.brandId));
  const pool = [...shared, ...briefs.filter((b) => !shared.includes(b))];
  const assigned = agencyScopeForRole(db, 'Agency User')?.campaignIds;
  /* An agency's brief first, so that role opens on a full board. */
  const winner = pool.find((b) => assigned?.has(b.campaignId)) ?? pool[0];
  const rest = pool.filter((b) => b !== winner);
  const noProof = rest.find((b) => b.stage === 'Draft') ?? rest[rest.length - 1];
  const close = rest.filter((b) => b !== noProof)[0];
  return [winner, noProof, close];
}

function buildConcepts(
  brief: CreativeBrief,
  count: number,
  firstNumber: number,
  subject: string,
  assets: readonly ManagedAsset[],
): CreativeConcept[] {
  /* The brand's own files first, so a corporate file is only ever the fallback. */
  const offered = [...decisionAssetOptions(assets, brief.brandId)].sort(
    (a, b) => Number(b.brandId === brief.brandId) - Number(a.brandId === brief.brandId),
  );
  return ANGLES[brief.side].slice(0, count).map(({ angle, rationale }, index): CreativeConcept => {
    const asset = offered[index % Math.max(1, offered.length)];
    return {
      id: `CON-${String(firstNumber + index).padStart(3, '0')}`,
      briefId: brief.id,
      headline: `${subject}: ${angle}`,
      rationale,
      fileName: asset?.name ?? `${brief.id.toLowerCase()}-concept-${index + 1}.png`,
      assetId: asset?.id ?? '',
      status: 'Draft',
    };
  });
}

const SEED_SAMPLE = 500;

/** Rates in percent. The second concept leads by far more than chance on the first set. */
const CLEAR_RATES: readonly Record<Measure, number>[] = [
  { comprehension: 71, distinctiveness: 39, purchaseIntent: 30 },
  { comprehension: 83, distinctiveness: 54, purchaseIntent: 47 },
  { comprehension: 70, distinctiveness: 41, purchaseIntent: 29 },
];
const CLOSE_RATES: readonly Record<Measure, number>[] = [
  { comprehension: 74, distinctiveness: 43, purchaseIntent: 33 },
  { comprehension: 75, distinctiveness: 44, purchaseIntent: 34 },
  { comprehension: 73, distinctiveness: 42, purchaseIntent: 32 },
];

function seededCells(concepts: readonly CreativeConcept[], rates: readonly Record<Measure, number>[]): TestCell[] {
  return concepts.map((concept, index) => {
    const count = (m: Measure) => Math.round((rates[index][m] / 100) * SEED_SAMPLE);
    return {
      conceptId: concept.id,
      headline: concept.headline,
      respondents: SEED_SAMPLE,
      positives: { comprehension: count('comprehension'), distinctiveness: count('distinctiveness'), purchaseIntent: count('purchaseIntent') },
    };
  });
}

function seededTest(
  id: string,
  brief: CreativeBrief,
  type: TestType,
  concepts: readonly CreativeConcept[],
  sampleSize: number,
  target: { segmentId: string; personaId: string; launchedBy: string },
  rates?: readonly Record<Measure, number>[],
): CreativeTest {
  return {
    id,
    name: `${type} test: ${brief.title}`,
    brandId: brief.brandId,
    briefId: brief.id,
    type,
    sampleSize,
    targetSegmentId: target.segmentId,
    personaId: type === 'Concept' ? target.personaId : '',
    measures: [...MEASURES],
    decisionMeasure: 'purchaseIntent',
    conceptIds: concepts.map((c) => c.id),
    side: brief.side,
    estimatedCost: estimateSampleCost(type, brief.side, sampleSize, concepts.length).total,
    status: rates ? 'Results in' : 'Running',
    simulated: true,
    cells: rates ? seededCells(concepts, rates) : [],
    launchedOn: isoFromToday(rates ? -21 : -2),
    launchedByStakeholderId: target.launchedBy,
    ...(rates ? { resultsOn: isoFromToday(-14) } : {}),
  };
}

function build(pack: DemoPackId): CreativeSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const market = getBrandMarketSeed(pack);
  const { assets } = getChannelCreativeSeed(pack);
  const built = buildBriefs(db, edb, pack);
  const [winner, noProof, close] = pickDemoBriefs(built, db);
  const legalId = db.stakeholders.find((s) => s.role === CLAIMS_REVIEWER_ROLE)?.id ?? db.stakeholders[0].id;
  const analystId = db.stakeholders.find((s) => s.role === TEST_ANALYST_ROLE)?.id ?? db.stakeholders[0].id;

  const briefs = built.map((brief): CreativeBrief => {
    if (brief === noProof) return { ...brief, stage: 'Draft', proofPoint: '' };
    if (brief === winner) {
      return { ...brief, stage: 'Concept', claimReview: { state: 'Cleared', reviewerStakeholderId: legalId, reviewedOn: isoFromToday(-10), note: '' } };
    }
    if (brief === close) {
      return {
        ...brief,
        stage: 'Concept',
        claimReview: { state: 'Sent back', reviewerStakeholderId: legalId, reviewedOn: isoFromToday(-5), note: 'Add the source and date beside the claim wording.' },
      };
    }
    return brief;
  });

  /* A brief about no product in particular reads better under the brand name. */
  const subject = (brief: CreativeBrief) =>
    namedProduct(brief, edb)?.name ?? db.brands.find((b) => b.id === brief.brandId)?.name ?? brief.title;
  const own = (c: CreativeConcept): CreativeConcept => ({ ...c, ...CONCEPT_TEXTS[pack]?.[c.id] });
  const winnerConcepts = buildConcepts(winner, MAX_CONCEPTS, 1, subject(winner), assets).map(own);
  const closeConcepts = buildConcepts(close, 3, MAX_CONCEPTS + 1, subject(close), assets).map(own);

  const targetFor = (brief: CreativeBrief) => {
    /* CRE-005: the brand's own segment first, so a Silk Hair test targets hair shoppers. */
    const offered = segmentOptions(market.targetSegments, brief.brandId, brief.side);
    const segment = offered.find((s) => s.brandIds.includes(brief.brandId)) ?? offered[0];
    const personas = personaOptions(market.personas, brief.side);
    const persona = personas.find((p) => segment?.personaIds.includes(p.id)) ?? personas[0];
    return { segmentId: segment?.id ?? '', personaId: persona?.id ?? '', launchedBy: analystId };
  };
  const tested = winnerConcepts.slice(0, 3);
  const inMarket = closeConcepts.slice(0, 2);
  const tests = [
    seededTest('CTS-001', winner, 'Concept', tested, SEED_SAMPLE, targetFor(winner), CLEAR_RATES),
    seededTest('CTS-002', close, 'Message', closeConcepts, SEED_SAMPLE, targetFor(close), CLOSE_RATES),
    /* Below the minimum on purpose, so the warning has a seeded case. */
    seededTest('CTS-003', close, 'In-market', inMarket, 150, targetFor(close)),
  ];

  const statusOf = (concept: CreativeConcept): ConceptStatus => {
    if (inMarket.includes(concept)) return 'In test';
    return tested.includes(concept) || closeConcepts.includes(concept) ? 'Tested' : 'Draft';
  };
  const concepts = [...winnerConcepts, ...closeConcepts].map((c) => ({ ...c, status: statusOf(c) }));
  return { briefs, concepts, tests };
}

/* ------------------------------------------------------------------ */
/* CRE-011: each role's own queue on the Briefs & testing tiles        */
/* ------------------------------------------------------------------ */

export interface CreativeQueueTile {
  name: string;
  definition: string;
  count: number;
  /** ISO date of the nearest deadline among the counted briefs, when it matters. */
  nextDue?: string;
}

/**
 * CRE-011. An author (a role that sends briefs to a lead) sees what waits on their lead and
 * what came back; the Creative Lead sees what waits on their decision. Anyone else: null,
 * and the page keeps its four module tiles.
 */
export function creativeQueueTiles(
  actor: { id: string; role: AppRole },
  briefs: readonly CreativeBrief[],
  tests: readonly Pick<CreativeTest, 'briefId' | 'status'>[],
  today: string = TODAY,
): CreativeQueueTile[] | null {
  const open = briefs.filter((b) => b.stage !== 'Closed');
  if (BRIEF_SUBMIT_ROLES.includes(actor.role)) {
    const mine = open.filter((b) => b.ownerStakeholderId === actor.id || b.leadReview?.submittedBy === actor.id);
    const weekEnd = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
    return [
      { name: 'Briefs waiting on my lead', definition: 'Your briefs sent for review that your lead has not decided.', count: mine.filter((b) => b.leadReview?.state === 'Waiting').length },
      { name: 'Returned to me with a note', definition: 'Your briefs your lead sent back, or whose claims Legal sent back.', count: mine.filter((b) => b.leadReview?.state === 'Changes requested' || b.claimReview.state === 'Sent back').length },
      { name: 'Claim wording needing a source', definition: 'Your briefs whose mandatory claim was sent back or withdrawn, so the wording needs a source or another claim.', count: mine.filter((b) => b.claimReview.state === 'Sent back' || b.claimReview.state === 'Claim withdrawn').length },
      { name: 'Deadlines this week', definition: 'Your open briefs due in the next seven days.', count: mine.filter((b) => b.deadline >= today && b.deadline <= weekEnd).length },
    ];
  }
  if (actor.role === 'Creative Lead') {
    const deciding = open.filter((b) => b.stage === 'Concept' && !b.decision && tests.some((t) => t.briefId === b.id && t.status === 'Results in'));
    const nextDue = deciding.map((b) => b.deadline).sort()[0];
    return [
      { name: 'Concepts waiting on my decision', definition: 'Briefs with test results in and no decision record.', count: deciding.length, ...(nextDue ? { nextDue } : {}) },
      { name: 'Hand-overs from my team', definition: 'Briefs your team sent you for review.', count: open.filter((b) => b.leadReview?.state === 'Waiting' && b.leadReview.leadStakeholderId === actor.id).length },
      { name: 'Claims awaiting legal', definition: 'Open briefs whose mandatory claims Legal has not reviewed.', count: open.filter((b) => b.claimIds.length > 0 && b.claimReview.state === 'Awaiting review').length },
    ];
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* CRE-014 / IDEA-003: one brief store                                 */
/* ------------------------------------------------------------------ */

/**
 * Briefs & testing holds the briefs; the campaign page and every other reader of the
 * graph's `briefs` see them through this view. A seeded brief keeps its campaign-side
 * record (status and approval); a brief made later exists only in the creative store.
 */
export function campaignBriefsWith(stored: readonly Brief[], creative: readonly CreativeBrief[]): Brief[] {
  const known = new Set(stored.map((b) => b.id));
  const added = creative.filter((b) => !known.has(b.id)).map((b): Brief => ({
    id: b.id,
    title: b.title,
    objective: b.objective,
    keyMessages: b.message.trim() ? [b.message] : [],
    campaignId: b.campaignId,
    authorStakeholderId: b.ownerStakeholderId,
    status: b.stage !== 'Draft' || b.leadReview?.state === 'Approved' ? 'Approved' : b.leadReview?.state === 'Waiting' ? 'In Review' : 'Draft',
    createdAt: `${TODAY}T00:00:00.000Z`,
    updatedAt: `${TODAY}T00:00:00.000Z`,
  }));
  return added.length > 0 ? [...stored, ...added] : [...stored];
}

/**
 * CRE-014. The draft brief a new campaign starts with (Promote, or a plan line), written to
 * the creative store so Briefs & testing lists it. The owner fills the rest in the brief form.
 */
export function campaignStarterBrief(
  campaign: Pick<Campaign, 'id' | 'brandId' | 'businessUnitId' | 'regionIds'>,
  text: { title: string; objective: string },
  ownerStakeholderId: string,
  edb: EnterpriseDB = getEnterpriseDB(),
): Omit<CreativeBrief, 'id'> {
  const sides = sidesFor(businessModelOf(campaign.brandId, edb));
  /* A brief from a consumer idea or plan line starts on the consumer side when the brand has one. */
  const side: BriefSide = sides.includes('B2C') ? 'B2C' : sides[0];
  const draft: BriefDraft = {
    ...emptyBriefDraft(campaign.brandId, side),
    title: text.title,
    objective: text.objective,
    campaignId: campaign.id,
    productId: edb.products.find((p) => p.brandId === campaign.brandId)?.id ?? '',
    tone: BRIEF_GUIDES[side].tones[0],
  };
  return briefFromDraft(draft, campaign, ownerStakeholderId);
}

const cache = new Map<DemoPackId, CreativeSeed>();

export function getCreativeSeed(pack: DemoPackId = activeDemoPackId()): CreativeSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertCreativeLinks(seed: CreativeSeed, db: SeedDB, edb: EnterpriseDB, pack: DemoPackId): string[] {
  const problems: string[] = [];
  const has = <T extends { id: string }>(rows: readonly T[], id: string): boolean => rows.some((row) => row.id === id);
  const market = getBrandMarketSeed(pack);
  const { channels, assets } = getChannelCreativeSeed(pack);
  for (const brief of seed.briefs) {
    if (!has(db.brands, brief.brandId)) problems.push(`${brief.id} -> brand`);
    if (!has(db.campaigns, brief.campaignId)) problems.push(`${brief.id} -> campaign`);
    if (brief.productId && !has(edb.products, brief.productId)) problems.push(`${brief.id} -> product`);
    if (!has(db.stakeholders, brief.ownerStakeholderId)) problems.push(`${brief.id} -> owner`);
    for (const id of brief.channelIds) if (!has(channels, id)) problems.push(`${brief.id} -> channel ${id}`);
    for (const id of brief.claimIds) if (!has(market.claims, id)) problems.push(`${brief.id} -> claim ${id}`);
  }
  for (const concept of seed.concepts) {
    if (!has(seed.briefs, concept.briefId)) problems.push(`${concept.id} -> brief`);
    if (concept.assetId && !has(assets, concept.assetId)) problems.push(`${concept.id} -> asset`);
  }
  for (const test of seed.tests) {
    if (!has(seed.briefs, test.briefId)) problems.push(`${test.id} -> brief`);
    if (!has(market.targetSegments, test.targetSegmentId)) problems.push(`${test.id} -> segment`);
    if (test.personaId && !has(market.personas, test.personaId)) problems.push(`${test.id} -> persona`);
    for (const id of test.conceptIds) if (!has(seed.concepts, id)) problems.push(`${test.id} -> concept ${id}`);
  }
  return problems;
}
