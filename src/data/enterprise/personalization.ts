/**
 * M9.1 Real-Time Decisioning and Personalization.
 *
 * A decision rule (per brand) joins an audience condition, offers and a priority.
 * Its variants point at live content entries (M6.2). A bandit test moves traffic
 * between a rule's variants, and the lift report reads the same counts.
 *
 *   - Audience conditions reuse the segment rule language in `stp.ts`: `parseRule`
 *     reads them, `profileFacts` and `ruleMatches` test them against a person.
 *   - Lift is `testResult` from `loop.ts`, the same statistics as M8.2.
 *   - Guardrails scan with `scanProhibitedWording` over the entry's fields plus the
 *     variant's own copy, against the live rule list. An entry carries no claims,
 *     so wording alone decides, as it does for M6.2.
 *   - Consent is `consentDecision` over `graphConsent`, so a withdrawal on a merged
 *     profile still counts. A person with no valid consent on any channel gets the
 *     fallback, and their profile is not read to pick a rule.
 *
 * Nothing here calls out. Exposures and conversions are seeded, and a test only
 * moves when someone presses the labelled simulate control.
 *
 * The seed's deliberate states, so every acceptance check has a case on first load:
 *   showcase brand, rule 1   a draft variant with a prohibited claim, and a test
 *                            with a variant below the minimum exposures
 *   showcase brand, rule 2   one active variant, so pausing it is blocked
 *   showcase brand, rule 3   a draft rule with no fallback, so it cannot publish
 *   brand with no approved entry   draft rules waiting on content
 *
 * The showcase brand is a live brand the people who act on these cases hold, so
 * they are reachable by the roles the spec names and not only by the CMO.
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtDateShort, plural } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import type { Account } from './accounts';
import { brandInScope, type AutomationScope, type BrandUnits } from './automation';
import type { GuardrailRule, PersonaProfile } from './brandMarket';
import { getBrandMarketSeed } from './brandMarket';
import { getChannelCreativeSeed, type ContentEntry, type EntryState } from './channelCreative';
import {
  CONSENT_CHANNELS, consentDecision, getCustomerDataSeed,
  type BrandRelationship, type ConsentChannel, type ConsentNotice, type ConsentRecord, type Individual,
} from './customerData';
import { rulesForAsset, scanProhibitedWording } from './guardrails';
import { businessModelOf, getEnterpriseDB } from './index';
import { testResult, type TestResult } from './loop';
import type { GovernedTileView } from './scorecard';
import { parseRule, profileFacts, ruleMatches } from './stp';
import { PACK_PROFILES } from './packProfiles';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, MeasureUnit, Offer } from './types';

export const PERSONALIZATION_COLLECTIONS = {
  rules: 'personalization.rules',
  variants: 'personalization.variants',
  tests: 'personalization.banditTests',
} as const;

export type PersonalizationErrors = Record<string, string | undefined>;

export const hasErrors = (errors: PersonalizationErrors): boolean => Object.values(errors).some(Boolean);

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

/** The spec's roles do not exist, so these stand in for them. */
export const PERSONALIZATION_MANAGER_ROLE: AppRole = 'Campaign Manager';
/** Where a rule lands on the page is platform configuration, so it stays the Platform Admin's. */
export const WEB_DEVELOPER_ROLE: AppRole = 'Platform Admin';
/**
 * XC-020: tuning a live test changes who sees what, so it is the personalization manager's,
 * not the Platform Admin's, which reads the bandit.
 */
export const DATA_SCIENTIST_ROLE: AppRole = PERSONALIZATION_MANAGER_ROLE;
export const CONTENT_OWNER_ROLE: AppRole = 'Content Manager';
/** Accountable for the work, so the CMO can edit. Tuning stays with the data scientist. */
const OVERSIGHT_ROLE: AppRole = 'CMO';

const holdsBrand = (role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean =>
  role === OVERSIGHT_ROLE || actorBrandIds.includes(brandId);

/** FR-9.1.01. The personalization manager edits rules for the brands they hold. */
export function canEditDecisionRules(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return (role === PERSONALIZATION_MANAGER_ROLE || role === OVERSIGHT_ROLE) && holdsBrand(role, brandId, actorBrandIds);
}

/** FR-9.1.02. The content owner supplies variants. */
export function canSupplyVariants(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return (role === CONTENT_OWNER_ROLE || role === OVERSIGHT_ROLE) && holdsBrand(role, brandId, actorBrandIds);
}

/** Activating and pausing belongs to whoever runs the rule or supplies the content. */
export function canOperateVariants(role: AppRole, brandId: string, actorBrandIds: readonly string[]): boolean {
  return canEditDecisionRules(role, brandId, actorBrandIds) || canSupplyVariants(role, brandId, actorBrandIds);
}

/** FR-9.1.03. The data scientist tunes the model: minimum share, traffic, start and end. */
export function canTuneBandit(role: AppRole): boolean {
  return role === DATA_SCIENTIST_ROLE;
}

/** Stepping changes no setting, so whoever runs the rule can step it too. */
export function canSimulateBandit(role: AppRole): boolean {
  return canTuneBandit(role) || role === PERSONALIZATION_MANAGER_ROLE || role === OVERSIGHT_ROLE;
}

/** The web developer owns where a rule lands on the page. */
export function canIntegrate(role: AppRole): boolean {
  return role === WEB_DEVELOPER_ROLE;
}

export function roleNote(role: AppRole): string {
  const held = `Personalization manager is held by ${PERSONALIZATION_MANAGER_ROLE}, who also tunes tests as the data scientist. Web developer is held by ${WEB_DEVELOPER_ROLE}, content owner by ${CONTENT_OWNER_ROLE}.`;
  if (role === OVERSIGHT_ROLE) return `You can edit rules and variants and step a test. Tuning stays with the data scientist. ${held}`;
  if (role === PERSONALIZATION_MANAGER_ROLE) return `You edit decision rules, run variants, and step and tune tests. ${held}`;
  if (role === CONTENT_OWNER_ROLE) return `You supply variants and run them. Rules are read only. ${held}`;
  if (role === WEB_DEVELOPER_ROLE) return `You set placements. Rules, variants and tests are read only. ${held}`;
  return `Read only. ${held}`;
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export type RuleStatus = 'Draft' | 'Published';
export type VariantStatus = 'Draft' | 'Active' | 'Paused';
export type TestStatus = 'Running' | 'Complete';

/** Scenario coverage: B2B reads as account pages and gated content, B2C as recommendations and offers. */
export type Surface = 'Account page' | 'Gated content' | 'Loyalty page' | 'Refill reminder' | 'Product recommendation' | 'Offer';

export const B2B_SURFACES: readonly Surface[] = ['Account page', 'Gated content'];
export const B2C_SURFACES: readonly Surface[] = ['Product recommendation', 'Offer'];
/**
 * PZN-001, XC-B2B. A company that sells through retailers (its accounts are retail chains,
 * `tradeAccounts`) has no lead funnel to target, so a mixed brand's own surfaces are
 * consumer ones: the loyalty page and the refill reminder, not account pages and gated content.
 */
export const RETAIL_SURFACES: readonly Surface[] = ['Loyalty page', 'Refill reminder'];

const sellsThroughRetail = (pack: DemoPackId): boolean => Boolean(PACK_PROFILES[pack]?.tradeAccounts);

export function surfacesFor(model: BusinessModel, pack: DemoPackId = activeDemoPackId()): readonly Surface[] {
  const own = sellsThroughRetail(pack) ? RETAIL_SURFACES : B2B_SURFACES;
  if (model === 'B2B') return own;
  if (model === 'B2C') return B2C_SURFACES;
  return [...own, ...B2C_SURFACES];
}

export interface DecisionRule {
  id: string;
  name: string;
  /** Decision rules are per brand. */
  brandId: string;
  /** Empty for every region. */
  regionId: string;
  surface: Surface;
  /** The audience, in the rule language of `stp.ts`. */
  condition: string;
  /** Catalogue offer ids, or `contentOfferId` for an entry offered as content. */
  offerIds: string[];
  /** 1 is decided first. Unique within a brand. */
  priority: number;
  status: RuleStatus;
  /** Empty until chosen, and a rule without one cannot be published. */
  fallbackVariantId: string;
  /** What lift is measured against. Empty until chosen. */
  controlVariantId: string;
  /** Next best action for one persona. Empty for every persona. */
  personaId: string;
  ownerStakeholderId: string;
  /** The slot on the page, set by the web developer. Empty until integrated. */
  placementId: string;
  /** ISO date; empty until published. */
  publishedOn: string;
}

export interface Variant {
  id: string;
  ruleId: string;
  name: string;
  /** A content entry in `CREATIVE_COLLECTIONS.entries`. */
  entryId: string;
  status: VariantStatus;
  /** Copy that replaces the entry's field for this variant only, keyed by field. */
  overrides: Record<string, string>;
  ownerStakeholderId: string;
}

export interface BanditArm {
  variantId: string;
  exposures: number;
  conversions: number;
}

export interface ArmAllocation {
  variantId: string;
  visitors: number;
  /** Share of this step's traffic, in percent. */
  sharePct: number;
}

/** One simulated step. It keeps the floor that applied, so a later change cannot rewrite it. */
export interface BanditStep {
  step: number;
  minimumSharePct: number;
  allocations: ArmAllocation[];
}

export interface BanditTest {
  id: string;
  name: string;
  ruleId: string;
  brandId: string;
  status: TestStatus;
  /** The share every live variant keeps, in percent. */
  minimumSharePct: number;
  /** Exposures one simulated step hands out. */
  trafficPerStep: number;
  /** SC-07. B2B results roll up to the account. */
  unit: MeasureUnit;
  arms: BanditArm[];
  history: BanditStep[];
}

export interface PersonalizationSeed {
  rules: DecisionRule[];
  variants: Variant[];
  tests: BanditTest[];
}

type EntryView = Pick<ContentEntry, 'id' | 'title' | 'brandId' | 'state' | 'fields'>;

/** Everything a rule or variant check reads. The page passes live records. */
export interface VariantContext {
  rules: readonly DecisionRule[];
  variants: readonly Variant[];
  tests: readonly BanditTest[];
  entries: readonly EntryView[];
  /** Live `BRAND_COLLECTIONS.rules`. */
  guardrails: readonly (GuardrailRule & { productId?: string })[];
  offers: readonly Pick<Offer, 'id' | 'productId'>[];
}

/* ------------------------------------------------------------------ */
/* Offers                                                              */
/* ------------------------------------------------------------------ */

const CONTENT_OFFER_PREFIX = 'ENTRY:';

/** A brand with no product catalogue can still offer content, as a gated download does. */
export const contentOfferId = (entryId: string): string => `${CONTENT_OFFER_PREFIX}${entryId}`;

export interface OfferOption {
  value: string;
  label: string;
}

export function offerOptions(
  brandId: string,
  edb: Pick<EnterpriseDB, 'offers' | 'products' | 'brandProfiles'>,
  entries: readonly Pick<ContentEntry, 'id' | 'title' | 'brandId' | 'state'>[],
): OfferOption[] {
  const products = edb.products.filter((p) => p.brandId === brandId);
  const catalogue = edb.offers
    .filter((o) => products.some((p) => p.id === o.productId))
    .map((o) => ({ value: o.id, label: `${o.name} (${o.sku})` }));
  const model = edb.brandProfiles.find((b) => b.brandId === brandId)?.businessModel ?? 'mixed';
  const kind = model === 'B2C' ? 'Content offer' : 'Gated content';
  const content = entries
    .filter((e) => e.brandId === brandId && e.state !== 'Archived')
    .map((e) => ({ value: contentOfferId(e.id), label: `${kind}: ${e.title}` }));
  return [...catalogue, ...content];
}

export function offerLabel(
  offerId: string,
  offers: readonly Pick<Offer, 'id' | 'name'>[],
  entries: readonly Pick<ContentEntry, 'id' | 'title'>[],
): string {
  if (offerId.startsWith(CONTENT_OFFER_PREFIX)) {
    return entries.find((e) => contentOfferId(e.id) === offerId)?.title ?? offerId;
  }
  return offers.find((o) => o.id === offerId)?.name ?? offerId;
}

/* ------------------------------------------------------------------ */
/* FR-9.1.05 Guardrails                                                */
/* ------------------------------------------------------------------ */

/** FR-6.2.04. Only reviewed content goes out, so a variant cannot serve anything earlier. */
export const DELIVERABLE_ENTRY_STATES: readonly EntryState[] = ['Approved', 'Scheduled', 'Published'];

export const isDeliverable = (entry: Pick<ContentEntry, 'state'>): boolean => DELIVERABLE_ENTRY_STATES.includes(entry.state);

/** The entry's fields with this variant's copy on top, which is what would go out. */
export function effectiveFields(
  variant: Pick<Variant, 'overrides'>,
  entry: Pick<ContentEntry, 'fields'> | undefined,
): Record<string, string> {
  const own = Object.fromEntries(Object.entries(variant.overrides).filter(([, text]) => text.trim() !== ''));
  return { ...entry?.fields, ...own };
}

export interface VariantHit {
  ruleId: string;
  phrase: string;
  found: string;
  fieldKey: string;
  fieldLabel: string;
  message: string;
}

const fieldLabelOf = (key: string, variant: Pick<Variant, 'overrides'>): string => {
  const name = key.split('@')[0];
  const label = `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  return variant.overrides[key]?.trim() ? `${label} (variant copy)` : label;
};

/** Corporate rules bind every brand, a brand rule its own variants, a product rule that product's offers. */
export function bindingRules<T extends { brandId: string; productId?: string }>(
  rules: readonly T[],
  brandId: string,
  productIds: readonly string[],
): T[] {
  const found = [undefined, ...productIds].flatMap((productId) => rulesForAsset(rules, brandId, productId));
  return [...new Set(found)];
}

const productIdsOf = (rule: Pick<DecisionRule, 'offerIds'>, offers: VariantContext['offers']): string[] =>
  rule.offerIds.flatMap((id) => offers.filter((o) => o.id === id).map((o) => o.productId));

const ruleOf = (variant: Pick<Variant, 'ruleId'>, ctx: Pick<VariantContext, 'rules'>): DecisionRule | undefined =>
  ctx.rules.find((r) => r.id === variant.ruleId);

const entryOf = (variant: Pick<Variant, 'entryId'>, ctx: Pick<VariantContext, 'entries'>): EntryView | undefined =>
  ctx.entries.find((e) => e.id === variant.entryId);

/** FR-9.1.05. Every prohibited phrase in what this variant would send out. */
export function variantHits(
  variant: Pick<Variant, 'ruleId' | 'entryId' | 'overrides'>,
  ctx: Pick<VariantContext, 'rules' | 'entries' | 'guardrails' | 'offers'>,
): VariantHit[] {
  const rule = ruleOf(variant, ctx);
  if (!rule) return [];
  const binding = bindingRules(ctx.guardrails, rule.brandId, productIdsOf(rule, ctx.offers));
  const seen = new Set<string>();
  return Object.entries(effectiveFields(variant, entryOf(variant, ctx))).flatMap(([key, text]): VariantHit[] =>
    scanProhibitedWording(text, binding).flatMap((hit) => {
      const id = `${hit.ruleId}|${key}`;
      if (seen.has(id)) return [];
      seen.add(id);
      const fieldLabel = fieldLabelOf(key, variant);
      return [{
        ruleId: hit.ruleId,
        phrase: hit.phrase,
        found: hit.found,
        fieldKey: key,
        fieldLabel,
        message: `Rule ${hit.ruleId} prohibits "${hit.phrase}", found in ${fieldLabel}.`,
      }];
    }),
  );
}

/** Every rule the guardrail pass applies to this variant, for the tab's count. */
export function rulesAppliedTo(
  variant: Pick<Variant, 'ruleId'>,
  ctx: Pick<VariantContext, 'rules' | 'guardrails' | 'offers'>,
): GuardrailRule[] {
  const rule = ruleOf(variant, ctx);
  return rule ? bindingRules(ctx.guardrails, rule.brandId, productIdsOf(rule, ctx.offers)) : [];
}

/** What stops the content going out, whatever the variant's status. */
function contentBlockers(variant: Variant, ctx: VariantContext): string[] {
  const rule = ruleOf(variant, ctx);
  const entry = entryOf(variant, ctx);
  if (!rule) return ['This variant is not on a decision rule.'];
  if (!entry) return ['The linked content entry no longer exists.'];
  const reasons: string[] = [];
  if (entry.brandId !== rule.brandId) reasons.push(`${entry.title} belongs to another brand.`);
  if (!isDeliverable(entry)) {
    reasons.push(`${entry.title} is ${entry.state.toLowerCase()}. Only approved content can be served.`);
  }
  return [...reasons, ...variantHits(variant, ctx).map((hit) => hit.message)];
}

/** Served today: active, on deliverable content, and clear of every brand rule. */
export function isServable(variant: Variant, ctx: VariantContext): boolean {
  return variant.status === 'Active' && contentBlockers(variant, ctx).length === 0;
}

export const variantsOfRule = (ruleId: string, variants: readonly Variant[]): Variant[] =>
  variants.filter((v) => v.ruleId === ruleId);

export const servableVariants = (ruleId: string, ctx: VariantContext): Variant[] =>
  variantsOfRule(ruleId, ctx.variants).filter((v) => isServable(v, ctx));

/**
 * FR-9.1.05. Why a variant cannot go live. The same check covers publishing and
 * activating, including a resume, so a paused variant cannot slip back past it.
 */
export function activationBlockers(variant: Variant, ctx: VariantContext): string[] {
  const reasons = contentBlockers(variant, ctx);
  const test = runningTestOf(variant.ruleId, ctx.tests);
  /* A resume counts too: the floor may have been raised while this arm was out. */
  if (test) {
    const armCount = servableVariants(variant.ruleId, ctx).filter((v) => v.id !== variant.id).length + 1;
    const problem = floorProblem(test.minimumSharePct, armCount, test.trafficPerStep);
    if (problem) reasons.push(`The running test cannot take another variant. ${problem}`);
  }
  return reasons;
}

/* ------------------------------------------------------------------ */
/* FR-9.1.02 Variant manager                                           */
/* ------------------------------------------------------------------ */

/**
 * FR-9.1.02. Null when the variant can be paused. Pausing writes to the variant
 * alone, so the rule does not change. A variant that is active but breaks a rule
 * is not being served, so it does not count as the one left standing.
 */
export function pauseBlock(variant: Variant, ctx: VariantContext): string | null {
  if (variant.status !== 'Active') return 'Only an active variant can be paused.';
  const rule = ruleOf(variant, ctx);
  const others = servableVariants(variant.ruleId, ctx).filter((v) => v.id !== variant.id);
  if (others.length === 0) {
    return `${variant.name} is the last active variant of ${rule?.name ?? 'this rule'}. Activate another variant before pausing this one.`;
  }
  if (rule?.status === 'Published' && rule.fallbackVariantId === variant.id) {
    return `${variant.name} is the fallback of ${rule.name}, which is published. Choose another fallback first.`;
  }
  return null;
}

/** Why a variant cannot be deleted, or null. The same two rules as pausing it. */
export function deleteBlock(variant: Variant, ctx: VariantContext): string | null {
  const rule = ruleOf(variant, ctx);
  if (rule?.fallbackVariantId === variant.id && rule.status === 'Published') {
    return `${variant.name} is the fallback of ${rule.name}, which is published. Choose another fallback first.`;
  }
  const others = servableVariants(variant.ruleId, ctx).filter((v) => v.id !== variant.id);
  if (rule?.status === 'Published' && isServable(variant, ctx) && others.length === 0) {
    return `${variant.name} is the last active variant of ${rule.name}.`;
  }
  return null;
}

/** What a delete would leave pointing at nothing. */
export function variantLinks(variant: Variant, ctx: Pick<VariantContext, 'rules' | 'tests'>): string[] {
  const rule = ruleOf(variant, ctx);
  return [
    ...(rule?.fallbackVariantId === variant.id ? [`Fallback of ${rule.name}`] : []),
    ...(rule?.controlVariantId === variant.id ? [`Control of ${rule.name}`] : []),
    ...ctx.tests.filter((t) => t.arms.some((a) => a.variantId === variant.id)).map((t) => `Arm of ${t.name}`),
  ];
}

export interface VariantDraft {
  name: string;
  ruleId: string;
  entryId: string;
  headline: string;
  summary: string;
}

export const emptyVariantDraft = (ruleId = ''): VariantDraft => ({ name: '', ruleId, entryId: '', headline: '', summary: '' });

export function draftFromVariant(variant: Variant): VariantDraft {
  return {
    name: variant.name,
    ruleId: variant.ruleId,
    entryId: variant.entryId,
    headline: variant.overrides.title ?? '',
    summary: variant.overrides.summary ?? '',
  };
}

export function variantFieldsFromDraft(draft: VariantDraft): Pick<Variant, 'name' | 'ruleId' | 'entryId' | 'overrides'> {
  const overrides: Record<string, string> = {};
  if (draft.headline.trim()) overrides.title = draft.headline.trim();
  if (draft.summary.trim()) overrides.summary = draft.summary.trim();
  return { name: draft.name.trim(), ruleId: draft.ruleId, entryId: draft.entryId, overrides };
}

export function validateVariantDraft(
  draft: VariantDraft,
  ctx: Pick<VariantContext, 'rules' | 'variants' | 'entries'>,
  editingId?: string,
): PersonalizationErrors {
  const errors: PersonalizationErrors = {};
  const name = draft.name.trim();
  const rule = ctx.rules.find((r) => r.id === draft.ruleId);
  const entry = ctx.entries.find((e) => e.id === draft.entryId);
  if (!name) errors.name = 'Enter a name.';
  else if (ctx.variants.some((v) => v.id !== editingId && v.ruleId === draft.ruleId && v.name.toLowerCase() === name.toLowerCase())) {
    errors.name = 'This rule already has a variant with that name.';
  }
  if (!rule) errors.ruleId = 'Choose a decision rule.';
  if (!entry) errors.entryId = 'Link a content entry.';
  else if (rule && entry.brandId !== rule.brandId) errors.entryId = "Choose an entry from the rule's brand.";
  else if (entry.state === 'Archived') errors.entryId = 'This entry is archived.';
  return errors;
}

/* ------------------------------------------------------------------ */
/* FR-9.1.01 Decision rules                                            */
/* ------------------------------------------------------------------ */

/** Null when the rule has a fallback that could actually be served. */
export function fallbackProblem(rule: Pick<DecisionRule, 'id' | 'fallbackVariantId'>, ctx: VariantContext): string | null {
  if (!rule.fallbackVariantId) return 'This rule has no fallback variant.';
  const fallback = ctx.variants.find((v) => v.id === rule.fallbackVariantId);
  if (!fallback || fallback.ruleId !== rule.id) return 'The fallback variant is not on this rule.';
  if (fallback.status !== 'Active') return `The fallback variant ${fallback.name} is ${fallback.status.toLowerCase()}, so it cannot be served.`;
  const blockers = contentBlockers(fallback, ctx);
  return blockers.length > 0 ? `The fallback variant ${fallback.name} cannot be served. ${blockers[0]}` : null;
}

/** FR-9.1.01 and FR-9.1.05. Empty when the rule can be published. */
export function rulePublishBlockers(rule: DecisionRule, ctx: VariantContext): string[] {
  const reasons: string[] = [];
  const parsed = parseRule(rule.condition);
  if (parsed.readable === false) reasons.push(`The audience condition cannot be read: ${parsed.reason}.`);
  if (rule.offerIds.length === 0) reasons.push('Add at least one offer.');
  const problem = fallbackProblem(rule, ctx);
  if (problem) reasons.push(problem);
  const own = variantsOfRule(rule.id, ctx.variants);
  if (!own.some((v) => isServable(v, ctx)) && !problem) reasons.push('This rule has no active variant that can be served.');
  own
    .filter((v) => v.status === 'Active')
    .forEach((v) => variantHits(v, ctx).forEach((hit) => reasons.push(`${v.name}: ${hit.message}`)));
  return [...new Set(reasons)];
}

export interface RuleDraft {
  name: string;
  brandId: string;
  regionId: string;
  surface: Surface | '';
  condition: string;
  offerIds: string[];
  priority: string;
  personaId: string;
  fallbackVariantId: string;
  controlVariantId: string;
}

export const emptyRuleDraft = (brandId = ''): RuleDraft => ({
  name: '', brandId, regionId: '', surface: '', condition: '', offerIds: [], priority: '', personaId: '',
  fallbackVariantId: '', controlVariantId: '',
});

export function draftFromRule(rule: DecisionRule): RuleDraft {
  const { name, brandId, regionId, surface, condition, offerIds, personaId, fallbackVariantId, controlVariantId } = rule;
  return { name, brandId, regionId, surface, condition, offerIds, priority: String(rule.priority), personaId, fallbackVariantId, controlVariantId };
}

export function ruleFieldsFromDraft(draft: RuleDraft): Omit<DecisionRule, 'id' | 'status' | 'ownerStakeholderId' | 'placementId' | 'publishedOn'> {
  return {
    name: draft.name.trim(),
    brandId: draft.brandId,
    regionId: draft.regionId,
    surface: draft.surface as Surface,
    condition: draft.condition.trim(),
    offerIds: draft.offerIds,
    priority: Number(draft.priority),
    personaId: draft.personaId,
    fallbackVariantId: draft.fallbackVariantId,
    controlVariantId: draft.controlVariantId,
  };
}

/** The next free priority for a brand, so a new rule never lands on a taken one. */
export function nextPriority(brandId: string, rules: readonly Pick<DecisionRule, 'brandId' | 'priority'>[]): number {
  return rules.filter((r) => r.brandId === brandId).reduce((top, r) => Math.max(top, r.priority), 0) + 1;
}

export function validateRuleDraft(
  draft: RuleDraft,
  ctx: VariantContext,
  model: BusinessModel,
  allowedOfferIds: readonly string[],
  editing?: DecisionRule,
): PersonalizationErrors {
  const errors: PersonalizationErrors = {};
  const name = draft.name.trim();
  const peers = ctx.rules.filter((r) => r.brandId === draft.brandId && r.id !== editing?.id);
  if (!name) errors.name = 'Enter a name.';
  else if (peers.some((r) => r.name.toLowerCase() === name.toLowerCase())) errors.name = 'This brand already has a rule with that name.';
  if (!draft.brandId) errors.brandId = 'Choose a brand.';
  if (!draft.surface) errors.surface = 'Choose where this rule shows.';
  else if (!surfacesFor(model).includes(draft.surface)) errors.surface = "This surface does not apply to the brand's business model.";
  const parsed = parseRule(draft.condition);
  if (parsed.readable === false) errors.condition = `The audience condition cannot be read: ${parsed.reason}.`;
  if (draft.offerIds.length === 0) errors.offerIds = 'Choose at least one offer.';
  else if (draft.offerIds.some((id) => !allowedOfferIds.includes(id))) errors.offerIds = "Choose offers from the rule's brand.";
  const priority = Number(draft.priority);
  if (!Number.isInteger(priority) || priority < 1) errors.priority = 'Enter a whole number from 1.';
  else {
    const taken = peers.find((r) => r.priority === priority);
    if (taken) errors.priority = `Priority ${priority} is held by ${taken.name}.`;
  }
  const own = editing ? variantsOfRule(editing.id, ctx.variants) : [];
  if (draft.fallbackVariantId && !own.some((v) => v.id === draft.fallbackVariantId)) {
    errors.fallbackVariantId = 'The fallback must be one of this rule\'s variants.';
  }
  if (draft.controlVariantId && !own.some((v) => v.id === draft.controlVariantId)) {
    errors.controlVariantId = 'The control must be one of this rule\'s variants.';
  }
  /* A published rule stays publishable, so an edit cannot take its fallback away. */
  if (editing?.status === 'Published' && !errors.fallbackVariantId) {
    const problem = fallbackProblem({ id: editing.id, fallbackVariantId: draft.fallbackVariantId }, ctx);
    if (problem) errors.fallbackVariantId = problem;
  }
  return errors;
}

/** Scope reads the rule's brand and, when it names one, its region. */
export function decisionRuleInScope(
  rule: Pick<DecisionRule, 'brandId' | 'regionId'>,
  scope: AutomationScope,
  units: BrandUnits,
): boolean {
  if (!brandInScope(rule.brandId, scope, units)) return false;
  return !scope.regionId || !rule.regionId || rule.regionId === scope.regionId;
}

/** SC-04. A user sees only the brands they hold. */
export const heldBrandIds = (brands: readonly { id: string }[], actorBrandIds: readonly string[]): string[] =>
  brands.map((b) => b.id).filter((id) => actorBrandIds.includes(id));

export const byPriority = <T extends Pick<DecisionRule, 'priority' | 'id'>>(rules: readonly T[]): T[] =>
  [...rules].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id, DEFAULT_LOCALE));

/* ------------------------------------------------------------------ */
/* Consent                                                             */
/* ------------------------------------------------------------------ */

/** The people a simulation reads. `consent` is the graph view from `graphConsent`. */
export interface SampleContext {
  individuals: readonly Individual[];
  relationships: readonly BrandRelationship[];
  consent: readonly ConsentRecord[];
  notices: readonly ConsentNotice[];
  accounts: readonly Pick<Account, 'id' | 'industry' | 'employees' | 'tier'>[];
  db: Pick<SeedDB, 'regions' | 'brands' | 'customerPersonas'>;
}

export interface Eligibility {
  eligible: boolean;
  /** The channels with valid consent. */
  channels: ConsentChannel[];
  reason: string;
}

/** One valid channel is enough. With none, only the fallback may be shown. */
export function personEligibility(
  person: Pick<Individual, 'id' | 'regionId'>,
  brandId: string,
  sample: Pick<SampleContext, 'consent' | 'notices' | 'relationships'>,
): Eligibility {
  const decisions = CONSENT_CHANNELS.map((channel) => ({
    channel,
    decision: consentDecision(
      { individualId: person.id, brandId, channel, market: person.regionId },
      sample.consent,
      sample.notices,
      sample.relationships,
    ),
  }));
  const channels = decisions.filter((d) => d.decision.allowed).map((d) => d.channel);
  return channels.length > 0
    ? { eligible: true, channels, reason: `Valid consent for ${channels.join(', ')}.` }
    : { eligible: false, channels, reason: decisions.map((d) => d.decision.reason).join(' ') };
}

/** Real seeded people who hold a relationship with the brand. An erased person is never a sample. */
export function samplePeople(brandId: string, sample: Pick<SampleContext, 'individuals' | 'relationships'>, regionId?: string): Individual[] {
  const held = new Set(sample.relationships.filter((r) => r.brandId === brandId).map((r) => r.individualId));
  return sample.individuals.filter((p) => held.has(p.id) && !p.anonymised && (!regionId || p.regionId === regionId));
}

/* ------------------------------------------------------------------ */
/* FR-9.1.01 Simulation                                                */
/* ------------------------------------------------------------------ */

export type DecisionOutcome = 'Personalised' | 'Fallback' | 'Nothing to serve';

export interface ProfileDecision {
  personId: string;
  eligible: boolean;
  outcome: DecisionOutcome;
  /** The rule that decided, or that supplied the fallback. Empty when none did. */
  ruleId: string;
  /** Empty only when nothing can be served. */
  variantId: string;
  reason: string;
}

/** Only this brand's relationships are read, so one brand's persona cannot steer another's rule. */
function factsFor(person: Individual, brandId: string, sample: SampleContext) {
  const held = sample.relationships.filter((r) => r.individualId === person.id && r.brandId === brandId);
  return { held, facts: profileFacts(person, held, { accounts: sample.accounts, db: sample.db as SeedDB }) };
}

/** Whether the rule's region, persona and audience condition all take this person in. */
export function ruleCovers(rule: DecisionRule, person: Individual, sample: SampleContext): boolean {
  if (rule.regionId && rule.regionId !== person.regionId) return false;
  const { held, facts } = factsFor(person, rule.brandId, sample);
  if (rule.personaId && !held.some((r) => r.personaId === rule.personaId)) return false;
  const parsed = parseRule(rule.condition);
  return parsed.readable && ruleMatches(parsed.groups, facts);
}

/** The first rule in priority order with a fallback that can be served. */
function setFallback(rules: readonly DecisionRule[], ctx: VariantContext): { rule: DecisionRule; variant: Variant } | null {
  for (const rule of rules) {
    const variant = ctx.variants.find((v) => v.id === rule.fallbackVariantId);
    if (variant && variant.ruleId === rule.id && isServable(variant, ctx)) return { rule, variant };
  }
  return null;
}

const fallbackDecision = (
  person: Pick<Individual, 'id'>,
  eligible: boolean,
  why: string,
  rules: readonly DecisionRule[],
  ctx: VariantContext,
): ProfileDecision => {
  const found = setFallback(rules, ctx);
  if (!found) {
    return { personId: person.id, eligible, outcome: 'Nothing to serve', ruleId: '', variantId: '', reason: `${why} No fallback variant can be served.` };
  }
  return { personId: person.id, eligible, outcome: 'Fallback', ruleId: found.rule.id, variantId: found.variant.id, reason: why };
};

/** The shares the rule serves today: the running test's, or even with no test. */
export function servingAllocation(rule: Pick<DecisionRule, 'id'>, ctx: VariantContext): ArmAllocation[] {
  const test = runningTestOf(rule.id, ctx.tests);
  const live = servableVariants(rule.id, ctx);
  if (test) return banditAllocation(liveArms(test, live), test.minimumSharePct, test.trafficPerStep);
  return banditAllocation(live.map((v) => ({ variantId: v.id, exposures: 0, conversions: 0 })), 0, DEFAULT_TRAFFIC_PER_STEP);
}

/** A stable point in the traffic, so the same person always lands on the same variant. */
function pickArm(personId: string, ruleId: string, allocation: readonly ArmAllocation[]): ArmAllocation {
  const total = allocation.reduce((sum, a) => sum + a.visitors, 0);
  const point = stableFraction(`${personId}|${ruleId}`) * total;
  let reached = 0;
  for (const arm of allocation) {
    reached += arm.visitors;
    if (point < reached) return arm;
  }
  return allocation[allocation.length - 1];
}

/**
 * FR-9.1.01. Which variant this person would receive from a brand's rules. Consent
 * comes first: without it the profile is not read and the fallback is served.
 */
export function decideProfile(
  person: Individual,
  brandId: string,
  rules: readonly DecisionRule[],
  ctx: VariantContext,
  sample: SampleContext,
): ProfileDecision {
  const ordered = byPriority(rules);
  const consent = personEligibility(person, brandId, sample);
  if (!consent.eligible) return fallbackDecision(person, false, `No valid consent on any channel. ${consent.reason}`, ordered, ctx);

  const rule = ordered.find((r) => ruleCovers(r, person, sample));
  if (!rule) return fallbackDecision(person, true, 'No rule matched this profile.', ordered, ctx);

  const allocation = servingAllocation(rule, ctx);
  if (allocation.length === 0) return fallbackDecision(person, true, `${rule.name} has no active variant.`, ordered, ctx);
  const arm = pickArm(person.id, rule.id, allocation);
  return {
    personId: person.id,
    eligible: true,
    outcome: 'Personalised',
    ruleId: rule.id,
    variantId: arm.variantId,
    reason: `Matched ${rule.name} at priority ${rule.priority}, ${arm.sharePct.toFixed(1)}% of traffic.`,
  };
}

/** FR-9.1.01. How many eligible people a rule's audience reaches, for the editor. */
export function audienceCount(
  rule: DecisionRule,
  sample: SampleContext,
  regionId?: string,
): { matched: number; people: number } {
  const people = samplePeople(rule.brandId, sample, regionId);
  const eligible = people.filter((p) => personEligibility(p, rule.brandId, sample).eligible);
  return { matched: eligible.filter((p) => ruleCovers(rule, p, sample)).length, people: people.length };
}

/** Published rules decide. The rest wait until they pass the publish check. */
export const liveRulesOf = (brandId: string, rules: readonly DecisionRule[]): DecisionRule[] =>
  rules.filter((r) => r.brandId === brandId && r.status === 'Published');

export function simulate(
  brandId: string,
  rules: readonly DecisionRule[],
  ctx: VariantContext,
  sample: SampleContext,
  regionId?: string,
): ProfileDecision[] {
  return samplePeople(brandId, sample, regionId).map((person) => decideProfile(person, brandId, rules, ctx, sample));
}

/**
 * A draft rule as it would run once published: its unpaused variants active and
 * its entries approved. Guardrails still apply, so a breaking variant stays out.
 */
export function previewContext(rule: DecisionRule, ctx: VariantContext): VariantContext {
  const own = variantsOfRule(rule.id, ctx.variants);
  const entryIds = new Set(own.map((v) => v.entryId));
  return {
    ...ctx,
    rules: ctx.rules.map((r) => (r.id === rule.id ? { ...r, status: 'Published' } : r)),
    variants: ctx.variants.map((v) => (v.ruleId === rule.id && v.status === 'Draft' ? { ...v, status: 'Active' } : v)),
    entries: ctx.entries.map((e) => (entryIds.has(e.id) && e.state !== 'Archived' ? { ...e, state: 'Approved' } : e)),
  };
}

/** Where a next best action came from. */
export type ActionBasis = 'Sample people' | 'Rule only';

export interface NextBestAction {
  /** The persona id. */
  id: string;
  people: number;
  eligible: number;
  fallback: number;
  /** The variant most of this persona would receive. Empty when none would. */
  variantId: string;
  ruleId: string;
  basis: ActionBasis;
}

/**
 * SC-06. The personas that apply to a brand: those measured on it, and failing
 * that any persona of its business model, since a persona is defined once.
 */
export function personasForBrand(
  brandId: string,
  model: BusinessModel,
  profiles: readonly Pick<PersonaProfile, 'id' | 'businessModel' | 'behaviour'>[],
): string[] {
  const fits = profiles.filter((p) => model === 'mixed' || p.businessModel === model);
  const measured = fits.filter((p) => p.behaviour.some((b) => b.brandId === brandId));
  return (measured.length > 0 ? measured : fits).map((p) => p.id);
}

/** The variant with the largest share of a rule's traffic. */
function leadingArm(rule: DecisionRule, ctx: VariantContext): ArmAllocation | undefined {
  return [...servingAllocation(rule, ctx)].sort(
    (a, b) => b.visitors - a.visitors || a.variantId.localeCompare(b.variantId, DEFAULT_LOCALE),
  )[0];
}

/**
 * Scenario coverage: next best action per persona, read off the same decisions.
 * The seed puts personas on account contacts only, so a B2C persona has no sample
 * person. It reads from the rule that would decide instead, and says so.
 */
export function nextBestActions(
  brandId: string,
  decisions: readonly ProfileDecision[],
  relationships: readonly BrandRelationship[],
  personaIds: readonly string[],
  rules: readonly DecisionRule[],
  ctx: VariantContext,
): NextBestAction[] {
  const personaOf = new Map(
    relationships.filter((r) => r.brandId === brandId && r.personaId).map((r) => [r.individualId, r.personaId as string]),
  );
  const groups = new Map<string, ProfileDecision[]>();
  decisions.forEach((d) => {
    const persona = personaOf.get(d.personId);
    if (persona) groups.set(persona, [...(groups.get(persona) ?? []), d]);
  });
  return [...new Set([...groups.keys(), ...personaIds])]
    .map((id): NextBestAction => {
      const rows = groups.get(id) ?? [];
      if (rows.length === 0) {
        const rule = byPriority(rules).find((r) => !r.personaId || r.personaId === id);
        const arm = rule ? leadingArm(rule, ctx) : undefined;
        return { id, people: 0, eligible: 0, fallback: 0, variantId: arm?.variantId ?? '', ruleId: arm ? (rule as DecisionRule).id : '', basis: 'Rule only' };
      }
      const served = rows.filter((d) => d.outcome === 'Personalised');
      const tally = new Map<string, number>();
      served.forEach((d) => tally.set(d.variantId, (tally.get(d.variantId) ?? 0) + 1));
      const [top] = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], DEFAULT_LOCALE));
      return {
        id,
        people: rows.length,
        eligible: rows.filter((d) => d.eligible).length,
        fallback: rows.filter((d) => d.outcome === 'Fallback').length,
        variantId: top?.[0] ?? '',
        ruleId: served.find((d) => d.variantId === top?.[0])?.ruleId ?? '',
        basis: 'Sample people',
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* FR-9.1.03 Bandit test                                               */
/* ------------------------------------------------------------------ */

export const DEFAULT_MINIMUM_SHARE_PCT = 10;
export const DEFAULT_TRAFFIC_PER_STEP = 1000;
const MINIMUM_TRAFFIC = 100;

/** A rate with one success and one failure added, so an arm with no data is never zero. */
const smoothedRate = (arm: Pick<BanditArm, 'exposures' | 'conversions'>): number => (arm.conversions + 1) / (arm.exposures + 2);

const rateVariance = (arm: Pick<BanditArm, 'exposures' | 'conversions'>): number => {
  const rate = smoothedRate(arm);
  return (rate * (1 - rate)) / (arm.exposures + 2);
};

/**
 * How strongly each arm has earned traffic. The gap to the best arm is read in
 * standard errors, so thin data stays near even and a clear winner pulls away.
 */
export function performanceWeights(arms: readonly Pick<BanditArm, 'exposures' | 'conversions'>[]): number[] {
  if (arms.length === 0) return [];
  const best = arms.reduce((top, arm) => (smoothedRate(arm) > smoothedRate(top) ? arm : top), arms[0]);
  return arms.map((arm) => {
    const gap = smoothedRate(best) - smoothedRate(arm);
    return Math.exp(-gap / Math.sqrt(rateVariance(arm) + rateVariance(best)));
  });
}

/** The visitors each arm must keep, rounded up so a whole number can never fall short. */
const floorVisitors = (minimumSharePct: number, traffic: number): number => Math.ceil((traffic * minimumSharePct) / 100);

/** Null when every arm can hold the minimum share at once. */
export function floorProblem(minimumSharePct: number, armCount: number, traffic: number): string | null {
  if (!Number.isFinite(minimumSharePct) || minimumSharePct <= 0) return 'The minimum share must be above 0.0%.';
  if (floorVisitors(minimumSharePct, traffic) * armCount > traffic) {
    return `${plural(armCount, 'variant')} cannot each keep ${minimumSharePct.toFixed(1)}% of ${traffic} exposures.`;
  }
  return null;
}

/** Hands out whole visitors in weight order, with ties going to the earlier arm. */
function largestRemainder(total: number, weights: readonly number[]): number[] {
  const weightSum = weights.reduce((sum, w) => sum + w, 0);
  const exact = weights.map((w) => (weightSum > 0 ? (total * w) / weightSum : total / weights.length));
  const parts = exact.map(Math.floor);
  const order = exact
    .map((value, index) => ({ index, left: value - parts[index] }))
    .sort((a, b) => b.left - a.left || a.index - b.index);
  let spare = total - parts.reduce((sum, p) => sum + p, 0);
  for (const { index } of order) {
    if (spare <= 0) break;
    parts[index] += 1;
    spare -= 1;
  }
  return parts;
}

/**
 * FR-9.1.03. Pure and deterministic. Every arm first takes the minimum share in
 * whole visitors, then the rest follows performance, so the floor holds by
 * construction on what each variant actually receives. A floor the arms cannot
 * all hold is refused by `floorProblem` before it gets here, and splits evenly.
 */
export function banditAllocation(
  arms: readonly BanditArm[],
  minimumSharePct: number,
  traffic: number,
): ArmAllocation[] {
  if (arms.length === 0) return [];
  const kept = floorVisitors(minimumSharePct, traffic);
  const spare = traffic - kept * arms.length;
  const visitors =
    spare < 0
      ? largestRemainder(traffic, arms.map(() => 1))
      : largestRemainder(spare, performanceWeights(arms)).map((extra) => extra + kept);
  return arms.map((arm, index) => ({
    variantId: arm.variantId,
    visitors: visitors[index],
    sharePct: traffic > 0 ? (visitors[index] / traffic) * 100 : 0,
  }));
}

/** The acceptance check, on whole visitors so rounding a percentage cannot flatter it. */
export function floorHeld(allocations: readonly ArmAllocation[], minimumSharePct: number, traffic: number): boolean {
  return allocations.every((a) => a.visitors * 100 >= minimumSharePct * traffic);
}

export function runningTestOf<T extends Pick<BanditTest, 'ruleId' | 'status'>>(ruleId: string, tests: readonly T[]): T | undefined {
  return tests.find((t) => t.ruleId === ruleId && t.status === 'Running');
}

/** The arms in play now: live variants only, and a newly active one starts at zero. */
export function liveArms(test: Pick<BanditTest, 'arms'>, live: readonly Pick<Variant, 'id'>[]): BanditArm[] {
  return live.map((v) => test.arms.find((a) => a.variantId === v.id) ?? { variantId: v.id, exposures: 0, conversions: 0 });
}

/** Simulated conversions: the arm's own rate so far, nudged by a fixed hash. No clock, no randomness. */
function simulatedConversions(testId: string, step: number, arm: BanditArm, visitors: number): number {
  const nudge = 0.8 + 0.4 * stableFraction(`${testId}|${step}|${arm.variantId}`);
  return Math.min(visitors, Math.round(visitors * smoothedRate(arm) * nudge));
}

/** One simulated step. Paused arms keep their counts and take no traffic. */
export function stepBandit(
  test: BanditTest,
  live: readonly Pick<Variant, 'id'>[],
): Pick<BanditTest, 'arms' | 'history'> {
  const inPlay = liveArms(test, live);
  const allocations = banditAllocation(inPlay, test.minimumSharePct, test.trafficPerStep);
  const step = test.history.length + 1;
  const moved = inPlay.map((arm, index): BanditArm => ({
    variantId: arm.variantId,
    exposures: arm.exposures + allocations[index].visitors,
    conversions: arm.conversions + simulatedConversions(test.id, step, arm, allocations[index].visitors),
  }));
  const resting = test.arms.filter((a) => !moved.some((m) => m.variantId === a.variantId));
  return {
    arms: [...moved, ...resting],
    history: [...test.history, { step, minimumSharePct: test.minimumSharePct, allocations }],
  };
}

/** Why the test cannot step, or null. */
export function stepBlock(test: BanditTest, ctx: VariantContext): string | null {
  if (test.status !== 'Running') return 'This test has ended.';
  const rule = ctx.rules.find((r) => r.id === test.ruleId);
  if (rule?.status !== 'Published') return 'The rule is not published, so no traffic reaches this test.';
  const live = servableVariants(test.ruleId, ctx);
  if (live.length < 2) return 'A test needs two active variants to share traffic.';
  return floorProblem(test.minimumSharePct, live.length, test.trafficPerStep);
}

export interface BanditDraft {
  ruleId: string;
  minimumSharePct: string;
  trafficPerStep: string;
}

export const emptyBanditDraft = (): BanditDraft => ({
  ruleId: '',
  minimumSharePct: String(DEFAULT_MINIMUM_SHARE_PCT),
  trafficPerStep: String(DEFAULT_TRAFFIC_PER_STEP),
});

/** FR-9.1.03. A share cannot be saved unless every live variant can hold it. */
export function validateMinimumShare(text: string, armCount: number, traffic: number): string | undefined {
  const value = Number(text);
  if (text.trim() === '' || !Number.isFinite(value)) return 'Enter a percentage.';
  if (Math.abs(value * 10 - Math.round(value * 10)) > 1e-9) return 'Use one decimal place at most.';
  return floorProblem(value, armCount, traffic) ?? undefined;
}

export function validateBanditDraft(draft: BanditDraft, ctx: VariantContext): PersonalizationErrors {
  const errors: PersonalizationErrors = {};
  const rule = ctx.rules.find((r) => r.id === draft.ruleId);
  const traffic = Number(draft.trafficPerStep);
  const live = rule ? servableVariants(rule.id, ctx) : [];
  if (!rule) errors.ruleId = 'Choose a decision rule.';
  else if (rule.status !== 'Published') errors.ruleId = 'Only a published rule receives traffic.';
  else if (runningTestOf(rule.id, ctx.tests)) errors.ruleId = 'This rule already has a running test.';
  else if (live.length < 2) errors.ruleId = 'This rule needs two active variants.';
  else if (!live.some((v) => v.id === rule.controlVariantId)) errors.ruleId = 'Lift needs an active control. Choose one on the rule.';
  if (!Number.isInteger(traffic) || traffic < MINIMUM_TRAFFIC) errors.trafficPerStep = `Enter a whole number from ${MINIMUM_TRAFFIC}.`;
  else errors.minimumSharePct = validateMinimumShare(draft.minimumSharePct, Math.max(live.length, 1), traffic);
  return errors;
}

/** SC-07. B2B rolls up to the account; everything else counts people. */
export const liftUnit = (model: BusinessModel): MeasureUnit => (model === 'B2B' ? 'account' : 'individual');

export function banditFromDraft(
  draft: BanditDraft,
  rule: Pick<DecisionRule, 'id' | 'name' | 'brandId'>,
  live: readonly Pick<Variant, 'id'>[],
  model: BusinessModel,
): Omit<BanditTest, 'id'> {
  return {
    name: `${rule.name}: bandit`,
    ruleId: rule.id,
    brandId: rule.brandId,
    status: 'Running',
    minimumSharePct: Number(draft.minimumSharePct),
    trafficPerStep: Number(draft.trafficPerStep),
    unit: liftUnit(model),
    arms: live.map((v) => ({ variantId: v.id, exposures: 0, conversions: 0 })),
    history: [],
  };
}

/* ------------------------------------------------------------------ */
/* FR-9.1.04 Lift report                                               */
/* ------------------------------------------------------------------ */

/** FR-9.1.04. Below this a rate is noise, so no lift shows. */
export const MINIMUM_EXPOSURES = 500;

/** SC-13. One measure and one version for every brand on the comparison. */
export const LIFT_MEASURE = {
  name: 'Variant conversion rate',
  version: 1,
  definition: 'Conversions divided by exposures for one variant, compared with the control of the same test.',
  formula: 'COUNT(conversions) / COUNT(exposures)',
} as const;

export interface LiftRow {
  /** The variant id. */
  id: string;
  testId: string;
  isControl: boolean;
  exposures: number;
  conversions: number;
  ratePct: number | null;
  /** Null whenever no lift may be shown. */
  result: TestResult | null;
  note: string;
}

/** FR-9.1.04. A lift needs enough exposures on both sides of the comparison. */
export function liftAgainstControl(
  arm: Pick<BanditArm, 'exposures' | 'conversions'>,
  control: Pick<BanditArm, 'exposures' | 'conversions'> | undefined,
  minimum: number = MINIMUM_EXPOSURES,
): { result: TestResult | null; note: string } {
  if (arm.exposures < minimum) return { result: null, note: `Needs ${minimum} exposures, has ${arm.exposures}.` };
  if (!control) return { result: null, note: 'This test has no control arm.' };
  if (control.exposures < minimum) return { result: null, note: `Control needs ${minimum} exposures, has ${control.exposures}.` };
  const result = testResult({
    control: { exposed: control.exposures, conversions: control.conversions },
    treatment: { exposed: arm.exposures, conversions: arm.conversions },
  });
  return result ? { result, note: '' } : { result: null, note: 'The control has no conversions yet.' };
}

export function liftRows(test: BanditTest, rule: Pick<DecisionRule, 'controlVariantId'> | undefined): LiftRow[] {
  const control = test.arms.find((a) => a.variantId === rule?.controlVariantId);
  return test.arms.map((arm): LiftRow => {
    const isControl = arm.variantId === control?.variantId;
    const lift = isControl ? { result: null, note: 'Control' } : liftAgainstControl(arm, control);
    return {
      id: arm.variantId,
      testId: test.id,
      isControl,
      exposures: arm.exposures,
      conversions: arm.conversions,
      ratePct: arm.exposures > 0 ? (arm.conversions / arm.exposures) * 100 : null,
      ...lift,
    };
  });
}

export interface BrandLiftRow {
  /** The brand id. */
  id: string;
  measure: string;
  version: number;
  unit: MeasureUnit;
  tests: number;
  exposures: number;
  conversions: number;
  ratePct: number | null;
  /** The highest significant lift, or null when no test has shown one. */
  bestLiftPct: number | null;
}

/** SC-13. Brands side by side on one measure version. */
export function brandLiftComparison(
  brandIds: readonly string[],
  tests: readonly BanditTest[],
  rules: readonly DecisionRule[],
  modelOf: (brandId: string) => BusinessModel,
): BrandLiftRow[] {
  return brandIds.flatMap((brandId): BrandLiftRow[] => {
    const own = tests.filter((t) => t.brandId === brandId);
    if (own.length === 0) return [];
    const arms = own.flatMap((t) => t.arms);
    const exposures = arms.reduce((sum, a) => sum + a.exposures, 0);
    const conversions = arms.reduce((sum, a) => sum + a.conversions, 0);
    const lifts = own
      .flatMap((t) => liftRows(t, rules.find((r) => r.id === t.ruleId)))
      .flatMap((row) => (row.result?.significant ? [row.result.liftPct] : []));
    return [{
      id: brandId,
      measure: LIFT_MEASURE.name,
      version: LIFT_MEASURE.version,
      unit: liftUnit(modelOf(brandId)),
      tests: own.length,
      exposures,
      conversions,
      ratePct: exposures > 0 ? (conversions / exposures) * 100 : null,
      bestLiftPct: lifts.length > 0 ? Math.max(...lifts) : null,
    }];
  });
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

export function personalizationTiles(input: {
  rules: readonly DecisionRule[];
  variants: readonly Variant[];
  tests: readonly BanditTest[];
  ctx: VariantContext;
  people: number;
  eligible: number;
  /** SC-07. The unit lift is counted in for this scope. */
  units: readonly MeasureUnit[];
}): GovernedTileView[] {
  const { rules, variants, tests, ctx, people, eligible, units } = input;
  const shared = {
    trend: null,
    confidence: 'Modelled',
    periodLabel: `Test to date, ${fmtDateShort(TODAY)}`,
    lastRefreshAt: DEMO_NOW_ISO,
    sourceLabel: 'Seeded and simulated',
    stale: false,
  } as const;
  const published = rules.filter((r) => r.status === 'Published').length;
  const blocked = variants.filter((v) => variantHits(v, ctx).length > 0).length;
  const lifts = tests
    .flatMap((t) => liftRows(t, rules.find((r) => r.id === t.ruleId)))
    .flatMap((row) => (row.result?.significant ? [row.result.liftPct] : []));
  const best = lifts.length > 0 ? Math.max(...lifts) : null;
  /* PZN-002: none of these measures has a Scorecard target, so a tile shows no pill rather than "No target". */
  const tiles: GovernedTileView[] = [
    {
      ...shared,
      name: 'Published rules',
      definition: 'Decision rules in this scope that passed the publish check.',
      unitLabel: `of ${plural(rules.length, 'rule')}`,
      valueText: String(published),
      status: rules.length === 0 ? 'No data yet' : 'No target',
    },
    {
      ...shared,
      name: 'Variants blocked',
      definition: 'Variants whose content breaks a brand rule, so they cannot be published or activated.',
      unitLabel: `of ${plural(variants.length, 'variant')}`,
      valueText: String(blocked),
      status: blocked > 0 ? 'Off track' : 'On track',
    },
    {
      ...shared,
      confidence: best === null ? 'Modelled' : 'Tested',
      name: 'Best significant lift',
      definition: 'The highest lift over the control that clears the minimum exposures and the significance test.',
      formula: LIFT_MEASURE.formula,
      version: LIFT_MEASURE.version,
      unitLabel: units.length > 0 ? `per ${units.join(' or ')}` : 'per individual',
      valueText: best === null ? 'No figure' : `${best >= 0 ? '+' : ''}${best.toFixed(1)}%`,
      status: best === null ? 'No data yet' : 'No target',
    },
    {
      ...shared,
      name: 'Eligible profiles',
      definition: 'Sample people with valid consent on at least one channel. Everyone else gets the fallback.',
      unitLabel: `${eligible} of ${people}, per individual`,
      valueText: people === 0 ? 'No figure' : `${((eligible / people) * 100).toFixed(1)}%`,
      status: people === 0 ? 'No data yet' : 'No target',
    },
  ];
  return tiles.map((tile) => (tile.status === 'No target' ? { ...tile, hideStatus: true } : tile));
}

/* ------------------------------------------------------------------ */
/* Integration                                                         */
/* ------------------------------------------------------------------ */

const PLACEMENT = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Simulated: no decision service exists, so this names what a page would call. */
export const decisionEndpoint = (placementId: string): string => `/decide/v1/placements/${placementId}`;

export function validatePlacement(
  value: string,
  rule: Pick<DecisionRule, 'id' | 'brandId'>,
  rules: readonly Pick<DecisionRule, 'id' | 'brandId' | 'name' | 'placementId'>[],
): string | undefined {
  const text = value.trim();
  if (!text) return 'Enter a placement id.';
  if (!PLACEMENT.test(text)) return 'Use lower case letters, numbers and hyphens.';
  const taken = rules.find((r) => r.id !== rule.id && r.brandId === rule.brandId && r.placementId === text);
  return taken ? `${taken.name} already uses this placement.` : undefined;
}

/** What the page would receive. It carries content only, never anything about the person. */
export function decisionPayload(rule: DecisionRule, ctx: VariantContext): string {
  const allocation = servingAllocation(rule, ctx);
  return JSON.stringify(
    {
      placement: rule.placementId,
      rule: rule.id,
      fallback: rule.fallbackVariantId,
      variants: allocation.map((a) => {
        const variant = ctx.variants.find((v) => v.id === a.variantId);
        return { id: a.variantId, entry: variant?.entryId ?? '', share: Number(a.sharePct.toFixed(1)) };
      }),
    },
    null,
    2,
  );
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const VARIANT_NAMES: Record<Surface, readonly [string, string, string]> = {
  'Account page': ['Standard account page', 'Buying committee view', 'Proof led view'],
  'Gated content': ['Open resource', 'Gated guide', 'Gated benchmark'],
  'Loyalty page': ['Standard loyalty page', 'Member rewards view', 'Points reminder view'],
  'Refill reminder': ['Standard reminder', 'Refill pack reminder', 'Multi-buy reminder'],
  'Product recommendation': ['Best seller', 'Recently viewed', 'Bundle pick'],
  Offer: ['Standard offer', 'Loyalty offer', 'Renewal offer'],
};

const CONDITIONS: Record<Surface, string> = {
  'Account page': "relationship = 'account-contact' AND lifecycle_stage IN ('MQL', 'SQL', 'Customer')",
  'Gated content': "lifecycle_stage IN ('Lead', 'MQL', 'SQL')",
  /* PZN-001: consumer rules on the shopper profile fields: Gold and Silver loyalty members,
     and buyers due a refill (25 to 40 days since their last purchase). A consumer's
     relationship kind in the data is 'customer'. */
  'Loyalty page': "relationship = 'customer' AND loyalty_tier IN ('Gold', 'Silver')",
  'Refill reminder': "relationship = 'customer' AND last_purchase_days BETWEEN 25 AND 40",
  'Product recommendation': "lifecycle_stage IN ('Customer', 'Advocate')",
  Offer: "relationship = 'subscriber' OR lifecycle_stage IN ('Subscriber', 'Customer')",
};

/** The audience condition a surface's seeded rule carries (PZN-001: the consumer ones on Meridian). */
export const conditionForSurface = (surface: Surface): string => CONDITIONS[surface];

const padded = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** The persona most of this brand's people hold. */
function leadPersonaId(brandId: string, relationships: readonly BrandRelationship[]): string {
  const tally = new Map<string, number>();
  relationships
    .filter((r) => r.brandId === brandId && r.personaId)
    .forEach((r) => tally.set(r.personaId as string, (tally.get(r.personaId as string) ?? 0) + 1));
  const [top] = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], DEFAULT_LOCALE));
  return top?.[0] ?? '';
}

function seedOffer(surface: Surface, options: readonly OfferOption[]): string[] {
  const isContent = (o: OfferOption): boolean => o.value.startsWith(CONTENT_OFFER_PREFIX);
  const wantsContent = surface === 'Account page' || surface === 'Gated content';
  const found = options.find((o) => isContent(o) === wantsContent) ?? options[0];
  return found ? [found.value] : [];
}

/** Counts are seeded, then the first steps run through `stepBandit`, so history cannot disagree with it. */
function seedTest(thin: boolean, id: string, rule: DecisionRule, live: readonly Variant[], model: BusinessModel): BanditTest {
  const rate = 0.03 + 0.02 * stableFraction(`${rule.id}|rate`);
  const relative = [1, 1.45 + 0.2 * stableFraction(`${rule.id}|strong`), thin ? 0.7 : 0.95];
  /* The thin arm clears the 10.0% floor from the start and stays under the minimum
     exposures after its one step, so one more simulated step reveals its lift. */
  const exposures = thin ? [1700, 1500, 360] : [3200, 2800, 2400];
  const start: BanditTest = {
    id,
    name: `${rule.name}: bandit`,
    ruleId: rule.id,
    brandId: rule.brandId,
    status: 'Running',
    minimumSharePct: DEFAULT_MINIMUM_SHARE_PCT,
    trafficPerStep: DEFAULT_TRAFFIC_PER_STEP,
    unit: liftUnit(model),
    arms: live.map((v, i) => ({
      variantId: v.id,
      exposures: exposures[i],
      conversions: Math.round(exposures[i] * rate * relative[i]),
    })),
    history: [],
  };
  return Array.from({ length: thin ? 1 : 3 }).reduce<BanditTest>((test) => ({ ...test, ...stepBandit(test, live) }), start);
}

/** A live brand both operators hold, else the manager's, else the content owner's, else any. */
export function showcaseBrandId(
  liveBrandIds: readonly string[],
  managerBrandIds: readonly string[],
  ownerBrandIds: readonly string[],
): string | undefined {
  return (
    liveBrandIds.find((id) => managerBrandIds.includes(id) && ownerBrandIds.includes(id)) ??
    liveBrandIds.find((id) => managerBrandIds.includes(id)) ??
    liveBrandIds.find((id) => ownerBrandIds.includes(id)) ??
    liveBrandIds[0]
  );
}

function buildSeed(pack: DemoPackId): PersonalizationSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const { entries } = getChannelCreativeSeed(pack);
  const { relationships } = getCustomerDataSeed(pack);
  const guardrails = getBrandMarketSeed(pack).rules;
  const ownerOf = (role: AppRole): string => db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
  const heldBy = (role: AppRole): string[] => db.stakeholders.find((s) => s.role === role)?.brandIds ?? [];
  const manager = ownerOf(PERSONALIZATION_MANAGER_ROLE);
  const contentOwner = ownerOf(CONTENT_OWNER_ROLE);

  const rules: DecisionRule[] = [];
  const variants: Variant[] = [];
  const tests: BanditTest[] = [];

  const usable = (brandId: string) => entries.filter((e) => e.brandId === brandId && e.state !== 'Archived');
  const showcase = showcaseBrandId(
    db.brands.filter((b) => usable(b.id).some(isDeliverable)).map((b) => b.id),
    heldBy(PERSONALIZATION_MANAGER_ROLE),
    heldBy(CONTENT_OWNER_ROLE),
  );

  const addRule = (fields: Omit<DecisionRule, 'id' | 'ownerStakeholderId' | 'publishedOn'>): DecisionRule => {
    const rule: DecisionRule = {
      ...fields,
      id: padded('PRL', rules.length + 1),
      ownerStakeholderId: manager,
      publishedOn: fields.status === 'Published' ? TODAY : '',
    };
    rules.push(rule);
    return rule;
  };
  const addVariant = (rule: DecisionRule, name: string, entryId: string, status: VariantStatus, overrides: Record<string, string>): Variant => {
    const variant: Variant = {
      id: padded('PVR', variants.length + 1),
      ruleId: rule.id,
      name,
      entryId,
      status,
      overrides,
      ownerStakeholderId: contentOwner,
    };
    variants.push(variant);
    return variant;
  };

  for (const brand of db.brands) {
    const pool = usable(brand.id);
    if (pool.length === 0) continue;
    const ready = pool.filter(isDeliverable);
    const live = ready.length > 0;
    const entriesFor = live ? ready : pool;
    const isShowcase = brand.id === showcase;
    const model = businessModelOf(brand.id, edb);
    const surfaces = surfacesFor(model, pack);
    const options = offerOptions(brand.id, edb, entries);
    /* Account surfaces target contacts, so a mixed brand must not pair them with
       its consumer persona. Fall back to everyone for a brand with no contacts. */
    const contacts = B2B_SURFACES.includes(surfaces[0]) ? relationships.filter((r) => r.kind === 'account-contact') : [];
    const personaId = leadPersonaId(brand.id, contacts) || leadPersonaId(brand.id, relationships);
    const persona = db.customerPersonas.find((p) => p.id === personaId);

    const plan = [
      { surface: surfaces[0], personaId, count: 3, activeCount: 3 },
      { surface: surfaces[surfaces.length - 1], personaId: '', count: 2, activeCount: isShowcase ? 1 : 2 },
    ];
    plan.forEach((step, ruleIndex) => {
      const named = step.personaId && persona ? ` for ${persona.name}` : '';
      const rule = addRule({
        name: `${brand.name} ${step.surface.toLowerCase()}${named}`,
        brandId: brand.id,
        regionId: '',
        surface: step.surface,
        condition: CONDITIONS[step.surface],
        offerIds: seedOffer(step.surface, options),
        priority: ruleIndex + 1,
        status: live ? 'Published' : 'Draft',
        fallbackVariantId: '',
        controlVariantId: '',
        personaId: step.personaId,
        placementId: live ? `${slug(step.surface)}-${ruleIndex === 0 ? 'hero' : 'slot'}` : '',
      });
      const own = VARIANT_NAMES[step.surface].slice(0, step.count).map((name, index) => {
        const status: VariantStatus = !live ? 'Draft' : index < step.activeCount ? 'Active' : 'Paused';
        const overrides = index === 0 ? {} : { summary: `${name} for ${persona?.name ?? brand.name}.` };
        return addVariant(rule, name, entriesFor[(index + ruleIndex) % entriesFor.length].id, status, overrides);
      });
      /* The default experience is both the baseline and what anyone unmatched sees. */
      rule.fallbackVariantId = own[0].id;
      rule.controlVariantId = own[0].id;
      if (live && ruleIndex === 0) tests.push(seedTest(isShowcase, padded('BDT', tests.length + 1), rule, own, model));

      if (isShowcase && ruleIndex === 0) {
        const banned = guardrails.find((g) => g.type === 'Prohibited claim' && g.brandId === '')?.wording ?? '';
        addVariant(rule, 'Headline claim test', entriesFor[0].id, 'Draft', { summary: `${brand.name} delivers ${banned} for every customer.` });
      }
    });

    if (isShowcase) {
      const surface = surfaces[surfaces.length - 1];
      const rule = addRule({
        name: `${brand.name} regional ${surface.toLowerCase()}`,
        brandId: brand.id,
        regionId: '',
        surface,
        condition: `region = '${db.regions[0]?.name ?? ''}'`,
        offerIds: seedOffer(surface, options),
        priority: plan.length + 1,
        status: 'Draft',
        fallbackVariantId: '',
        controlVariantId: '',
        personaId: '',
        placementId: '',
      });
      const own = VARIANT_NAMES[surface].slice(1).map((name, index) =>
        addVariant(rule, name, entriesFor[index % entriesFor.length].id, 'Active', { summary: `${name} for ${db.regions[0]?.name ?? brand.name}.` }),
      );
      rule.controlVariantId = own[0].id;
    }
  }
  return { rules, variants, tests };
}

const cache = new Map<DemoPackId, PersonalizationSeed>();

export function getPersonalizationSeed(pack: DemoPackId = activeDemoPackId()): PersonalizationSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = buildSeed(pack);
  cache.set(pack, built);
  return built;
}

/** Every foreign key the seed holds. Empty means healthy. */
export function assertPersonalizationLinks(
  seed: PersonalizationSeed,
  db: Pick<SeedDB, 'brands' | 'stakeholders' | 'customerPersonas'>,
  edb: Pick<EnterpriseDB, 'offers'>,
  entries: readonly Pick<ContentEntry, 'id' | 'brandId'>[],
): string[] {
  const problems: string[] = [];
  const has = (rows: readonly { id: string }[], id: string): boolean => rows.some((row) => row.id === id);
  for (const rule of seed.rules) {
    if (!has(db.brands, rule.brandId)) problems.push(`${rule.id} -> brand`);
    if (!has(db.stakeholders, rule.ownerStakeholderId)) problems.push(`${rule.id} -> owner`);
    if (rule.personaId && !has(db.customerPersonas, rule.personaId)) problems.push(`${rule.id} -> persona`);
    if (rule.fallbackVariantId && !has(seed.variants, rule.fallbackVariantId)) problems.push(`${rule.id} -> fallback`);
    if (rule.controlVariantId && !has(seed.variants, rule.controlVariantId)) problems.push(`${rule.id} -> control`);
    for (const offerId of rule.offerIds) {
      const known = has(edb.offers, offerId) || entries.some((e) => contentOfferId(e.id) === offerId);
      if (!known) problems.push(`${rule.id} -> offer ${offerId}`);
    }
  }
  for (const variant of seed.variants) {
    const rule = seed.rules.find((r) => r.id === variant.ruleId);
    const entry = entries.find((e) => e.id === variant.entryId);
    if (!rule) problems.push(`${variant.id} -> rule`);
    if (!entry) problems.push(`${variant.id} -> entry`);
    if (rule && entry && rule.brandId !== entry.brandId) problems.push(`${variant.id} -> entry of another brand`);
    if (!has(db.stakeholders, variant.ownerStakeholderId)) problems.push(`${variant.id} -> owner`);
  }
  for (const test of seed.tests) {
    if (!has(seed.rules, test.ruleId)) problems.push(`${test.id} -> rule`);
    for (const arm of test.arms) if (!has(seed.variants, arm.variantId)) problems.push(`${test.id} -> ${arm.variantId}`);
  }
  return problems;
}
