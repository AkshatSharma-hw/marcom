/**
 * FR-4.2.02 and SC-05. The claim status list has no draft, so a new claim or an
 * override waits here until the Creative Lead, the VP of Brand and Claims Counsel
 * have all approved it. Only then does it enter the claim library, and so the asset
 * forms. The seeded requests fill in the B2B and B2C claim
 * categories that the shared seed's claims do not reach.
 */

import type { DecisionEvent } from "@/lib/notify";
import { reasonProblem } from '@/lib/decisionConfirm';
import { getPackDB } from '@/data/seed';
import { claimRequests as cpgClaimRequests } from '@/data/seed/packs/cpg/claims';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import type { AppRole, Notification, SeedDB, Stakeholder } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import {
  CLAIM_SIGNERS, OWN_DECISION_REFUSAL, allSigned, isOwnDecision, narrowestHolder, signOffBlock, stillToSign, type SignOff,
} from './orgApproval';
import { getBrandMarketSeed, type BrandMarketSeed, type Claim } from './brandMarket';
import {
  GOVERNANCE_LEAD_ROLE, LEGAL_REVIEWER_ROLE, canApproveClaim, canChangeClaim, canManageClaims, claimCategoriesFor, claimCategoryOf,
  claimStatusOf, claimWordingKey, greenHitMessage, overrideBlock, renewBlock, scanGreenWording, validateRenewal,
  type ClaimCategory, type ClaimRecord,
} from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import type { DraftErrors } from './programs';
import type { BusinessModel, EnterpriseDB } from './types';
import { brandLabel } from '@/data/enterprise/accessUsers';

/**
 * R15 and R47. 'Applicability' widens or narrows where an approved claim holds, and 'Renewal'
 * approves a lapsed claim again: both change a library claim, so both take the signers' route.
 */
export type ClaimRequestKind = 'New claim' | 'Override' | 'Applicability' | 'Renewal';
export type ClaimRequestStatus = 'In review' | 'Approved' | 'Rejected';

export interface ClaimRequest {
  id: string;
  kind: ClaimRequestKind;
  overridesClaimId?: string;
  wording: string;
  brandId: string;
  category: ClaimCategory;
  proofLink: string;
  markets: string[];
  personaIds: string[];
  expiresOn: string;
  requestedByStakeholderId: string;
  requestedOn: string;
  status: ClaimRequestStatus;
  decidedByStakeholderId?: string;
  claimId?: string;
  /** Who has approved so far, out of `CLAIM_ROUTE`. */
  signOffs?: SignOff[];
  /** Set when the claim is for one product rather than the whole brand. */
  productId?: string;
  /** The claim's id in the company's own claims register, e.g. CL-2026-012. */
  sourceRef?: string;
  /** WF-003. Why it was rejected, when the signer said. */
  decisionNote?: string;
  /** R15, R47. The library claim an applicability change or a renewal changes. */
  changesClaimId?: string;
  /** R47. Why the claim is renewed, from the person who raised it. */
  reason?: string;
}

/** R15, R47. A request that changes a claim already in the library rather than adding one. */
export const changesLibraryClaim = (request: Pick<ClaimRequest, 'kind'>): boolean =>
  request.kind === 'Applicability' || request.kind === 'Renewal';

export type ClaimRequestDraft = Pick<
  ClaimRequest,
  'kind' | 'overridesClaimId' | 'wording' | 'brandId' | 'proofLink' | 'markets' | 'personaIds' | 'expiresOn'
> & { category: ClaimCategory | '' };

export function emptyClaimDraft(brandId: string): ClaimRequestDraft {
  return { kind: 'New claim', wording: '', brandId, category: '', proofLink: '', markets: [], personaIds: [], expiresOn: '' };
}

export function overrideDraft(claim: ClaimRecord, brandId: string, edb: EnterpriseDB): ClaimRequestDraft {
  const category = claimCategoryOf(claim, edb);
  return {
    kind: 'Override',
    overridesClaimId: claim.id,
    wording: claim.wording,
    brandId,
    /* A corporate claim's category may not exist for this brand's business model. */
    category: claimCategoriesFor(businessModelOf(brandId, edb)).includes(category) ? category : '',
    proofLink: claim.proofLink,
    markets: [...claim.markets],
    personaIds: [...claim.personaIds],
    expiresOn: claim.expiresOn,
  };
}

/**
 * R49. Why this wording cannot be proposed as a new claim, or null. The exact words of a
 * withdrawn claim come back only through a renewal by the signers, never as a fresh request;
 * and wording already in the library, or already waiting on signatures, is not asked twice.
 * Case, spacing, punctuation and invisible characters do not make two wordings different.
 */
export function wordingReuseBlock(
  wording: string,
  brandId: string,
  ctx: { claims: readonly ClaimRecord[]; requests?: readonly Pick<ClaimRequest, 'id' | 'wording' | 'brandId' | 'status'>[]; today?: string },
  exceptClaimId?: string,
): string | null {
  const key = claimWordingKey(wording);
  if (!key) return null;
  const today = ctx.today ?? TODAY;
  const said = `"${wording.trim()}"`;
  const same = ctx.claims.filter((c) => c.id !== exceptClaimId && claimWordingKey(c.wording) === key);
  const withdrawn = same.find((c) => claimStatusOf(c, today) === 'Withdrawn');
  if (withdrawn) {
    const when = withdrawn.withdrawal ? ` on ${fmtDate(withdrawn.withdrawal.at)} (${withdrawn.withdrawal.reason.replace(/[.!?]+$/, '')})` : '';
    return `${said} is the wording of ${withdrawn.id}, withdrawn${when}. It cannot be proposed again as new: Claims Counsel renews ${withdrawn.id} through the signers once new evidence is in, or change the wording.`;
  }
  const held = same.find((c) => c.brandId === brandId || c.brandId === '');
  if (held) {
    const status = claimStatusOf(held, today);
    const next = status === 'Expired' ? `Renew ${held.id} instead.` : 'Override or change it instead of proposing it again.';
    return `${said} is already ${held.id} in the claim library (${status.toLowerCase()}). ${next}`;
  }
  const open = ctx.requests?.find((r) => r.status === 'In review' && r.brandId === brandId && claimWordingKey(r.wording) === key);
  return open ? `${said} is already waiting on signatures as ${open.id}.` : null;
}

/**
 * R50. What a signer is told about a request's wording: each piece of green wording and what
 * POL-004 asks of it. Empty when the wording makes no environmental claim.
 */
export const claimRequestFlags = (request: Pick<ClaimRequest, 'wording'>): string[] =>
  scanGreenWording(request.wording).map(greenHitMessage);

export function validateClaimRequest(
  draft: ClaimRequestDraft,
  ctx: {
    claims: readonly ClaimRecord[];
    actorBrandIds: readonly string[];
    edb: EnterpriseDB;
    today?: string;
    /** R49. Open requests, so the same wording is not asked twice. */
    requests?: readonly Pick<ClaimRequest, 'id' | 'wording' | 'brandId' | 'status'>[];
  },
): DraftErrors {
  const errors: DraftErrors = {};
  const today = ctx.today ?? TODAY;
  if (!ctx.actorBrandIds.includes(draft.brandId)) errors.brandId = 'Choose a brand you are assigned to.';
  if (draft.kind === 'Override') {
    const claim = ctx.claims.find((c) => c.id === draft.overridesClaimId);
    errors.override = claim ? (overrideBlock(claim, draft.brandId) ?? undefined) : 'The claim to override is not in the library.';
    if (claim && !errors.override && claimWordingKey(draft.wording) === claimWordingKey(claim.wording)) errors.wording = 'Change the wording to override this claim.';
  }
  if (!draft.wording.trim()) errors.wording = 'Enter the claim wording.';
  else errors.wording ??= wordingReuseBlock(draft.wording, draft.brandId, { ...ctx, today }, draft.overridesClaimId) ?? undefined;
  const categories = draft.brandId ? claimCategoriesFor(businessModelOf(draft.brandId, ctx.edb)) : [];
  const [green] = scanGreenWording(draft.wording);
  if (!draft.category) errors.category = 'Choose a category.';
  else if (draft.brandId && !categories.includes(draft.category)) {
    errors.category = 'This category does not apply to the brand\'s business model.';
  } else if (green && draft.category !== 'Environmental' && categories.includes('Environmental')) {
    /* R50: green wording is an environmental claim, so it is filed and signed as one. */
    errors.category = `${greenHitMessage(green)} Choose the Environmental category.`;
  }
  if (!draft.proofLink.startsWith('/')) errors.proofLink = 'Enter the in-app path to the proof, starting with /.';
  if (draft.markets.length === 0) errors.markets = 'Choose at least one market where the claim is valid.';
  if (draft.expiresOn <= today) errors.expiresOn = 'Choose an expiry date after today.';
  return errors;
}

export function requestFromDraft(draft: ClaimRequestDraft, actorId: string): Omit<ClaimRequest, 'id'> {
  return {
    ...draft,
    category: draft.category as ClaimCategory,
    wording: draft.wording.trim(),
    requestedByStakeholderId: actorId,
    requestedOn: TODAY,
    status: 'In review',
  };
}

export interface ClaimActor {
  id: string;
  role: AppRole;
  brandIds: readonly string[];
}

/**
 * GRD-001 and WF-003. One route for every claim, as the propose dialog promises: the
 * document's two signers, a Creative Lead and then the VP of Brand, and Claims Counsel
 * last. Each signs once and in that order, so Counsel never signs alone or ahead of the
 * brand, and the claim enters the library only once all three have.
 */
export const CLAIM_ROUTE: readonly string[] = [...CLAIM_SIGNERS, LEGAL_REVIEWER_ROLE];

/** How a step reads on screen: Legal's step is the claims counsel's. */
export const claimStepLabel = (role: string): string => (role === LEGAL_REVIEWER_ROLE ? 'Claims Counsel' : role);

/** "the Creative Lead, the VP of Brand and Claims Counsel" */
export const CLAIM_ROUTE_TEXT = `the ${CLAIM_SIGNERS.join(', the ')} and ${claimStepLabel(LEGAL_REVIEWER_ROLE)}`;

/** WF-003. The role whose signature an open request waits on next, or null once decided. */
export function nextClaimSigner(request: Pick<ClaimRequest, 'status' | 'signOffs'>): string | null {
  if (request.status !== 'In review') return null;
  return stillToSign(request.signOffs ?? [], CLAIM_ROUTE)[0] ?? null;
}

/**
 * Where an open request stands: who has signed and who signs next (GRD-005). Read by that
 * next signer, it says "waiting on you".
 */
export function claimRouteStatus(request: Pick<ClaimRequest, 'status' | 'signOffs'>, viewerRole?: string): string | null {
  const next = nextClaimSigner(request);
  if (!next) return null;
  const signOffs = request.signOffs ?? [];
  const signed = CLAIM_ROUTE.filter((role) => signOffs.some((s) => s.role === role)).map(claimStepLabel);
  const waiting = next === viewerRole ? 'you' : claimStepLabel(next);
  return signed.length ? `Signed by ${signed.join(' and ')}, waiting on ${waiting}` : `Waiting on ${waiting}`;
}

/** Why this person cannot reject this request, or null. Anyone on the route still to sign may say no. */
export function claimRejectBlock(request: ClaimRequest, actor: ClaimActor): string | null {
  if (request.status !== 'In review') return 'This request has already been decided.';
  if (!canApproveClaim(actor.role) || !CLAIM_ROUTE.includes(actor.role)) return `This needs ${CLAIM_ROUTE_TEXT}.`;
  if (isOwnDecision(actor.id, request.requestedByStakeholderId)) return OWN_DECISION_REFUSAL;
  /* Legal reviews for every brand, so only the two signers must hold this one. A corporate
     claim has no brand, so any holder of the role signs it. */
  if (actor.role !== LEGAL_REVIEWER_ROLE && request.brandId && !actor.brandIds.includes(request.brandId)) return 'You do not hold this brand.';
  const blocked = signOffBlock(request.signOffs ?? [], actor, CLAIM_ROUTE);
  return blocked?.replace(`The ${LEGAL_REVIEWER_ROLE}`, claimStepLabel(LEGAL_REVIEWER_ROLE)) ?? null;
}

export const MISSING_PROOF_REFUSAL = 'Attach the proof before signing: the request has no in-app link to its evidence.';

/** Why this person cannot sign this request now, or null. The route is signed in order. */
export function claimDecisionBlock(request: ClaimRequest, actor: ClaimActor): string | null {
  const blocked = claimRejectBlock(request, actor);
  if (blocked) return blocked;
  const next = nextClaimSigner(request);
  if (next && next !== actor.role) return `Waiting on ${claimStepLabel(next)}.`;
  /* WF-003 step 3: nobody signs a claim whose evidence is not attached. */
  return request.proofLink?.startsWith('/') ? null : MISSING_PROOF_REFUSAL;
}

export type ClaimDecision =
  | { ok: false; error: string }
  /** `complete` means the claim may now enter the library. `waitingOn` holds step labels. */
  | { ok: true; patch: Partial<ClaimRequest>; complete: boolean; waitingOn: string[]; event: DecisionEvent };

/**
 * GRD-001. The Creative Lead, then the VP of Brand, then Legal approve, so a signature
 * short of all three leaves the claim in review. Any one of them can reject it alone.
 */
export function decideClaimRequest(
  request: ClaimRequest,
  verdict: 'Approved' | 'Rejected',
  actor: ClaimActor,
  on: string = TODAY,
  /** XC-004. The signer's note from the confirm, kept on their signature. */
  note: string = '',
): ClaimDecision {
  if (verdict === 'Rejected') {
    const refused = claimRejectBlock(request, actor);
    if (refused) return { ok: false, error: refused };
    return {
      ok: true, patch: { status: 'Rejected', decidedByStakeholderId: actor.id }, complete: false, waitingOn: [],
      event: { notice: CLAIM_OUTCOME_NOTICE_PREFIX, kind: 'decided', subjectId: request.id, actorId: actor.id, outcome: 'Rejected' },
    };
  }
  const blocked = claimDecisionBlock(request, actor);
  if (blocked) return { ok: false, error: blocked };
  const signed = note.trim();
  const signOffs = [...(request.signOffs ?? []), { role: actor.role, stakeholderId: actor.id, on, ...(signed ? { note: signed } : {}) }];
  const complete = allSigned(signOffs, CLAIM_ROUTE);
  return {
    ok: true,
    patch: complete ? { signOffs, status: 'Approved', decidedByStakeholderId: actor.id } : { signOffs },
    complete,
    waitingOn: stillToSign(signOffs, CLAIM_ROUTE).map(claimStepLabel),
    /* XC-001: the next signer is asked, or on the last signature the requester is told. */
    event: complete
      ? { notice: CLAIM_OUTCOME_NOTICE_PREFIX, kind: 'decided', subjectId: request.id, actorId: actor.id, outcome: 'Approved' }
      : { notice: CLAIM_SIGN_NOTICE_PREFIX, kind: 'waiting', subjectId: request.id, actorId: actor.id, outcome: 'Signed' },
  };
}

/** The last approval re-checks SC-05, because the owner may have locked the claim since the request. */
export function claimFromRequest(
  request: ClaimRequest,
  claims: readonly Claim[],
): { claim: Omit<ClaimRecord, 'id'> | null; blocked: string | null } {
  if (request.kind === 'Override') {
    const source = claims.find((c) => c.id === request.overridesClaimId);
    const blocked = source ? overrideBlock(source, request.brandId) : 'The claim to override is no longer in the library.';
    if (blocked) return { claim: null, blocked };
  }
  return {
    blocked: null,
    claim: {
      wording: request.wording,
      brandId: request.brandId,
      ownerScope: 'Brand',
      overrideAllowed: false,
      status: 'Approved',
      proofLink: request.proofLink,
      markets: request.markets,
      expiresOn: request.expiresOn,
      personaIds: request.personaIds,
      category: request.category,
      overridesClaimId: request.overridesClaimId,
      ...(request.sourceRef ? { sourceRef: request.sourceRef } : {}),
    },
  };
}

/* ------------------------------------------------------------------ */
/* R15, R47: changing a library claim takes the same route              */
/* ------------------------------------------------------------------ */

type OpenRequest = Pick<ClaimRequest, 'id' | 'status' | 'changesClaimId'>;

const openChangeOf = (claimId: string, requests: readonly OpenRequest[]): OpenRequest | undefined =>
  requests.find((r) => r.status === 'In review' && r.changesClaimId === claimId);

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * R15. Why this person cannot ask to change where this claim applies, or null. Nobody changes
 * it alone: the change waits on the Creative Lead, the VP of Brand and Claims Counsel.
 */
export function applicabilityChangeBlock(
  claim: ClaimRecord,
  change: { markets: readonly string[]; personaIds: readonly string[] },
  actor: Pick<ClaimActor, 'role' | 'brandIds'>,
  requests: readonly OpenRequest[] = [],
  today: string = TODAY,
): string | null {
  if (!canChangeClaim(actor.role, claim, actor.brandIds)) return `Only a Brand Manager of ${claim.id}'s brand or Claims Counsel can ask to change where it applies.`;
  if (claimStatusOf(claim, today) !== 'Approved') return `${claim.id} is not in use, so where it applies is not changed here.`;
  if (change.markets.length === 0) return 'Choose at least one market where the claim is valid.';
  if (sameIds(change.markets, claim.markets) && sameIds(change.personaIds, claim.personaIds)) return 'Change a market or a persona first.';
  const open = openChangeOf(claim.id, requests);
  return open ? `A change to ${claim.id} is already waiting on signatures (${open.id}).` : null;
}

/** R47. Why this person cannot ask to renew this claim, or null. Claims Counsel asks; the signers approve. */
export function renewalRequestBlock(
  claim: ClaimRecord,
  input: { expiresOn: string; reason: string },
  actor: Pick<ClaimActor, 'role'>,
  requests: readonly OpenRequest[] = [],
  today: string = TODAY,
): string | null {
  if (!canManageClaims(actor.role)) return 'Only Claims Counsel can ask to renew a claim.';
  const blocked = renewBlock(claim, today) ?? validateRenewal(input.expiresOn, today) ?? reasonProblem(input.reason.trim(), true);
  if (blocked) return blocked;
  const open = openChangeOf(claim.id, requests);
  return open ? `A change to ${claim.id} is already waiting on signatures (${open.id}).` : null;
}

/**
 * R15, R47. The request that changes a library claim. Raised by Claims Counsel, it carries
 * Counsel's legal signature, so the Creative Lead and then the VP of Brand still sign: three
 * people, and never Counsel alone.
 */
export function claimChangeRequest(
  claim: ClaimRecord,
  kind: Extract<ClaimRequestKind, 'Applicability' | 'Renewal'>,
  change: { markets?: readonly string[]; personaIds?: readonly string[]; expiresOn?: string; reason?: string },
  actor: Pick<ClaimActor, 'id' | 'role'>,
  edb: EnterpriseDB,
  on: string = TODAY,
): Omit<ClaimRequest, 'id'> {
  const reason = change.reason?.trim() ?? '';
  return {
    kind,
    changesClaimId: claim.id,
    wording: claim.wording,
    brandId: claim.brandId,
    category: claimCategoryOf(claim, edb),
    proofLink: claim.proofLink,
    markets: [...(change.markets ?? claim.markets)],
    personaIds: [...(change.personaIds ?? claim.personaIds)],
    expiresOn: change.expiresOn ?? claim.expiresOn,
    requestedByStakeholderId: actor.id,
    requestedOn: on,
    status: 'In review',
    ...(claim.sourceRef ? { sourceRef: claim.sourceRef } : {}),
    ...(reason ? { reason } : {}),
    ...(actor.role === LEGAL_REVIEWER_ROLE
      ? { signOffs: [{ role: actor.role, stakeholderId: actor.id, on, note: reason || `Asked to change where ${claim.id} applies.` }] }
      : {}),
  };
}

/** R15, R47. What the last signature writes onto the library claim, re-checked at that moment. */
export function claimChangeFromRequest(
  request: ClaimRequest,
  claims: readonly ClaimRecord[],
  today: string = TODAY,
): { patch: Partial<ClaimRecord> | null; blocked: string | null } {
  const claim = claims.find((c) => c.id === request.changesClaimId);
  if (!claim) return { patch: null, blocked: `${request.changesClaimId ?? 'The claim'} is no longer in the library.` };
  if (request.kind === 'Renewal') {
    const blocked = renewBlock(claim, today);
    return blocked ? { patch: null, blocked } : { patch: { status: 'Approved', expiresOn: request.expiresOn, withdrawal: undefined }, blocked: null };
  }
  return { patch: { markets: [...request.markets], personaIds: [...request.personaIds] }, blocked: null };
}

/** "Applicability of CLM-010" or "Renewal of CLM-009", as the requests table reads a change. */
export const requestKindLabel = (request: Pick<ClaimRequest, 'kind' | 'overridesClaimId' | 'changesClaimId'>): string =>
  request.overridesClaimId
    ? `Override of ${request.overridesClaimId}`
    : changesLibraryClaim(request) ? `${request.kind} of ${request.changesClaimId}` : request.kind;

/* ------------------------------------------------------------------ */
/* WF-003: who hears of each step                                      */
/* ------------------------------------------------------------------ */

type NoticePerson = Pick<Stakeholder, 'id' | 'name' | 'role' | 'brandIds'>;

export interface ClaimNoticeContext {
  people: readonly NoticePerson[];
  brandName: (brandId: string) => string;
  /** "IN" for REG-IN */
  marketCode: (regionId: string) => string;
  /** ISO timestamp */
  at: string;
}

/** Bell items for claim requests: a signer's turn opens Approvals, an outcome the claim library. */
export const CLAIM_SIGN_NOTICE_PREFIX = 'NTF-CRQ-SIGN-';
export const CLAIM_OUTCOME_NOTICE_PREFIX = 'NTF-CRQ-DONE-';

/** "the VP of Brand", but "Claims Counsel". */
const theStep = (role: string): string => (role === LEGAL_REVIEWER_ROLE ? claimStepLabel(role) : `the ${role}`);

/**
 * Who signs a request's step: the narrowest holder of its brand. Claims Counsel reviews for
 * every brand. The requester never signs their own.
 */
export function claimSignerFor<T extends NoticePerson>(
  request: Pick<ClaimRequest, 'brandId' | 'requestedByStakeholderId'>,
  role: string,
  people: readonly T[],
): T | undefined {
  return narrowestHolder(people.filter((p) =>
    p.role === role && p.id !== request.requestedByStakeholderId
    && (role === LEGAL_REVIEWER_ROLE || !request.brandId || p.brandIds.includes(request.brandId))));
}

/**
 * WF-003. What a request's current state tells whom, in the chain table's words: the next
 * signer that it waits on them, and once decided, the requester and the brand's Campaign
 * Manager. Read from the request after the write, so a raise and every signature use it.
 */
export function claimRequestNotices(request: ClaimRequest, ctx: ClaimNoticeContext): Notification[] {
  const notice = (id: string, recipient: string | undefined, message: string): Notification[] =>
    recipient
      ? [{
          id, recipientStakeholderId: recipient, notifKind: 'approval-due', subjectEntity: 'Approval', subjectId: request.id,
          message, read: false, at: ctx.at, createdAt: ctx.at, updatedAt: ctx.at,
        }]
      : [];
  const named = `${request.id} (${ctx.brandName(request.brandId)}, ${request.category})`;
  const requester = request.requestedByStakeholderId;

  const next = nextClaimSigner(request);
  if (next) {
    const signer = claimSignerFor(request, next, ctx.people);
    const signed = CLAIM_ROUTE.filter((role) => (request.signOffs ?? []).some((s) => s.role === role)).map(theStep);
    const by = ctx.people.find((p) => p.id === requester)?.name ?? requester;
    const message = signed.length === 0
      ? `${named} from ${by} is waiting on your signature.`
      : next === LEGAL_REVIEWER_ROLE
        ? `${request.id} is signed by ${signed.join(' and ')} and waits on your legal signature.`
        : `${named} is signed by ${signed.join(' and ')} and waits on your signature.`;
    return notice(`${CLAIM_SIGN_NOTICE_PREFIX}${request.id}-${signed.length}-${signer?.id}`, signer?.id, message);
  }

  if (request.status === 'Approved' && request.claimId) {
    const valid = `${request.claimId}, valid in ${request.markets.map(ctx.marketCode).join(', ')} until ${fmtDate(request.expiresOn)}.`;
    const manager = narrowestHolder(ctx.people.filter((p) => p.role === 'Campaign Manager' && p.brandIds.includes(request.brandId) && p.id !== requester));
    return [
      ...notice(`${CLAIM_OUTCOME_NOTICE_PREFIX}${request.id}-${requester}`, requester, `Your claim request ${request.id} was approved as ${valid}`),
      ...notice(`${CLAIM_OUTCOME_NOTICE_PREFIX}${request.id}-${manager?.id}`, manager?.id, `Claim request ${named} was approved as ${valid}`),
    ];
  }

  if (request.status === 'Rejected') {
    const decider = ctx.people.find((p) => p.id === request.decidedByStakeholderId);
    const by = decider ? theStep(decider.role) : 'a signer';
    const why = request.decisionNote ? `: ${request.decisionNote}` : '.';
    return notice(`${CLAIM_OUTCOME_NOTICE_PREFIX}${request.id}-${requester}`, requester, `Your claim request ${named} was rejected by ${by}${why}`);
  }
  return [];
}

export type ClaimDecisionPlan =
  | { ok: false; error: string }
  | {
      ok: true;
      requestPatch: Partial<ClaimRequest>;
      claim: ClaimRecord | null;
      /** R15, R47. The library claim an applicability change or a renewal changes, on the last signature. */
      claimPatch?: { id: string; patch: Partial<ClaimRecord> };
      notices: Notification[];
      message: string;
    };

/**
 * WF-003. Everything one signature or rejection writes, wherever it is given: the request,
 * the library claim on the last signature, and the bell items. The guardrails page and
 * Approvals both decide through this.
 */
export function planClaimDecision(
  request: ClaimRequest,
  verdict: 'Approved' | 'Rejected',
  actor: ClaimActor,
  ctx: ClaimNoticeContext & { claims: readonly ClaimRecord[]; newClaimId: string; reason?: string },
): ClaimDecisionPlan {
  const reason = ctx.reason?.trim() ?? '';
  /* XC-004: a rejection ends the requester's work, so it says why. */
  const missing = verdict === 'Rejected' ? reasonProblem(reason, true) : null;
  if (missing) return { ok: false, error: missing };
  const outcome = decideClaimRequest(request, verdict, actor, ctx.at.slice(0, 10), verdict === 'Approved' ? reason : '');
  if (outcome.ok === false) return outcome;
  const planned = (requestPatch: Partial<ClaimRequest>, claim: ClaimRecord | null, message: string): ClaimDecisionPlan =>
    ({ ok: true, requestPatch, claim, notices: claimRequestNotices({ ...request, ...requestPatch }, ctx), message });

  if (verdict === 'Rejected') return planned({ ...outcome.patch, ...(reason ? { decisionNote: reason } : {}) }, null, `${request.id} rejected`);
  if (!outcome.complete) return planned(outcome.patch, null, `Signed. ${request.id} is waiting on ${outcome.waitingOn[0]}.`);
  if (changesLibraryClaim(request)) {
    /* R15, R47: the change reaches the library only on the last signature. */
    const id = request.changesClaimId as string;
    const change = claimChangeFromRequest(request, ctx.claims, ctx.at.slice(0, 10));
    if (!change.patch) return { ok: false, error: change.blocked ?? `${id} cannot be changed.` };
    const message = request.kind === 'Renewal' ? `${id} approved again until ${fmtDate(request.expiresOn)}` : `${id} applicability changed`;
    const plan = planned({ ...outcome.patch, claimId: id }, null, message);
    return plan.ok ? { ...plan, claimPatch: { id, patch: change.patch } } : plan;
  }
  const { claim, blocked } = claimFromRequest(request, ctx.claims);
  if (!claim) return { ok: false, error: blocked ?? 'This claim cannot enter the library.' };
  return planned({ ...outcome.patch, claimId: ctx.newClaimId }, { ...claim, id: ctx.newClaimId }, `${ctx.newClaimId} added to the library`);
}

function buildClaimRequests(db: SeedDB, edb: EnterpriseDB, market: BrandMarketSeed): ClaimRequest[] {
  const lead = db.stakeholders.find((s) => s.role === GOVERNANCE_LEAD_ROLE) ?? db.stakeholders[0];
  const modelled = (model: BusinessModel) =>
    db.brands.find((b) => businessModelOf(b.id, edb) === model) ?? db.brands.find((b) => businessModelOf(b.id, edb) === 'mixed') ?? db.brands[0];
  const nameOf = (brandId: string): string =>
    edb.products.find((p) => p.brandId === brandId)?.name ?? brandLabel(db.brands, brandId);
  const b2b = modelled('B2B').id;
  const b2c = modelled('B2C').id;
  /* These fill in the categories the seeded claims do not reach. */
  const asked: [string, ClaimCategory, string][] = [
    [b2b, 'Security', `${nameOf(b2b)} encrypts customer data at rest and in transit.`],
    [b2b, 'Compliance', `${nameOf(b2b)} passed its latest independent compliance audit.`],
    [b2c, 'Safety', `${nameOf(b2c)} meets the safety standard of every market it is sold in.`],
    [b2c, 'Pricing', `${nameOf(b2c)} prices are shown with tax included.`],
  ];
  return asked.map(([brandId, category, wording], index) => ({
    id: `CRQ-${String(index + 1).padStart(3, '0')}`,
    kind: 'New claim',
    wording,
    brandId,
    category,
    proofLink: market.claims[0].proofLink,
    markets: db.regions.slice(0, 2).map((r) => r.id),
    personaIds: [],
    expiresOn: demoDate(321),
    requestedByStakeholderId: lead.id,
    requestedOn: demoDate(-10),
    status: 'In review',
  }));
}

/**
 * GRD-002. Packs whose requests are the data set's own. The built ones are worded from a
 * brand's business model, which gave Meridian's dish liquid a data-encryption claim.
 */
const AUTHORED_REQUESTS: Partial<Record<DemoPackId, readonly ClaimRequest[]>> = { cpg: cpgClaimRequests };

const cache = new Map<DemoPackId, ClaimRequest[]>();

export function getClaimRequestSeed(pack: DemoPackId = activeDemoPackId()): ClaimRequest[] {
  const cached = cache.get(pack);
  if (cached) return cached;
  const authored = AUTHORED_REQUESTS[pack];
  const built = authored
    ? authored.map((r) => ({ ...r, markets: [...r.markets], personaIds: [...r.personaIds] }))
    : buildClaimRequests(getPackDB(pack), getEnterpriseDB(pack), getBrandMarketSeed(pack));
  cache.set(pack, built);
  return built;
}
