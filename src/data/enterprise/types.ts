/**
 * Enterprise layer types — the Functional Requirements spec (Enterprise
 * Marketing Application) adds concepts the original SeedDB never modelled:
 * a business model per brand, a product hierarchy, a governed KPI dictionary
 * and channel applicability.
 *
 * These live beside `SeedDB` rather than inside it. Every pack is a complete
 * SeedDB of several thousand lines; this layer is keyed by the ids all four
 * packs share, so it can be authored once per pack in a few dozen lines and
 * validated by `assertEnterpriseLinks`.
 */

/** SC-01. Sets terminology, default personas and which record types appear. */
export type BusinessModel = 'B2B' | 'B2C' | 'mixed';

/** What a KPI or channel applies to. `both` is never a brand's own tag. */
export type ModelApplicability = 'B2B' | 'B2C' | 'both';

/** SC-07. What one unit of a result is counted against. */
export type MeasureUnit = 'account' | 'individual' | 'household';

/** FR-5.1.01. Paid, earned, shared, owned. */
export type PesoClass = 'Paid' | 'Earned' | 'Shared' | 'Owned';

export interface BrandProfile {
  id: string;
  brandId: string;
  businessModel: BusinessModel;
  /** ISO 4217 code the brand reports in. */
  reportingCurrency: string;
}

/** SC-03: brand, then product line, then product, then offer or SKU. */
export interface ProductLine {
  id: string;
  brandId: string;
  name: string;
}

export interface Product {
  id: string;
  productLineId: string;
  brandId: string;
  name: string;
  status: 'Active' | 'In development' | 'Retired';
  /**
   * ATTR-002. Average selling price per unit, in the brand's reporting currency, where the
   * company's data gives one. Unset, the seed draws an illustrative price.
   */
  averagePrice?: number;
}

export interface Offer {
  id: string;
  productId: string;
  name: string;
  sku: string;
}

/** One row per campaign that names a product. The id is the campaign id. */
export interface CampaignProductLink {
  id: string;
  productId: string;
}

/** STRAT-004: `index` reads in index points with one decimal ("43.0"). */
export type KpiFormat = 'currency' | 'percent' | 'count' | 'days' | 'index';
export type KpiRefresh = 'daily' | 'weekly' | 'quarterly';

/** FR-8.3.01. Separate definitions per business model live here (SC-10). */
export interface KpiDefinition {
  id: string;
  name: string;
  definition: string;
  formula: string;
  /** Resolved to the pack's stakeholder holding this role. */
  ownerRole: string;
  source: string;
  refresh: KpiRefresh;
  version: number;
  applies: ModelApplicability;
  /** Empty only where a KPI is not counted per customer (a spend ratio, say). */
  units: MeasureUnit[];
  format: KpiFormat;
  /** Whether a higher value is the good direction. */
  direction: 'up' | 'down';
  /** Illustrative target used when seeding goals. */
  sampleTarget: number;
  /** The name a reading starts with, when shorter than `name`: "Gross margin" for "Gross margin %". */
  shortName?: string;
  /** What a percentage is a share of, read after the value: "of gross sales". */
  basis?: string;
  /** SCORE-007: only these brands have what the KPI measures (a subscription offer, say). Empty means every brand. */
  brandIds?: string[];
}

/** SC-09 and FR-5.1.01. Seed channels plus the kinds SeedDB does not carry. */
export interface ChannelProfile {
  id: string;
  name: string;
  kind: string;
  peso: PesoClass;
  applies: ModelApplicability;
  status: 'Active' | 'Planned';
  /** The SeedDB channel this describes, when one exists. */
  channelId?: string;
}

/* ------------------------------------------------------------------ */
/* M1.1 Strategy and Goal Cascade                                      */
/* ------------------------------------------------------------------ */

export interface FocusArea {
  id: string;
  name: string;
  description: string;
  strategyId?: string;
  /** PLAN-003: the brand and market of its strategy, where it names one (see `Strategy.planBrandId`). */
  planBrandId?: string;
  planRegionId?: string;
}

export type GoalStatus = 'Active' | 'Retired';
export type ReviewDecision = 'Keep' | 'Change target' | 'Retire';

export interface GoalHistoryEntry {
  /** ISO date */
  at: string;
  decision: ReviewDecision | 'Created';
  note: string;
  actor: string;
}

export interface Goal {
  id: string;
  title: string;
  ownerStakeholderId: string;
  /** KpiDefinition id. Free-text metrics are not allowed (FR-1.1.03). */
  kpiId: string;
  targetValue: number;
  currentValue: number;
  /** ISO date */
  startDate: string;
  /** ISO date */
  endDate: string;
  focusAreaId: string;
  status: GoalStatus;
  commentary: string;
  /** Oldest first; the last point equals `currentValue`. */
  trend: number[];
  history: GoalHistoryEntry[];
  /** STRAT-006. Where the goal comes from, kept out of the title, such as "Strategic initiative SI-2026-001 · Aug-Oct 2026 actual 72.1% (Green)". */
  source?: string;
}

export type CascadeLevel = 'company' | 'business-unit' | 'brand' | 'region' | 'channel';

export interface CascadeNode {
  id: string;
  parentId: string | null;
  level: CascadeLevel;
  label: string;
  /** The seed record this node stands for. */
  refId?: string;
  /** Seeded leaf-weighted target. Parents always equal their children's sum. */
  target: number;
  committed: number;
  ownerStakeholderId: string;
}

/** A target set on a node, spread to its children by their existing weights. */
export interface CascadeOverride {
  id: string;
  target: number;
}

export interface CascadeOwnerChange {
  id: string;
  ownerStakeholderId: string;
}

export interface CascadeScenario {
  id: string;
  name: string;
  overrides: { nodeId: string; target: number }[];
  createdBy: string;
  /** STRAT-007. A planning scenario the company holds: its drivers, in the data set's units. */
  drivers?: { label: string; value: string }[];
  /** STRAT-007. The strategic initiatives the scenario affects, such as SI-2026-001. */
  initiativeIds?: string[];
  /** STRAT-007/008. Seeded from the company's planning file: shared with every reader, never private. */
  shared?: boolean;
}

export const TARGET_METRICS = ['revenue', 'margin', 'share', 'growth'] as const;
export type TargetMetric = (typeof TARGET_METRICS)[number];

export interface FinanceTarget {
  id: string;
  brandId: string;
  metric: TargetMetric;
  period: string;
  target: number;
}

/* ------------------------------------------------------------------ */
/* M1.2 Marketing Resource Management and Planning                     */
/* ------------------------------------------------------------------ */

export const SCORE_CRITERIA = ['goalFit', 'reach', 'cost', 'risk', 'dependency'] as const;
export type ScoreCriterion = (typeof SCORE_CRITERIA)[number];

export type IntakeStatus = 'Draft' | 'Submitted' | 'Approved' | 'Declined';

/** FR-1.2.01. One form for every kind of request. */
export interface IntakeRequest {
  id: string;
  name: string;
  goalId: string;
  focusAreaId: string;
  outputType: string;
  requestedBudget: number;
  ownerStakeholderId: string;
  /** ISO date */
  requiredBy: string;
  brandId: string;
  status: IntakeStatus;
  /** Each criterion scored 0 to 10; a higher value is always better. */
  scores: Record<ScoreCriterion, number>;
  attachments: string[];
  channelKind: string;
  /** Set once the request is in the annual plan and the quarter locks. */
  locked: boolean;
  /** The idea a seeded request was raised from, which a promoted campaign names too. */
  ideaId?: string;
  /** PLAN-008. The store (retailer trade account id) the request is for. */
  storeId?: string;
  /** Report R59. The market the request is for, from its idea; a regional role sees its own. */
  regionIds?: string[];
}

/** The pack-specific authored inputs, one per demo pack. */
export interface PackProfile {
  brands: {
    brandId: string;
    businessModel: BusinessModel;
    reportingCurrency: string;
  }[];
  productLines: {
    id: string;
    brandId: string;
    name: string;
    products: {
      id: string;
      name: string;
      status?: Product['status'];
      averagePrice?: number;
      offers: { name: string; sku: string }[];
    }[];
  }[];
  /** Campaign id to product id. Leave an unlaunched one out to demo the gate. */
  campaignProducts: Record<string, string>;
  /**
   * ADT-003. Where the pack's channel plan differs from the default: register channels
   * only this pack plans from, the order a stage picks its channels in, and the paid
   * media channels its AdTech lines draw on. Each brand's first funded segment plans
   * every media channel it may select, so the approver can sign it and media is funded
   * from its own channel. A pack without it keeps the default plan.
   */
  channelMix?: {
    extraChannels: ChannelProfile[];
    stageKinds: Partial<Record<'awareness' | 'consideration' | 'conversion' | 'loyalty', string[]>>;
    mediaKinds: string[];
    /**
     * WF-010 / ADT-005. Paid media lines the plan approves at a set amount, so the plan's
     * media bookings fit the channels they buy on: the brand's line for that segment and
     * channel kind. The segment's open lines share what is left.
     */
    approvedMedia?: { brandId: string; segmentId: string; kind: string; amount: number }[];
    /** CHAN-007. Shared register channels this pack does not offer (B2B channels at a consumer company). */
    dropChannels?: string[];
    /** CHAN-007. Shared register channels this pack tags differently, e.g. trade shows as a trade channel. */
    channelApplies?: Record<string, ChannelProfile['applies']>;
  };
  /** AUTO-002. Set when the pack sells through retailers. See `TradeAccounts`. */
  tradeAccounts?: TradeAccounts;
  /** The pack's own KPI dictionary; without it the pack reads the shared one as it is. */
  kpiDictionary?: PackKpiDictionary;
}

/**
 * AUTO-002. The pack's accounts are the retailers and distributors it sells through, so
 * their contacts are trade buyers. They stay on the trade-account pages and never enter
 * the lifecycle funnel, which holds consumers only.
 */
export interface TradeAccounts {
  /** The consumer loyalty programme's tiers, best first, so an audience can be written on them. */
  loyaltyTiers: string[];
  /**
   * AUTO-003. Products bought on a refill cycle, the only ones a "Refill due" trigger may
   * target. **Assumption** from the fix list: Sparkle Dish refill pouch and Hearth Tea club pack.
   */
  refillProductIds?: string[];
}

/**
 * STRAT-005. How a pack's KPI dictionary differs from the shared one. Goals,
 * the New goal metric list and the Scorecard all read the result.
 */
export interface PackKpiDictionary {
  /** Shared definitions the pack has no data for, such as CRM pipeline measures in a consumer-goods company. */
  remove: string[];
  /** The pack's own definitions, with ids after the shared ones. */
  add: KpiDefinition[];
  /**
   * Seed KPI id to the dictionary measure it reports. A goal under a strategy
   * whose seed KPI is listed here is measured by that measure, with the seed
   * KPI's own results and target.
   */
  seedMeasures: Record<string, string>;
  /** SCORE-007: shared definitions that apply only to some brands, by KPI id. */
  onlyFor?: Record<string, string[]>;
}

export interface EnterpriseDB {
  brandProfiles: BrandProfile[];
  productLines: ProductLine[];
  products: Product[];
  offers: Offer[];
  campaignProducts: CampaignProductLink[];
  kpiDefinitions: KpiDefinition[];
  channelProfiles: ChannelProfile[];
  focusAreas: FocusArea[];
  goals: Goal[];
  cascadeNodes: CascadeNode[];
  intakeRequests: IntakeRequest[];
  /** AUTO-002. Copied from the pack profile; absent on a pack whose accounts are prospects. */
  tradeAccounts?: TradeAccounts;
}
