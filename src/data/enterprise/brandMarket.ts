/**
 * The market and brand layer's shared records: sources (M3.1), target segments
 * and positioning (M3.2), persona profiles (M3.3), brand cards (M4.1), and
 * claims and guardrail rules (M4.2).
 *
 * These five modules point at each other: a brand card names a target segment
 * and a positioning, a positioning needs proof, a target links to personas, and
 * a claim carries an owner scope that decides who can override it. One seed here
 * keeps those links real on every pack. Each module's own file adds its rules
 * and any records nothing else reads.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - a positioning with no proof, which cannot be approved (FR-3.2.04)
 *   - a brand card with no target segment or owner (FR-4.1.02)
 *   - an expired claim that no asset form may offer (FR-4.2.02)
 *   - an enterprise claim that a brand may not override (SC-05)
 *   - a source past its refresh cycle, which shows stale (FR-3.1.04)
 *   - a figure with no source, which the log flags (FR-3.1.04)
 *   - a persona shared by two brands, with separate behaviour for each (SC-06)
 */

import { getPackDB } from '@/data/seed';
import { DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import { demoDate } from '@/lib/demoClock';
import type { SeedDB } from '@/data/types';
import { DEMO_PACKS, activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { claimLibrary as cpgClaimLibrary, ruleConditions as cpgRuleConditions } from '@/data/seed/packs/cpg/claims';
import {
  BRAND_CARDS as CPG_BRAND_CARDS,
  CORPORATE_ENDORSEMENT as CPG_CORPORATE_ENDORSEMENT,
  NEWEST_BRAND as CPG_NEWEST_BRAND,
  SEGMENT_BRAND as CPG_SEGMENT_BRAND,
  SEGMENT_OWNERS as CPG_SEGMENT_OWNERS,
} from '@/data/seed/packs/cpg/brandArchitecture';
import { getAccountsSeed } from './accounts';
import { businessModelOf, getEnterpriseDB } from './index';
import { getResearchSeed } from './research';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, ModelApplicability } from './types';

/** Fixed so a module can read another module's live records. */
export const BRAND_COLLECTIONS = {
  sources: 'market.sources',
  targetSegments: 'stp.segments',
  positionings: 'stp.positionings',
  personas: 'personas.profiles',
  brandCards: 'brandarch.cards',
  claims: 'guardrails.claims',
  rules: 'guardrails.rules',
} as const;

export type SourceConfidence = 'High' | 'Medium' | 'Low';

/** FR-3.1.04. Every figure in the market module points at one of these. */
export interface SourceEntry {
  id: string;
  name: string;
  kind: 'Syndicated' | 'Analyst' | 'Internal' | 'Listening' | 'Finance';
  ownerStakeholderId: string;
  /** ISO date of the data. */
  date: string;
  confidence: SourceConfidence;
  refreshCycleDays: number;
}

/** A source older than its refresh cycle on the demo clock. */
export function isStale(
  source: Pick<SourceEntry, 'date' | 'refreshCycleDays'>,
  today: string = TODAY,
): boolean {
  const age = (Date.parse(today) - Date.parse(source.date)) / 86_400_000;
  return age > source.refreshCycleDays;
}

export const SEGMENT_CRITERIA = ['size', 'growth', 'margin', 'competition', 'fit'] as const;
export type SegmentCriterion = (typeof SEGMENT_CRITERIA)[number];

/** M3.2. A scored segment. `segmentId` is the seed Segment it extends. */
export interface TargetSegment {
  id: string;
  segmentId: string;
  name: string;
  /** Empty means shared across every brand. */
  brandIds: string[];
  /** B2B segments are firmographic; B2C are demographic or need-based. */
  applies: ModelApplicability;
  rule: string;
  /** Each criterion 0 to 10; a higher value is always better. */
  scores: Record<SegmentCriterion, number>;
  personaIds: string[];
  isTarget: boolean;
  /**
   * CRE-015. The brands whose personas this segment holds, where a pack names them. Pickers
   * that offer a brand's segments (test setup, positioning) read this before `brandIds`.
   */
  ownerBrandIds?: string[];
}

export type ProofKind = 'insight' | 'concept-test';

export interface ProofLink {
  kind: ProofKind;
  /** An M2.1 insight id, or a concept test id. */
  id: string;
}

export type ApprovalState = 'Draft' | 'In review' | 'Approved';

/** M3.2. Four fields read as one sentence. Positioning is set per product. */
export interface Positioning {
  id: string;
  brandId: string;
  productId?: string;
  targetSegmentId: string;
  target: string;
  category: string;
  benefit: string;
  proof: string;
  proofLinks: ProofLink[];
  status: ApprovalState;
}

/** SC-06. B2B and B2C role types. */
export const PERSONA_ROLE_TYPES = {
  B2B: ['Buyer', 'Champion', 'Technical evaluator', 'End user'],
  B2C: ['Shopper', 'Household member', 'Subscriber'],
} as const;

export type PersonaRoleType =
  | (typeof PERSONA_ROLE_TYPES.B2B)[number]
  | (typeof PERSONA_ROLE_TYPES.B2C)[number];

/** Behaviour is measured separately for each brand (SC-06). */
export interface PersonaBrandBehaviour {
  brandId: string;
  /** Weekly engagement rate, percent, oldest first. */
  engagementTrend: number[];
  /** ISO date */
  measuredOn: string;
}

/** M3.3. Extends a seed CustomerPersona; `id` is the persona id. */
export interface PersonaProfile {
  id: string;
  businessModel: 'B2B' | 'B2C';
  roleType: PersonaRoleType;
  ownerStakeholderId: string;
  behaviour: PersonaBrandBehaviour[];
}

export type BrandCardStatus = 'Draft' | 'Approved' | 'Retired';

/** M4.1. `id` is `BCD-<brand id>`. */
export interface BrandCard {
  id: string;
  brandId: string;
  /** The job this brand does in the portfolio. */
  job: string;
  /** Empty until chosen; a card cannot be approved without it. */
  targetSegmentId: string;
  endorsementRule: string;
  positioningId?: string;
  /** Empty until assigned; a card cannot be approved without it. */
  ownerStakeholderId: string;
  status: BrandCardStatus;
}

/** SC-05. Who owns an object, and so who may change it. */
export type OwnerScope = 'Enterprise' | 'Business unit' | 'Brand' | 'Product';

/**
 * 'In review' is a claim Legal has not yet substantiated; 'Under review' is an approved
 * claim taken out of use while something it depends on is looked into. Neither can be picked.
 */
export type ClaimStatus = 'Approved' | 'Expired' | 'Withdrawn' | 'In review' | 'Under review';

export interface Claim {
  id: string;
  wording: string;
  /** Empty for a corporate claim visible to every brand. */
  brandId: string;
  ownerScope: OwnerScope;
  /** SC-05: whether a brand may override this claim. */
  overrideAllowed: boolean;
  status: ClaimStatus;
  /** In-app path to the proof. */
  proofLink: string;
  /** Region ids where the claim is valid. */
  markets: string[];
  /** ISO date */
  expiresOn: string;
  personaIds: string[];
  /** The claim's id in the company's own claims register, e.g. CL-2026-012. */
  sourceRef?: string;
  /** 'Under review' only: the incident the claim is under review for. */
  reviewIncidentId?: string;
}

export type GuardrailType = 'Allowed claim' | 'Prohibited claim' | 'Usage rule';

/** M4.2. Assets reference these by id. */
export interface GuardrailRule {
  id: string;
  /** Empty for a corporate rule shared by every brand. */
  brandId: string;
  type: GuardrailType;
  wording: string;
  condition: string;
  /** The approved claim that proves an Allowed claim rule. */
  claimId?: string;
  /** GRD-015. Asked for, and once Claims Counsel approves, retired. A retired rule stays listed. */
  retirement?: RuleRetirement;
}

/** GRD-015. Who asked to retire a rule and why; approved once Claims Counsel signs. */
export interface RuleRetirement {
  requestedByStakeholderId: string;
  /** ISO timestamp */
  requestedAt: string;
  reason: string;
  approvedByStakeholderId?: string;
  /** ISO timestamp. Set means retired. */
  approvedAt?: string;
}

/** FR-4.2.02. An expired or withdrawn claim cannot be picked. */
export function isSelectableClaim(claim: Pick<Claim, 'status' | 'expiresOn'>, today: string = TODAY): boolean {
  return claim.status === 'Approved' && claim.expiresOn >= today;
}

/** SC-05. Blocked unless the owner allows it or the actor owns the claim. */
export function canOverrideClaim(
  claim: Pick<Claim, 'ownerScope' | 'overrideAllowed' | 'brandId'>,
  actingBrandId: string,
): boolean {
  if (claim.ownerScope === 'Brand' && claim.brandId === actingBrandId) return true;
  return claim.overrideAllowed;
}

export interface BrandMarketSeed {
  sources: SourceEntry[];
  targetSegments: TargetSegment[];
  positionings: Positioning[];
  personas: PersonaProfile[];
  brandCards: BrandCard[];
  claims: Claim[];
  rules: GuardrailRule[];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const idOf = (prefix: string, n: number): string => `${prefix}-${String(n).padStart(3, '0')}`;

function isoDaysAgo(days: number): string {
  return new Date(DEMO_NOW_MS - days * 86_400_000).toISOString().slice(0, 10);
}

function ownerFor(db: SeedDB, role: string): string {
  return db.stakeholders.find((s) => s.role === role)?.id ?? db.stakeholders[0].id;
}

function buildSources(db: SeedDB, pack: DemoPackId): SourceEntry[] {
  const analyst = ownerFor(db, 'Campaign Manager');
  const finance = ownerFor(db, 'Executive');
  const fresh = (n: number): string => isoDaysAgo(n);
  return [
    { id: 'SRC-001', name: 'Category sizing study', kind: 'Syndicated', ownerStakeholderId: analyst, date: fresh(40), confidence: 'High', refreshCycleDays: 180 },
    { id: 'SRC-002', name: 'Analyst market forecast', kind: 'Analyst', ownerStakeholderId: analyst, date: fresh(70), confidence: 'Medium', refreshCycleDays: 120 },
    { id: 'SRC-003', name: 'Share of voice tracker', kind: 'Syndicated', ownerStakeholderId: analyst, date: fresh(12), confidence: 'High', refreshCycleDays: 30 },
    /* Past its cycle, so the stale badge has a case on first load. */
    { id: 'SRC-004', name: 'Consumer attitudes panel', kind: 'Syndicated', ownerStakeholderId: analyst, date: fresh(210), confidence: 'Medium', refreshCycleDays: 90 },
    { id: 'SRC-005', name: 'Finance revenue actuals', kind: 'Finance', ownerStakeholderId: finance, date: fresh(9), confidence: 'High', refreshCycleDays: 31 },
    /* MKT-004: a company selling through retailers estimates from store audits, not a sales force. */
    { id: 'SRC-006', name: DEMO_PACKS[pack].attributionWording ? 'Retail audit estimate' : 'Field sales estimate', kind: 'Internal', ownerStakeholderId: analyst, date: fresh(25), confidence: 'Low', refreshCycleDays: 60 },
  ];
}

function appliesOf(brandIds: string[], edb: EnterpriseDB): ModelApplicability {
  const models = new Set<BusinessModel>(brandIds.map((id) => businessModelOf(id, edb)));
  if (models.size === 1 && models.has('B2B')) return 'B2B';
  if (models.size === 1 && models.has('B2C')) return 'B2C';
  return 'both';
}

function buildTargetSegments(db: SeedDB, edb: EnterpriseDB): TargetSegment[] {
  const score = (key: string): number => 2 + Math.round(stableFraction(key) * 8);
  const nameMatch = (name: string) =>
    [...db.brands].sort((a, b) => b.name.length - a.name.length).find((brand) => name.includes(brand.name));
  /* MKT-003. A segment that is the whole of an audience named for a brand ("Silk Hair
     shoppers" holds only "Salon-quality hair shoppers") belongs to that brand too. */
  const audienceMatch = (segmentId: string) => {
    const audience = db.audiences.find((a) => a.segmentIds.length === 1 && a.segmentIds[0] === segmentId);
    return audience ? nameMatch(audience.name) : undefined;
  };
  const picked = db.segments.slice(0, 8);
  const byAudience = new Set(
    picked.flatMap((s) => (nameMatch(s.name) ? [] : (audienceMatch(s.id)?.id ?? []))),
  );
  return picked.map((segment, index) => {
    const id = idOf('TSG', index + 1);
    /* A segment named for a brand belongs to it, or a positioning would aim one
       brand's product at another brand's customers. Longest name first, so
       "Verdanta Terra" wins over "Verdanta". */
    const named = nameMatch(segment.name) ?? audienceMatch(segment.id);
    /* A target not named for a brand is shared, which also gives every brand a
       target it can pick. Tying it to a brand by position would aim, say, a
       utility-scale product at roof-owning households. A brand whose own segment
       is known through its audience is not handed a second one by position. */
    const rotated = index < 3 || index % 3 === 2
      ? []
      : [db.brands[(index + 1) % db.brands.length].id].filter((brandId) => !byAudience.has(brandId));
    const brandIds = named ? [named.id] : rotated;
    const personas = db.customerPersonas.slice(index % 2, (index % 2) + 2).map((p) => p.id);
    const applies: ModelApplicability = brandIds.length > 0 ? appliesOf(brandIds, edb) : 'both';
    /* The seed's criteria are prose, so two segments carry a rule M3.2 can read,
       and live sizing shows on first load. */
    const readable = index === 1 || index === 2;
    return {
      id,
      segmentId: segment.id,
      name: segment.name,
      brandIds,
      applies,
      rule: !readable
        ? segment.criteria
        : applies === 'B2B'
          ? 'relationship = "account-contact"'
          : 'relationship = "customer"',
      scores: {
        size: score(`${id}-size`),
        growth: score(`${id}-growth`),
        margin: score(`${id}-margin`),
        competition: score(`${id}-competition`),
        fit: score(`${id}-fit`),
      },
      personaIds: personas,
      isTarget: index < 3,
    };
  });
}

function buildPositionings(
  db: SeedDB,
  edb: EnterpriseDB,
  segments: TargetSegment[],
  insightIds: string[],
): Positioning[] {
  const targets = segments.filter((s) => s.isTarget);
  return targets.map((segment, index) => {
    const brandId = segment.brandIds[0] ?? db.brands[0].id;
    const brand = db.brands.find((b) => b.id === brandId);
    const product = edb.products.find((p) => p.brandId === brandId);
    /* The last one has no proof, so FR-3.2.04's block has a case. */
    const isLast = index === targets.length - 1;
    return {
      id: idOf('POS', index + 1),
      brandId,
      productId: product?.id,
      targetSegmentId: segment.id,
      target: segment.name,
      category: product?.name ?? `${brand?.name ?? brandId} portfolio`,
      benefit: db.strategies[index % db.strategies.length].objectives[0] ?? 'a clearer choice',
      proof: isLast ? '' : 'Backed by research on this segment.',
      proofLinks: !isLast && insightIds[index] ? [{ kind: 'insight', id: insightIds[index] }] : [],
      status: index === 1 ? 'Approved' : 'Draft',
    };
  });
}

function buildPersonas(db: SeedDB, pack: DemoPackId, edb: EnterpriseDB): PersonaProfile[] {
  const byRole = getAccountsSeed(pack).personaByRole;
  const roleOf = new Map<string, PersonaRoleType>();
  const labels: Record<string, PersonaRoleType> = {
    'Economic buyer': 'Buyer',
    Champion: 'Champion',
    'Technical evaluator': 'Technical evaluator',
    'End user': 'End user',
  };
  for (const [role, personaId] of Object.entries(byRole)) {
    if (personaId && labels[role]) roleOf.set(personaId, labels[role]);
  }
  const owner = ownerFor(db, 'Campaign Manager');
  const b2cRoles = PERSONA_ROLE_TYPES.B2C;
  return db.customerPersonas.map((persona, index) => {
    const role = roleOf.get(persona.id);
    const businessModel: 'B2B' | 'B2C' = role ? 'B2B' : 'B2C';
    /* Each persona is measured on two brands, separately (SC-06). */
    const brands = [db.brands[index % db.brands.length], db.brands[(index + 1) % db.brands.length]];
    return {
      id: persona.id,
      businessModel,
      roleType: role ?? b2cRoles[index % b2cRoles.length],
      ownerStakeholderId: owner,
      behaviour: brands.map((brand) => ({
        brandId: brand.id,
        engagementTrend: Array.from({ length: 8 }, (_, week) => {
          const base = 12 + stableFraction(`${persona.id}-${brand.id}`) * 26;
          return Math.round((base + week * (stableFraction(`${persona.id}-${brand.id}-s`) - 0.5) * 3) * 10) / 10;
        }),
        measuredOn: isoDaysAgo(3 + (index % 5)),
      })),
    };
  });
}

function buildBrandCards(
  db: SeedDB,
  edb: EnterpriseDB,
  segments: TargetSegment[],
  positionings: Positioning[],
): BrandCard[] {
  const brandOwner = ownerFor(db, 'Brand Manager');
  return db.brands.map((brand, index) => {
    const positioning = positionings.find((p) => p.brandId === brand.id);
    const segment = segments.find((s) => s.brandIds.includes(brand.id) && s.isTarget);
    /* The last brand has neither, so FR-4.1.02's block has a case. */
    const incomplete = index === db.brands.length - 1;
    const model = businessModelOf(brand.id, edb);
    return {
      id: `BCD-${brand.id}`,
      brandId: brand.id,
      job:
        model === 'B2B'
          ? `Win enterprise trust for ${brand.name}.`
          : model === 'B2C'
            ? `Earn everyday preference for ${brand.name}.`
            : `Carry the group reputation for ${brand.name}.`,
      targetSegmentId: incomplete ? '' : (segment?.id ?? segments[0].id),
      endorsementRule: brand.parentBrandId
        ? 'Endorsed by the parent brand on all formal communications.'
        : 'Stands alone.',
      positioningId: incomplete ? undefined : positioning?.id,
      ownerStakeholderId: incomplete ? '' : brandOwner,
      status: incomplete ? 'Draft' : 'Approved',
    };
  });
}

/**
 * ARCH-003, STP-001 (Meridian). Each brand card's segment is a target, and a segment lists the personas its name describes ("Time-pressed household cooks" holds the
 * "Time-pressed household cook"), not personas handed round by position; its rule counts the
 * profiles of those personas, so its size is computed. Every segment is a consumer one.
 * Applied after the positionings are built, so the seeded positionings keep their targets.
 */
function authoredSegments(db: SeedDB, segments: TargetSegment[]): TargetSegment[] {
  return segments.map((segment) => {
    const lower = segment.name.toLowerCase();
    const personas = db.customerPersonas.filter((p) => lower.startsWith(p.name.toLowerCase()));
    const personaIds = personas.map((p) => p.id);
    /* A card's segment is a target. Who holds a segment is left as seeded: the channel plans
       (WF-010, ADT-005) split their media lines by it, so moving one moves approved money. */
    const carded = Object.keys(CPG_SEGMENT_BRAND).some((start) => segment.name.startsWith(start));
    /* STP-001: a consumer segment, sized from the personas it names. */
    const rule = personas.length > 0 ? `persona IN (${personas.map((p) => `'${p.name}'`).join(', ')})` : segment.rule;
    const owners = Object.entries(CPG_SEGMENT_OWNERS).find(([start]) => segment.name.startsWith(start))?.[1];
    return {
      ...segment,
      applies: 'B2C' as const,
      ...(owners ? { ownerBrandIds: [...owners] } : {}),
      ...(personaIds.length > 0 ? { personaIds, rule } : {}),
      ...(carded ? { isTarget: true } : {}),
    };
  });
}

/** ARCH-003, ARCH-004 (Meridian). The data set's own card for each brand. */
function authoredBrandCards(db: SeedDB, segments: TargetSegment[], positionings: Positioning[]): BrandCard[] {
  return db.brands.map((brand) => {
    const authored = CPG_BRAND_CARDS[brand.id];
    const segment = authored ? segments.find((s) => s.name.startsWith(authored.segment)) : undefined;
    return {
      id: `BCD-${brand.id}`,
      brandId: brand.id,
      job: authored?.job ?? `Earn everyday preference for ${brand.name}.`,
      targetSegmentId: segment?.id ?? '',
      endorsementRule: CPG_CORPORATE_ENDORSEMENT,
      positioningId: positionings.find((p) => p.brandId === brand.id && p.targetSegmentId === segment?.id)?.id,
      ownerStakeholderId: authored?.owner ?? '',
      status: authored && segment ? 'Approved' : 'Draft',
    };
  });
}

/** ARCH-003. The personas each Meridian brand targets, by the data set's names. */
export function authoredBrandPersonaIds(db: SeedDB, brandId: string): string[] | undefined {
  const authored = CPG_BRAND_CARDS[brandId];
  if (!authored) return undefined;
  return authored.personas.flatMap((name) => db.customerPersonas.find((p) => p.name === name)?.id ?? []);
}

/** ARCH-002 (Meridian). The newest brand, which the published version does not hold yet. */
export const NEWEST_BRAND_OF: Partial<Record<DemoPackId, string>> = { cpg: CPG_NEWEST_BRAND };

/** GRD-003. Packs whose claims are the data set's own rather than built from their brands. */
const AUTHORED_CLAIMS: Partial<Record<DemoPackId, readonly Claim[]>> = { cpg: cpgClaimLibrary };

/** Brand claims that carry an Allowed claim rule: those in the library, whether or not they can be picked today. */
export const RULED_CLAIM_STATUSES: readonly ClaimStatus[] = ['Approved', 'In review', 'Under review'];

function buildClaims(db: SeedDB, insightIds: string[], pack: DemoPackId): Claim[] {
  const authored = AUTHORED_CLAIMS[pack];
  if (authored) return authored.map((claim) => ({ ...claim, markets: [...claim.markets], personaIds: [...claim.personaIds] }));
  const markets = db.regions.map((r) => r.id);
  const proof = (index: number): string =>
    insightIds[index] ? `/research?insight=${insightIds[index]}` : '/research';
  const claims: Claim[] = [
    {
      id: 'CLM-001',
      wording: `${db.org.name} is committed to independent verification of its published results.`,
      brandId: '',
      ownerScope: 'Enterprise',
      /* A corporate claim no brand may reword (SC-05). */
      overrideAllowed: false,
      status: 'Approved',
      proofLink: proof(0),
      markets,
      expiresOn: demoDate(321),
      personaIds: [],
    },
    {
      id: 'CLM-002',
      wording: 'Standard legal boilerplate for all external communications.',
      brandId: '',
      ownerScope: 'Enterprise',
      overrideAllowed: true,
      status: 'Approved',
      proofLink: '/governance',
      markets,
      expiresOn: demoDate(505),
      personaIds: [],
    },
  ];
  db.brands.forEach((brand, index) => {
    claims.push({
      id: idOf('CLM', claims.length + 1),
      wording: `${brand.name} customers report higher satisfaction than the category average.`,
      brandId: brand.id,
      ownerScope: 'Brand',
      overrideAllowed: false,
      status: 'Approved',
      proofLink: proof(index + 1),
      markets: index % 2 === 0 ? markets : markets.slice(0, 2),
      expiresOn: demoDate(230),
      personaIds: db.customerPersonas.slice(0, 1).map((p) => p.id),
    });
  });
  claims.push({
    id: idOf('CLM', claims.length + 1),
    wording: `${db.brands[1].name} is rated first for service in an independent survey.`,
    brandId: db.brands[1].id,
    ownerScope: 'Brand',
    overrideAllowed: false,
    /* Past its date, so FR-4.2.02's block has a case. */
    status: 'Expired',
    proofLink: proof(0),
    markets: markets.slice(0, 1),
    expiresOn: demoDate(-74),
    personaIds: [],
  });
  claims.push({
    id: idOf('CLM', claims.length + 1),
    wording: `${db.brands[2].name} sustainability claim, withdrawn pending new evidence.`,
    brandId: db.brands[2].id,
    ownerScope: 'Brand',
    overrideAllowed: false,
    status: 'Withdrawn',
    proofLink: '/governance',
    markets,
    expiresOn: demoDate(171),
    personaIds: [],
  });
  return claims;
}

function buildRules(db: SeedDB, claims: Claim[], pack: DemoPackId): GuardrailRule[] {
  /* GRD-009: Meridian's two register claims say when they may be used. */
  const conditionOf = (claim: Claim): string =>
    (pack === 'cpg' ? cpgRuleConditions[claim.id] : undefined) ?? 'Only in the markets the claim names.';
  const rules: GuardrailRule[] = [
    {
      id: 'GRD-001',
      brandId: '',
      type: 'Prohibited claim',
      wording: 'guaranteed results',
      condition: 'Never, in any market or channel.',
    },
    {
      id: 'GRD-002',
      brandId: '',
      type: 'Prohibited claim',
      wording: 'best in class',
      condition: 'Unless a current approved claim proves it.',
    },
    {
      id: 'GRD-003',
      brandId: '',
      type: 'Usage rule',
      wording: 'Corporate boilerplate appears unchanged on external documents.',
      condition: 'All external communications.',
    },
  ];
  claims
    .filter((c) => c.brandId !== '' && RULED_CLAIM_STATUSES.includes(c.status))
    .forEach((claim) => {
      rules.push({
        id: idOf('GRD', rules.length + 1),
        brandId: claim.brandId,
        type: 'Allowed claim',
        wording: claim.wording,
        condition: conditionOf(claim),
        claimId: claim.id,
      });
    });
  db.brands.slice(0, 2).forEach((brand) => {
    rules.push({
      id: idOf('GRD', rules.length + 1),
      brandId: brand.id,
      type: 'Usage rule',
      wording: `${brand.name} logo keeps its clear space on every asset.`,
      condition: 'All assets.',
    });
  });
  return rules;
}

const cache = new Map<DemoPackId, BrandMarketSeed>();
const planSegmentCache = new Map<DemoPackId, TargetSegment[]>();

/**
 * ARCH-003. The segments as the channel plans were funded against, before Meridian's brand
 * cards made their own segments targets: the seeded media lines (WF-010, ADT-005) are split
 * by these, so naming a card's segment a target does not move approved money.
 */
export function planFundingSegments(pack: DemoPackId = activeDemoPackId()): TargetSegment[] {
  getBrandMarketSeed(pack);
  return planSegmentCache.get(pack) ?? getBrandMarketSeed(pack).targetSegments;
}

export function getBrandMarketSeed(pack: DemoPackId = activeDemoPackId()): BrandMarketSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const insightIds = getResearchSeed(pack).insights.map((i) => i.id);
  const baseSegments = buildTargetSegments(db, edb);
  planSegmentCache.set(pack, baseSegments);
  const positionings = buildPositionings(db, edb, baseSegments, insightIds);
  const authored = pack === 'cpg';
  const targetSegments = authored ? authoredSegments(db, baseSegments) : baseSegments;
  const claims = buildClaims(db, insightIds, pack);
  const built: BrandMarketSeed = {
    sources: buildSources(db, pack),
    targetSegments,
    positionings,
    personas: buildPersonas(db, pack, edb),
    brandCards: authored
      ? authoredBrandCards(db, targetSegments, positionings)
      : buildBrandCards(db, edb, targetSegments, positionings),
    claims,
    rules: buildRules(db, claims, pack),
  };
  cache.set(pack, built);
  return built;
}

/** Every link in the market and brand layer. Empty means healthy. */
export function assertBrandMarketLinks(seed: BrandMarketSeed, db: SeedDB, insightIds: string[]): string[] {
  const problems: string[] = [];
  const has = <T extends { id: string }>(rows: T[], id: string | undefined): boolean =>
    rows.some((row) => row.id === id);
  for (const segment of seed.targetSegments) {
    if (!has(db.segments, segment.segmentId)) problems.push(`${segment.id} -> segment`);
    for (const id of segment.brandIds) if (!has(db.brands, id)) problems.push(`${segment.id} -> brand`);
    for (const id of segment.personaIds) if (!has(db.customerPersonas, id)) problems.push(`${segment.id} -> persona`);
  }
  for (const positioning of seed.positionings) {
    if (!has(seed.targetSegments, positioning.targetSegmentId)) problems.push(`${positioning.id} -> target`);
    for (const link of positioning.proofLinks) {
      if (link.kind === 'insight' && !insightIds.includes(link.id)) problems.push(`${positioning.id} -> insight`);
    }
  }
  for (const profile of seed.personas) {
    if (!has(db.customerPersonas, profile.id)) problems.push(`${profile.id} -> persona`);
  }
  for (const card of seed.brandCards) {
    if (!has(db.brands, card.brandId)) problems.push(`${card.id} -> brand`);
    if (card.targetSegmentId && !has(seed.targetSegments, card.targetSegmentId)) problems.push(`${card.id} -> target`);
    if (card.positioningId && !has(seed.positionings, card.positioningId)) problems.push(`${card.id} -> positioning`);
  }
  for (const rule of seed.rules) {
    if (rule.claimId && !has(seed.claims, rule.claimId)) problems.push(`${rule.id} -> claim`);
  }
  return problems;
}
