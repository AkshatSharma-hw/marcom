/**
 * M4.2 Brand Guardrails and Brand Health: every rule the page shows, as pure
 * functions, plus the records only this module reads.
 *
 * Claims and rules themselves live in `brandMarket.ts`. Assets have no claim
 * fields, so `guardrails.assetClaims` is an overlay keyed by asset id. Risk tiers
 * (X3) are not built yet, so `assetRoute` decides fast track or full review on the
 * rule check alone, and a later wave can reuse it.
 *
 * Claim requests are in `guardrailRequests.ts` and brand health in
 * `guardrailsHealth.ts`. The seed here gives every pack one clean asset, one citing
 * a missing rule and one breaking a rule (FR-4.2.01, FR-4.2.03).
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { Asset, Campaign, SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDate } from '@/lib/format';
import { withOrgRights } from '@/lib/orgRoles';
import type { AppRole } from '@/lib/rbac';
import {
  RULED_CLAIM_STATUSES, canOverrideClaim, getBrandMarketSeed, isSelectableClaim,
  type BrandMarketSeed, type Claim, type GuardrailRule, type GuardrailType,
} from './brandMarket';
import { businessModelOf } from './index';
import type { DraftErrors } from './programs';
import type { BusinessModel, EnterpriseDB, Product } from './types';

export const GUARDRAILS_COLLECTIONS = {
  assetClaims: 'guardrails.assetClaims',
  claimRequests: 'guardrails.claimRequests',
  studies: 'guardrails.studies',
  weights: 'guardrails.indexWeights',
  weightChanges: 'guardrails.weightChanges',
} as const;

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles do not exist, so each maps to its nearest `AppRole`. */
export const GOVERNANCE_LEAD_ROLE: AppRole = 'Brand Manager';
export const LEGAL_REVIEWER_ROLE: AppRole = 'Legal/Compliance Reviewer';
export const HEALTH_RESEARCHER_ROLE: AppRole = 'Campaign Manager';
export const CREATIVE_LEAD_ROLE: AppRole = 'Content Manager';
/** The CMO sets the index weights and owns corporate rules, which no one brand owns. */
export const ENTERPRISE_OWNER_ROLE: AppRole = 'CMO';

const ASSET_SUBMIT_ROLES: readonly AppRole[] = [GOVERNANCE_LEAD_ROLE, HEALTH_RESEARCHER_ROLE, 'Corporate Comms Manager'];

export function canEditRule(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  if (role === ENTERPRISE_OWNER_ROLE) return true;
  return role === GOVERNANCE_LEAD_ROLE && brandId !== '' && actorBrandIds.includes(brandId);
}

export const canProposeClaim = (role: AppRole): boolean => role === GOVERNANCE_LEAD_ROLE;
/**
 * GRD-001: who signs a claim. A Creative Lead, the VP of Brand and Legal each approve it, and
 * no one of them is enough alone. `CLAIM_ROUTE` in guardrailRequests.ts holds the route.
 */
const CLAIM_APPROVER_ROLES: readonly AppRole[] = withOrgRights<AppRole>([LEGAL_REVIEWER_ROLE], 'guardrails', 'A');
export const canApproveClaim = (role: AppRole): boolean => CLAIM_APPROVER_ROLES.includes(role);
/** Renewing and withdrawing a live claim stays with Legal. The document names no one else. */
export const canManageClaims = (role: AppRole): boolean => role === LEGAL_REVIEWER_ROLE;
export const canEditStudy = (role: AppRole): boolean => role === HEALTH_RESEARCHER_ROLE;
export const canSetWeights = (role: AppRole): boolean => role === ENTERPRISE_OWNER_ROLE;
/** Creative leads view only, so the Content Manager cannot submit from here. */
export const canSubmitAsset = (role: AppRole): boolean => ASSET_SUBMIT_ROLES.includes(role);

/** SC-05 governs applicability too: a lead changes only what a brand of theirs may override. */
export function canChangeClaim(
  role: AppRole,
  claim: Pick<Claim, 'ownerScope' | 'overrideAllowed' | 'brandId'>,
  actorBrandIds: readonly string[],
): boolean {
  if (canManageClaims(role)) return true;
  return canProposeClaim(role) && actorBrandIds.some((brandId) => canOverrideClaim(claim, brandId));
}

export function roleNote(role: AppRole): string {
  if (role === GOVERNANCE_LEAD_ROLE) return 'Brand Manager acts as brand governance lead: edit your brands\' rules and propose claims.';
  if (role === LEGAL_REVIEWER_ROLE) return 'Legal/Compliance Reviewer acts as legal reviewer: approve claims with a Creative Lead and the VP of Brand, and renew and withdraw them.';
  if (role === HEALTH_RESEARCHER_ROLE) return 'Campaign Manager acts as brand health researcher: set up and edit studies.';
  if (role === CREATIVE_LEAD_ROLE) return 'Content Manager acts as creative lead: view only.';
  if (role === ENTERPRISE_OWNER_ROLE) return 'CMO: set the index weights and edit corporate rules.';
  if (canApproveClaim(role)) return 'You approve claims together: a Creative Lead signs, then the VP of Brand, then Claims Counsel, and no one is enough alone.';
  return 'View only on this page.';
}

/* ------------------------------------------------------------------ */
/* Scope                                                               */
/* ------------------------------------------------------------------ */

export interface GuardrailScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/** Null means every brand. Claims and assets reach a business unit through its campaigns. */
export function scopedBrandIds(
  scope: GuardrailScope,
  campaigns: Pick<Campaign, 'brandId' | 'businessUnitId'>[],
): Set<string> | null {
  const unit = scope.businessUnitId
    ? new Set(campaigns.filter((c) => c.businessUnitId === scope.businessUnitId).map((c) => c.brandId))
    : null;
  if (!scope.brandId) return unit;
  return new Set(!unit || unit.has(scope.brandId) ? [scope.brandId] : []);
}

/** Corporate records have no brand and are shared, so they stay in every scope. */
export const inBrandScope = (brandId: string, allowed: Set<string> | null): boolean =>
  brandId === '' || !allowed || allowed.has(brandId);

export function claimInScope(
  claim: Pick<Claim, 'brandId' | 'markets'>,
  allowed: Set<string> | null,
  regionId?: string,
): boolean {
  return inBrandScope(claim.brandId, allowed) && (!regionId || claim.markets.includes(regionId));
}

/* ------------------------------------------------------------------ */
/* FR-4.2.01 Rules                                                     */
/* ------------------------------------------------------------------ */

export const GUARDRAIL_TYPES: readonly GuardrailType[] = ['Allowed claim', 'Prohibited claim', 'Usage rule'];

export const USAGE_TAGS: readonly { id: string; label: string }[] = [
  { id: 'external-document', label: 'External document' },
  { id: 'boilerplate-edited', label: 'Boilerplate edited' },
  { id: 'logo-clear-space-reduced', label: 'Logo clear space reduced' },
  { id: 'comparative-statement', label: 'Comparative statement' },
  { id: 'price-shown', label: 'Price shown' },
];

export const usageTagLabel = (id: string): string => USAGE_TAGS.find((t) => t.id === id)?.label ?? id;

/** Adds to the shared record: the fields are optional, so other readers can ignore them. */
export interface RuleRecord extends GuardrailRule {
  /** Set when the rule covers one product rather than the whole brand. */
  productId?: string;
  /** Usage rules only: the asset usage tags that break this rule. */
  blockedTags?: string[];
}

/** The tags that break a usage rule. Seeded rules carry none, so their wording decides. */
export function ruleBlockedTags(rule: Pick<RuleRecord, 'type' | 'wording' | 'blockedTags'>): string[] {
  if (rule.type !== 'Usage rule') return [];
  if (rule.blockedTags) return rule.blockedTags;
  const wording = rule.wording.toLowerCase();
  if (wording.includes('boilerplate')) return ['boilerplate-edited'];
  return wording.includes('clear space') ? ['logo-clear-space-reduced'] : [];
}

/** Corporate rules are shared; a product rule binds only assets for that product. */
export function rulesForAsset<T extends Pick<RuleRecord, 'brandId' | 'productId'>>(
  rules: readonly T[],
  brandId: string,
  productId?: string,
): T[] {
  return rules.filter(
    (r) => r.brandId === '' || (r.brandId === brandId && (!r.productId || r.productId === productId)),
  );
}

/** Why an Allowed claim rule has no current proof, or null when it has one. */
export function ruleProofProblem(
  rule: Pick<GuardrailRule, 'type' | 'claimId'>,
  claims: readonly Claim[],
  today: string = TODAY,
): string | null {
  if (rule.type !== 'Allowed claim') return null;
  const claim = claims.find((c) => c.id === rule.claimId);
  if (!claim) return rule.claimId ? `Proof ${rule.claimId} is not in the claim library.` : 'No approved proof.';
  return claimBlockMessage(claim, today);
}

export interface RuleDraft {
  brandId: string;
  productId: string;
  type: GuardrailType;
  wording: string;
  condition: string;
  claimId: string;
  blockedTags: string[];
}

export function emptyRuleDraft(brandId: string): RuleDraft {
  return { brandId, productId: '', type: 'Prohibited claim', wording: '', condition: '', claimId: '', blockedTags: [] };
}

export function draftFromRule(rule: RuleRecord): RuleDraft {
  return {
    brandId: rule.brandId,
    productId: rule.productId ?? '',
    type: rule.type,
    wording: rule.wording,
    condition: rule.condition,
    claimId: rule.claimId ?? '',
    blockedTags: ruleBlockedTags(rule),
  };
}

export function ruleFromDraft(draft: RuleDraft): Omit<RuleRecord, 'id'> {
  return {
    brandId: draft.brandId,
    productId: draft.productId || undefined,
    type: draft.type,
    wording: draft.wording.trim(),
    condition: draft.condition.trim(),
    claimId: draft.type === 'Allowed claim' ? draft.claimId : undefined,
    blockedTags: draft.type === 'Usage rule' ? draft.blockedTags : undefined,
  };
}

export function validateRuleDraft(
  draft: RuleDraft,
  ctx: { claims: readonly Claim[]; products: readonly Pick<Product, 'id' | 'brandId'>[]; today?: string },
): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.wording.trim()) errors.wording = 'Enter the rule wording.';
  if (!draft.condition.trim()) errors.condition = 'Say when the rule applies.';
  if (draft.productId && !ctx.products.some((p) => p.id === draft.productId && p.brandId === draft.brandId)) {
    errors.productId = 'Choose a product of this brand.';
  }
  if (draft.type === 'Usage rule' && draft.blockedTags.length === 0) {
    errors.blockedTags = 'Choose the usage tags that break this rule, so the asset check can apply it.';
  }
  if (draft.type === 'Allowed claim') {
    const claim = ctx.claims.find((c) => c.id === draft.claimId);
    if (!claim) errors.claimId = 'An allowed claim needs an approved proof.';
    else if (claim.brandId && claim.brandId !== draft.brandId) errors.claimId = 'The proof belongs to another brand.';
    else {
      const blocked = claimBlockMessage(claim, ctx.today);
      if (blocked) errors.claimId = blocked;
    }
  }
  return errors;
}

/** FR-4.2.01. Each citation that matches no rule, so the asset can be flagged. */
export function danglingCitations(
  overlays: readonly Pick<AssetClaimsRecord, 'id' | 'citedRuleIds'>[],
  rules: readonly Pick<GuardrailRule, 'id'>[],
): { assetId: string; ruleId: string }[] {
  const known = new Set(rules.map((r) => r.id));
  return overlays.flatMap((o) =>
    o.citedRuleIds.filter((id) => !known.has(id)).map((ruleId) => ({ assetId: o.id, ruleId })),
  );
}

export const assetsCitingRule = (ruleId: string, overlays: readonly AssetClaimsRecord[]): string[] =>
  overlays.filter((o) => o.citedRuleIds.includes(ruleId)).map((o) => o.id);

/* ------------------------------------------------------------------ */
/* FR-4.2.02 Claim library                                             */
/* ------------------------------------------------------------------ */

export const CLAIM_CATEGORIES = {
  B2B: ['Performance', 'Security', 'Compliance'],
  B2C: ['Product benefits', 'Safety', 'Pricing'],
} as const;

/** A category only some packs use. */
type PackOnlyCategory = 'Environmental' | 'Comparative';

export type ClaimCategory = (typeof CLAIM_CATEGORIES.B2B)[number] | (typeof CLAIM_CATEGORIES.B2C)[number] | PackOnlyCategory;

/**
 * GRD-002. What a pack changes in the shared lists. Meridian sells dish liquid, skin care,
 * tea, laundry and hair care: no data-security claim applies to any of its brands, and its
 * packaging claims ("70% less plastic") need an environmental category.
 */
const PACK_CATEGORY_CHANGES: Partial<Record<DemoPackId, { hide: readonly ClaimCategory[]; addB2C: readonly ClaimCategory[] }>> = {
  cpg: { hide: ['Security'], addB2C: ['Environmental', 'Comparative'] },
};

/** The categories each side offers on this pack. */
export function claimCategoriesBySide(pack: DemoPackId = activeDemoPackId()): { B2B: ClaimCategory[]; B2C: ClaimCategory[] } {
  const change = PACK_CATEGORY_CHANGES[pack];
  const keep = (c: ClaimCategory) => !change?.hide.includes(c);
  return {
    B2B: [...CLAIM_CATEGORIES.B2B].filter(keep),
    B2C: [...CLAIM_CATEGORIES.B2C, ...(change?.addB2C ?? [])].filter(keep),
  };
}

/**
 * GRD-008. The help under the category filter. A company selling to consumers only
 * reads its consumer categories; a mixed company keeps both sides.
 */
export function claimCategoryHelp(pack: DemoPackId = activeDemoPackId()): string {
  const sides = claimCategoriesBySide(pack);
  const list = (cats: readonly ClaimCategory[]) => cats.map((c) => c.toLowerCase()).join(', ');
  if (PACK_CATEGORY_CHANGES[pack]) return `Categories: ${list(sides.B2C)}.`;
  return `B2B: ${list(sides.B2B)}. B2C: ${list(sides.B2C)}.`;
}

/** GRD-014. The evidence behind a claim, as a signer reads it without leaving the library. */
export interface ProofDocument {
  name: string;
  summary: string;
}

/**
 * GRD-014. Names the proof a claim links to from records the page already holds, so the
 * read-only proof sheet never navigates to a page the signer may not open.
 */
export function proofDocumentOf(
  link: string,
  src: {
    insights: readonly { id: string; title: string; implication: string }[];
    assets: readonly { id: string; filename: string }[];
    sourceRef?: string;
  },
): ProofDocument {
  const insightId = /[?&]insight=([^&]+)/.exec(link)?.[1];
  if (insightId) {
    const insight = src.insights.find((i) => i.id === insightId);
    return insight
      ? { name: `${insight.id}: ${insight.title}`, summary: insight.implication }
      : { name: insightId, summary: 'A research insight that is no longer on record.' };
  }
  const assetId = /^\/assets\/([^/?#]+)/.exec(link)?.[1];
  if (assetId) {
    const asset = src.assets.find((a) => a.id === assetId);
    return { name: asset ? `${asset.id}: ${asset.filename}` : assetId, summary: 'The asset itself is the evidence: the pack or label it shows states the claim.' };
  }
  if (link.startsWith('/company-data')) {
    return {
      name: src.sourceRef ? `Claims register entry ${src.sourceRef}` : 'Claims register',
      summary: "The company's claims register, kept by Legal, records the substantiation and its status.",
    };
  }
  if (link.startsWith('/governance')) return { name: 'Governance record', summary: 'Kept with the approval governance records.' };
  return { name: link || 'None attached', summary: link ? 'Evidence held in the app.' : 'No proof is attached.' };
}

/** GRD-007. Kept on a withdrawn claim: who withdrew it, when and why. */
export interface ClaimWithdrawal {
  /** ISO timestamp */
  at: string;
  byStakeholderId: string;
  reason: string;
}

export interface ClaimRecord extends Claim {
  category?: ClaimCategory;
  /** The claim this one replaces for its brand (SC-05). */
  overridesClaimId?: string;
  withdrawal?: ClaimWithdrawal;
}

export function claimCategoriesFor(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): ClaimCategory[] {
  const { B2B, B2C } = claimCategoriesBySide(pack);
  if (model === 'B2B') return B2B;
  if (model === 'B2C') return B2C;
  return [...B2B, ...B2C];
}

/** Seeded claims carry no category: corporate ones are compliance, the rest lead with the brand's first. */
export function claimCategoryOf(claim: ClaimRecord, edb: EnterpriseDB): ClaimCategory {
  if (claim.category) return claim.category;
  return claim.brandId ? claimCategoriesFor(businessModelOf(claim.brandId, edb))[0] : 'Compliance';
}

/** Past its date counts as expired even if nobody has changed the stored status. */
export function claimStatusOf(claim: Pick<Claim, 'status' | 'expiresOn'>, today: string = TODAY): Claim['status'] {
  return claim.status === 'Approved' && claim.expiresOn < today ? 'Expired' : claim.status;
}

/** Why a claim cannot be picked, with the expiry date, or null when it can. */
export function claimBlockMessage(
  claim: Pick<Claim, 'id' | 'status' | 'expiresOn'> & Partial<Pick<Claim, 'reviewIncidentId'>>,
  today: string = TODAY,
): string | null {
  if (isSelectableClaim(claim, today)) return null;
  const status = claimStatusOf(claim, today);
  if (status === 'Expired') return `${claim.id} expired on ${fmtDate(claim.expiresOn)} and cannot be selected.`;
  if (status === 'In review') return `${claim.id} is in review until it is substantiated and cannot be selected.`;
  if (status === 'Under review') {
    const why = claim.reviewIncidentId ? ` while ${claim.reviewIncidentId} is active` : '';
    return `${claim.id} is under review${why} and cannot be selected.`;
  }
  return `${claim.id} was withdrawn and cannot be selected.`;
}

/** FR-4.2.02. Toggle a claim in an asset form. Removing is always allowed; adding a dead claim is not. */
export function pickClaim(
  selected: readonly string[],
  claim: Pick<Claim, 'id' | 'status' | 'expiresOn'>,
  today: string = TODAY,
): { claimIds: string[]; blocked: string | null } {
  if (selected.includes(claim.id)) return { claimIds: selected.filter((id) => id !== claim.id), blocked: null };
  const blocked = claimBlockMessage(claim, today);
  return { claimIds: blocked ? [...selected] : [...selected, claim.id], blocked };
}

/** What an asset of this brand may cite: corporate claims and its own, less any it has overridden. */
export function claimsForBrand<T extends ClaimRecord>(claims: readonly T[], brandId: string): T[] {
  const replaced = new Set(
    claims.filter((c) => c.brandId === brandId && c.overridesClaimId && c.status === 'Approved').map((c) => c.overridesClaimId),
  );
  return claims.filter((c) => (c.brandId === '' || c.brandId === brandId) && !replaced.has(c.id));
}

/** Claim applicability is set per persona and market. No personas means every persona. */
export function claimApplies(claim: Pick<Claim, 'markets' | 'personaIds'>, marketId: string, personaId?: string): boolean {
  if (!claim.markets.includes(marketId)) return false;
  return claim.personaIds.length === 0 || !personaId || claim.personaIds.includes(personaId);
}

export const rulesProvenBy = (claimId: string, rules: readonly GuardrailRule[]): string[] =>
  rules.filter((r) => r.claimId === claimId).map((r) => r.id);

export const assetsUsingClaim = (claimId: string, overlays: readonly AssetClaimsRecord[]): string[] =>
  overlays.filter((o) => o.claimIds.includes(claimId)).map((o) => o.id);

/**
 * Renewing approves a lapsed claim again: one past its date or withdrawn. A claim in
 * review or under review is waiting on evidence, and renewing would skip it.
 */
export function renewBlock(claim: Pick<Claim, 'id' | 'status' | 'expiresOn'>, today: string = TODAY): string | null {
  const status = claimStatusOf(claim, today);
  if (status === 'Expired' || status === 'Withdrawn') return null;
  if (status === 'Approved') return `${claim.id} is approved and in use.`;
  return `${claim.id} is ${status.toLowerCase()}. It is approved through a claim request once the evidence is in.`;
}

export function validateRenewal(expiresOn: string, today: string = TODAY): string | undefined {
  return expiresOn > today ? undefined : 'Choose an expiry date after today.';
}

/** SC-05. The reason an override is blocked, or null when the owner allows it. */
export function overrideBlock(
  claim: Pick<Claim, 'id' | 'ownerScope' | 'overrideAllowed' | 'brandId'>,
  actingBrandId: string,
): string | null {
  if (canOverrideClaim(claim, actingBrandId)) return null;
  return `${claim.id} is owned at ${claim.ownerScope.toLowerCase()} level and its owner does not allow an override. Ask the owner to change this.`;
}

/* ------------------------------------------------------------------ */
/* FR-4.2.03 Asset rule check                                          */
/* ------------------------------------------------------------------ */

export interface AssetClaimsInput {
  claimIds: string[];
  citedRuleIds: string[];
  usageTags: string[];
  marketIds: string[];
  personaIds: string[];
  productId?: string;
  /** The asset's text, scanned for prohibited wording. */
  copy: string;
}

export type ConflictKind =
  | 'Missing rule' | 'Rule of another brand' | 'Proof lapsed' | 'Unknown claim' | 'Claim not selectable'
  | 'Claim of another brand' | 'Market' | 'Persona' | 'Prohibited wording' | 'Usage rule';

export interface AssetConflict {
  kind: ConflictKind;
  message: string;
  ruleId?: string;
  claimId?: string;
}

export type AssetRouteKind = 'Fast track' | 'Full review';

export interface AssetSubmission {
  submittedOn: string;
  submittedByStakeholderId: string;
  route: AssetRouteKind;
  conflicts: AssetConflict[];
}

/** Overlay keyed by asset id: `id` is the asset's id. */
export interface AssetClaimsRecord extends AssetClaimsInput {
  id: string;
  submission?: AssetSubmission;
}

export const BLANK_ASSET_CLAIMS: AssetClaimsInput = {
  claimIds: [], citedRuleIds: [], usageTags: [], marketIds: [], personaIds: [], copy: '',
};

/** The form's fields from a stored overlay, or a blank form. */
export function assetInputOf(overlay?: AssetClaimsRecord): AssetClaimsInput {
  if (!overlay) return BLANK_ASSET_CLAIMS;
  const { claimIds, citedRuleIds, usageTags, marketIds, personaIds, productId, copy } = overlay;
  return { claimIds, citedRuleIds, usageTags, marketIds, personaIds, productId, copy };
}

export interface WordingHit {
  ruleId: string;
  phrase: string;
  /** The words as found in the text. */
  found: string;
  index: number;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every prohibited phrase in the text. Case, spacing and hyphens do not hide a match. */
export function scanProhibitedWording(
  text: string,
  rules: readonly (Pick<GuardrailRule, 'id' | 'type' | 'wording'> & Partial<Pick<GuardrailRule, 'retirement'>>)[],
): WordingHit[] {
  /* GRD-015: a rule waiting on its retirement still blocks; only an approved retirement lifts it. */
  return rules
    .filter((r) => r.type === 'Prohibited claim' && r.wording.trim() && !r.retirement?.approvedAt)
    .flatMap((rule) => {
      const words = rule.wording.trim().split(/[\s-]+/).map(escapeRegExp).join('[\\s-]+');
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'giu');
      return [...text.matchAll(pattern)].map((match) => ({
        ruleId: rule.id,
        phrase: rule.wording,
        found: match[0],
        index: match.index,
      }));
    })
    .sort((a, b) => a.index - b.index);
}

/** A condition starting "Unless" lifts the ban when a current claim on the asset proves the phrase. */
function provenByClaim(rule: GuardrailRule, used: readonly Claim[], today: string): boolean {
  if (!/^unless\b/i.test(rule.condition.trim())) return false;
  return used.some((c) => isSelectableClaim(c, today) && scanProhibitedWording(c.wording, [rule]).length > 0);
}

export interface AssetCheckContext {
  rules: readonly RuleRecord[];
  claims: readonly Claim[];
  marketName?: (id: string) => string;
  personaName?: (id: string) => string;
  today?: string;
}

/** FR-4.2.03. Compares an asset's claims, citations, tags and text with the rules. Empty means clean. */
export function checkAsset(
  asset: Pick<Asset, 'brandId'>,
  overlay: AssetClaimsInput,
  ctx: AssetCheckContext,
): AssetConflict[] {
  const today = ctx.today ?? TODAY;
  const marketName = ctx.marketName ?? ((id: string) => id);
  const personaName = ctx.personaName ?? ((id: string) => id);
  const applicable = rulesForAsset(ctx.rules, asset.brandId, overlay.productId);
  const conflicts: AssetConflict[] = [];

  for (const ruleId of overlay.citedRuleIds) {
    const rule = ctx.rules.find((r) => r.id === ruleId);
    const proof = rule ? ruleProofProblem(rule, ctx.claims, today) : null;
    if (!rule) conflicts.push({ kind: 'Missing rule', ruleId, message: `Cites ${ruleId}, which matches no rule.` });
    else if (!applicable.includes(rule)) conflicts.push({ kind: 'Rule of another brand', ruleId, message: `Cites ${ruleId}, which does not apply to this asset's brand or product.` });
    else if (proof) conflicts.push({ kind: 'Proof lapsed', ruleId, message: `${ruleId}: ${proof}` });
  }

  const used: Claim[] = [];
  for (const claimId of overlay.claimIds) {
    const claim = ctx.claims.find((c) => c.id === claimId);
    if (!claim) {
      conflicts.push({ kind: 'Unknown claim', claimId, message: `${claimId} is not in the claim library.` });
      continue;
    }
    used.push(claim);
    const blocked = claimBlockMessage(claim, today);
    if (blocked) conflicts.push({ kind: 'Claim not selectable', claimId, message: blocked });
    if (claim.brandId && claim.brandId !== asset.brandId) {
      conflicts.push({ kind: 'Claim of another brand', claimId, message: `${claimId} belongs to another brand.` });
    }
    for (const marketId of overlay.marketIds.filter((m) => !claimApplies(claim, m))) {
      conflicts.push({ kind: 'Market', claimId, message: `${claimId} is not valid in ${marketName(marketId)}.` });
    }
    for (const personaId of overlay.personaIds.filter((p) => claim.personaIds.length > 0 && !claim.personaIds.includes(p))) {
      conflicts.push({ kind: 'Persona', claimId, message: `${claimId} does not apply to ${personaName(personaId)}.` });
    }
  }

  const hits = scanProhibitedWording([overlay.copy, ...used.map((c) => c.wording)].join('\n'), applicable);
  for (const ruleId of new Set(hits.map((h) => h.ruleId))) {
    const rule = applicable.find((r) => r.id === ruleId) as RuleRecord;
    if (!provenByClaim(rule, used, today)) {
      conflicts.push({ kind: 'Prohibited wording', ruleId, message: `Uses "${rule.wording}", prohibited by ${ruleId}. ${rule.condition}` });
    }
  }

  for (const rule of applicable) {
    const broken = ruleBlockedTags(rule).filter((tag) => overlay.usageTags.includes(tag));
    if (broken.length > 0) {
      conflicts.push({ kind: 'Usage rule', ruleId: rule.id, message: `${usageTagLabel(broken[0])} breaks ${rule.id}: ${rule.wording}` });
    }
  }
  return conflicts;
}

/**
 * The approval path until X3 adds risk tiers. Any conflict, a dangling citation
 * included, blocks the fast track and sends the asset to full review. So does a claim:
 * the document has two people approve one, and a fast track has none.
 */
export function assetRoute(conflicts: readonly AssetConflict[], claimIds: readonly string[] = []): {
  route: AssetRouteKind;
  fastTrackBlocked: boolean;
  reason: string;
} {
  if (conflicts.length === 0 && claimIds.length > 0) {
    return { route: 'Full review', fastTrackBlocked: true, reason: 'An asset with a claim cannot take the fast track.' };
  }
  if (conflicts.length === 0) return { route: 'Fast track', fastTrackBlocked: false, reason: 'No conflicts with the rules.' };
  const noun = conflicts.length === 1 ? 'conflict' : 'conflicts';
  return { route: 'Full review', fastTrackBlocked: true, reason: `Fast track blocked by ${conflicts.length} ${noun}.` };
}

export function validateAssetDraft(draft: AssetClaimsInput): DraftErrors {
  return draft.marketIds.length === 0 ? { marketIds: 'Choose at least one market for this asset.' } : {};
}

export function submissionFor(conflicts: AssetConflict[], actorId: string): AssetSubmission {
  return { submittedOn: DEMO_NOW_ISO, submittedByStakeholderId: actorId, route: assetRoute(conflicts).route, conflicts };
}

/** Rule ids as typed in the asset form. */
export const parseIdList = (text: string): string[] =>
  [...new Set(text.split(/[\s,]+/).map((id) => id.trim().toUpperCase()).filter(Boolean))];

/** An overlay whose market is outside the region drops out; an asset with none stays. */
export function assetInScope(
  asset: Pick<Asset, 'brandId'>,
  overlay: Pick<AssetClaimsInput, 'marketIds'> | undefined,
  allowed: Set<string> | null,
  regionId?: string,
): boolean {
  if (!inBrandScope(asset.brandId, allowed)) return false;
  return !regionId || !overlay?.marketIds.length || overlay.marketIds.includes(regionId);
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

export interface GuardrailsSeed {
  assetClaims: AssetClaimsRecord[];
}

/** An id no rule uses, so the flag has a case on every pack. */
export const SEEDED_MISSING_RULE_ID = 'GRD-404';

/**
 * GRD-010: on Meridian, AST-003 cites a rule that exists (Assumption: GRD-001, the corporate
 * ban it must respect). GRD-009: AST-009, the Hearth Tea zero-sugar label, records its claim.
 */
const CPG_CITED_RULE = 'GRD-001';

function cpgAssetClaims(db: SeedDB, market: BrandMarketSeed): AssetClaimsRecord[] {
  const label = db.assets.find((a) => a.id === 'AST-009');
  const claim = market.claims.find((c) => c.id === 'CLM-005');
  if (!label || !claim) return [];
  return [{
    ...BLANK_ASSET_CLAIMS,
    id: label.id,
    claimIds: [claim.id],
    citedRuleIds: market.rules.filter((r) => r.claimId === claim.id).map((r) => r.id),
    marketIds: [...claim.markets],
    personaIds: [...claim.personaIds],
    usageTags: ['external-document'],
    copy: claim.wording,
  }];
}

function buildAssetClaims(db: SeedDB, market: BrandMarketSeed, pack: DemoPackId): AssetClaimsRecord[] {
  const missingRule = pack === 'cpg' ? CPG_CITED_RULE : SEEDED_MISSING_RULE_ID;
  /* A claim in review keeps its rule, so its brand's asset still cites one. */
  const brandClaim = (brandId: string): Claim | undefined =>
    market.claims.find((c) => c.brandId === brandId && RULED_CLAIM_STATUSES.includes(c.status));
  const allowedRule = (claim: Claim | undefined): string[] =>
    market.rules.filter((r) => r.claimId === claim?.id).map((r) => r.id);
  const seeded = (brandIndex: number, patch: (claim: Claim | undefined) => Partial<AssetClaimsInput>): AssetClaimsRecord[] => {
    const brand = db.brands[brandIndex % db.brands.length];
    const asset = db.assets.find((a) => a.brandId === brand.id);
    if (!asset) return [];
    const claim = brandClaim(brand.id);
    return [{
      ...BLANK_ASSET_CLAIMS,
      id: asset.id,
      claimIds: claim ? [claim.id] : [],
      marketIds: claim ? claim.markets.slice(0, 1) : [],
      personaIds: claim?.personaIds ?? [],
      copy: claim?.wording ?? '',
      ...patch(claim),
    }];
  };
  return [
    ...seeded(0, (claim) => ({ citedRuleIds: allowedRule(claim), usageTags: ['external-document'] })),
    ...seeded(1, (claim) => ({ citedRuleIds: [...allowedRule(claim), missingRule] })),
    ...seeded(3, (claim) => ({
      citedRuleIds: allowedRule(claim),
      usageTags: ['external-document', 'boilerplate-edited'],
      copy: `${claim?.wording ?? ''} Switch today for guaranteed results.`,
    })),
    ...(pack === 'cpg' ? cpgAssetClaims(db, market) : []),
  ];
}

const cache = new Map<DemoPackId, GuardrailsSeed>();

export function getGuardrailsSeed(pack: DemoPackId = activeDemoPackId()): GuardrailsSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built: GuardrailsSeed = { assetClaims: buildAssetClaims(getPackDB(pack), getBrandMarketSeed(pack), pack) };
  cache.set(pack, built);
  return built;
}
