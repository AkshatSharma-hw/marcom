/**
 * M7.5 Commerce and Retail Sales Connectors: seed builders and every rule behind
 * the page.
 *
 * X7 at /integrations is the platform connector registry and M5.3 at /connectors
 * holds channel results, including retail media. This module holds what neither
 * does: storefront, marketplace, retailer and partner sales, the product feeds that
 * go to ad platforms, the sales reconciliation and the checkout event mapping.
 *
 * The storefront feed is not copied here. It is the connector `CON-003` in
 * `DATA_COLLECTIONS.connectors`, so a retry at /integrations shows on this page and
 * a retry here shows there. Nothing calls out: a retailer retry writes local records
 * and the page labels it simulated.
 *
 * Sales are `SalesFact` rows, and `weeklySalesTotal` is the one total. It reads the
 * warehouse amount, which is the book of record, so a failed retailer feed leaves a
 * reconciliation gap and never a hole in the total. M8.1 reads these two.
 *
 * B2B reads as CRM and partner orders, B2C as storefront, marketplace and retail
 * sales (`salesViewOf`). Feeds are per brand and product. Purchase history is per
 * individual, and a partner order is per account.
 *
 * The tracking plan is the one seeded in personas.ts. It has no cart or checkout
 * events, so `commercePlan` adds them to that plan rather than starting another.
 *
 * Seeded states exist so each acceptance check has something to show:
 *   - one failed retailer feed, beside the failed storefront connector (FR-7.5.01)
 *   - one offer with no price and one out of stock (FR-7.5.02)
 *   - one week and retailer above the tolerance (FR-7.5.03)
 *   - an unmapped event on each selling brand (FR-7.5.04)
 */

import { OWN_DECISION_REFUSAL, isOwnDecision } from './orgApproval';
import { usdPerUnit } from '@/lib/money';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import type { SeedDB } from '@/data/types';
import { activeDemoPackId, type DemoPackId } from '@/lib/demoPack';
import { fmtCompact, fmtDateShort, plural } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import type { AppRole } from '@/lib/rbac';
import { fmtMoney, getAccountsSeed, type Account } from './accounts';
import { brandsInScope, moneyHint } from './channels';
import { LAST_FEED_WEEK, getConnectorsSeed, plusDays } from './connectors';
import {
  getCustomerDataSeed,
  type BrandRelationship,
  type Connector,
  type ConnectorStatus,
  type Individual,
} from './customerData';
import { survivorOfMerged, type MergeRecord } from './customers';
import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from './index';
import { DATA_ENGINEER_ROLE, type ConnectorRun } from './integrations';
import { fmtChange, getPersonasSeed, planEntry, type TrackingPlanEntry } from './personas';
import { ENTERPRISE_CURRENCY, type GovernedTileView } from './scorecard';
import { stableFraction } from './strategy';
import type { BusinessModel, EnterpriseDB, Offer, Product } from './types';
import { listPriceOf } from './priceChange';
import { brandLabel } from '@/data/enterprise/accessUsers';

/* ------------------------------------------------------------------ */
/* Collections, roles and constants                                    */
/* ------------------------------------------------------------------ */

export const COMMERCE_COLLECTIONS = {
  feeds: 'commerce.feeds',
  catalogue: 'commerce.catalogue',
  rules: 'commerce.catalogueRules',
  salesFacts: 'commerce.salesFacts',
  reviews: 'commerce.reconciliationReviews',
  events: 'commerce.checkoutEvents',
} as const;

/** The storefront feed. X7 owns the record, so this module only reads and retries it. */
export const STOREFRONT_CONNECTOR_ID = 'CON-003';

/** Spec role: e-commerce manager, who configures catalogue rules and event mapping. */
export const ECOMMERCE_MANAGER_ROLE: AppRole = 'Campaign Manager';
/** Spec role: retail account manager, who reconciles. */
export const RETAIL_ACCOUNT_MANAGER_ROLE: AppRole = 'Campaign Manager';
/** Spec role: data engineer, who maintains connectors. One constant with X7. */
export { DATA_ENGINEER_ROLE };
/** May view reconciliation, and nothing else on this page. */
export const RECONCILIATION_VIEWER_ROLE: AppRole = 'Executive';

/** Shown on screen, because these spec roles do not exist here. */
export const ROLE_NOTE =
  'The Campaign Manager runs the feeds and the catalogue; the Marketing Technology Admin runs the connectors. The Chief Executive reads reconciliation only. The CMO reads every tab.';

/** Above this, a difference between retailer and warehouse is flagged for review. */
export const RECON_TOLERANCE_PCT = 2;
/** Weeks of sales held per feed, ending at the last full week. */
export const SALES_WEEKS = 8;
/** What a seeded rule asks of an offer's stock before it goes to an ad platform. */
export const DEFAULT_MIN_STOCK = 5;

export const COMMERCE_TABS = ['feeds', 'catalogue', 'reconciliation', 'events', 'orders'] as const;
export type CommerceTab = (typeof COMMERCE_TABS)[number];

export type DraftErrors = Record<string, string | undefined>;

export const canConfigureCatalogue = (role: AppRole): boolean => role === ECOMMERCE_MANAGER_ROLE;
export const canMapEvents = (role: AppRole): boolean => role === ECOMMERCE_MANAGER_ROLE;
export const canReconcile = (role: AppRole): boolean => role === RETAIL_ACCOUNT_MANAGER_ROLE;
export const canMaintainFeeds = (role: AppRole): boolean => role === DATA_ENGINEER_ROLE;

/** The tabs a role opens. An Executive has reconciliation and no other. */
export function commerceTabs(role: AppRole): readonly CommerceTab[] {
  return role === RECONCILIATION_VIEWER_ROLE ? ['reconciliation'] : COMMERCE_TABS;
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export type FeedKind = 'Retailer' | 'Marketplace' | 'Partner orders' | 'CRM orders';
export type SalesChannel = 'Storefront' | FeedKind;

/** A sales feed for one brand and one product from one source. */
export interface CommerceFeed {
  id: string;
  brandId: string;
  productId: string;
  regionId: string;
  kind: FeedKind;
  /** The retailer, marketplace or partner it comes from. */
  source: string;
  schedule: string;
  status: ConnectorStatus;
  /** ISO timestamps */
  lastRunAt: string;
  lastSuccessAt: string;
  lastError?: string;
  rowCount: number;
  lastRunRows: number;
  /** Set by a simulated retry. */
  retriedBy?: string;
}

/** One product's sales through one feed in one week. M8.1 reads these. */
export interface SalesFact {
  id: string;
  /** A `CommerceFeed` id, or the storefront connector id. */
  feedId: string;
  channel: SalesChannel;
  source: string;
  brandId: string;
  productId: string;
  regionId: string;
  /** ISO date of the Monday the week starts. */
  weekStart: string;
  units: number;
  /** The book of record, in the brand's reporting currency. */
  warehouseAmount: number;
  /** What the source reported. Null until its feed delivers that week. */
  reportedAmount: number | null;
  currency: string;
}

/** One offer in the catalogue, with the two facts the feed checks. */
export interface CatalogueItem {
  id: string;
  offerId: string;
  productId: string;
  brandId: string;
  name: string;
  sku: string;
  /**
   * XC-003. The market the offer is sold in, so a region role's feed lists its own
   * offers only (the one row rule reads `regionId`). Absent when the SKU names none.
   */
  regionId?: string;
  /** Null when no price has been set. */
  price: number | null;
  currency: string;
  stock: number;
  /**
   * Report R05. The middle of the SKU's price band: its list price on the company's price
   * list where it has one (in that list's currency), else the price it was seeded with.
   * Absent on a row saved before bands existed: the seeded price stands in.
   */
  referencePrice?: number;
}

/**
 * XC-003. An offer's market, read from its SKU where the pack's regions name it:
 * "SKU-SH-IN-250" is sold in India (REG-IN). **Assumption**, derived from the data: the
 * offer record carries no region, and the SKU's third part is the market code.
 */
export function offerRegionId(sku: string, regionIds: readonly string[]): string | undefined {
  const code = sku.split('-')[2];
  const id = code ? `REG-${code}` : undefined;
  return id && regionIds.includes(id) ? id : undefined;
}

/** Sends one product to one ad platform. A product with no active rule goes nowhere. */
export interface CatalogueRule {
  id: string;
  brandId: string;
  productId: string;
  /** The ad platform's connector id. */
  platformId: string;
  minStock: number;
  active: boolean;
}

export const REVIEW_OUTCOMES = [
  'Accepted as a timing difference',
  'Query raised with the source',
  'Warehouse correction needed',
] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

export interface ReconciliationReview {
  id: string;
  /** The `ReconRow` id it closes. */
  rowId: string;
  brandId: string;
  outcome: ReviewOutcome;
  note: string;
  reviewerStakeholderId: string;
  /** ISO timestamp */
  at: string;
  /** The difference as the reviewer saw it. */
  difference: number;
  differencePct: number;
  /** Report R27. The second person who confirmed closing a gap above tolerance. */
  confirmedByStakeholderId?: string;
  confirmedAt?: string;
}

/** Report R27. Who confirms another person's review of a gap above tolerance: the CMO or the CFO. */
export const RECON_CONFIRM_ROLES: readonly AppRole[] = ['CMO', 'Executive'];

/**
 * Report R27. Why this person cannot confirm a review, or null. A gap above tolerance closes
 * only on two people: the reviewer, and a second one who did not write the review.
 */
export function confirmReviewBlockers(role: AppRole, actorId: string, row: Pick<ReconRow, 'review'>): string[] {
  const review = row.review;
  if (!review || review.confirmedByStakeholderId) return ['There is no review waiting for a second person.'];
  if (!RECON_CONFIRM_ROLES.includes(role)) return ['A second person, the CMO or the CFO, confirms this review.'];
  if (isOwnDecision(actorId, review.reviewerStakeholderId)) return [OWN_DECISION_REFUSAL];
  return [];
}

export type EventStage = 'Cart' | 'Checkout' | 'Partner order';

/** A cart, checkout or partner order event as the source sends it. */
export interface CheckoutEvent {
  id: string;
  brandId: string;
  /** The name it arrives under. */
  sourceName: string;
  stage: EventStage;
  /** Received in the last seven days. Kept whether or not it is mapped. */
  volume: number;
  /** ISO timestamp */
  lastSeenAt: string;
  /** A tracking plan event name. Empty until mapped. */
  mappedTo: string;
  mappedBy?: string;
  mappedAt?: string;
}

/** Purchase history is per individual. */
export interface PurchaseRecord {
  id: string;
  individualId: string;
  brandId: string;
  productId: string;
  regionId: string;
  channel: 'Storefront' | 'Marketplace' | 'Retailer';
  source: string;
  /** ISO date */
  orderedOn: string;
  units: number;
  amount: number;
  currency: string;
}

/** B2B sales are per account. */
export interface PartnerOrder {
  id: string;
  accountId: string;
  brandId: string;
  productId: string;
  businessUnitId: string;
  regionId: string;
  channel: 'Partner orders' | 'CRM orders';
  source: string;
  /** ISO date */
  orderedOn: string;
  units: number;
  amount: number;
  currency: string;
}

export interface CommerceSeed {
  feeds: CommerceFeed[];
  catalogue: CatalogueItem[];
  rules: CatalogueRule[];
  salesFacts: SalesFact[];
  reviews: ReconciliationReview[];
  trackingPlan: TrackingPlanEntry[];
  checkoutEvents: CheckoutEvent[];
  purchases: PurchaseRecord[];
  partnerOrders: PartnerOrder[];
}

/* ------------------------------------------------------------------ */
/* Scope and business model                                            */
/* ------------------------------------------------------------------ */

export interface CommerceScope {
  brandId?: string;
  businessUnitId?: string;
  regionId?: string;
}

/**
 * SC-04 and the scope switcher. A brand reaches a business unit through its campaigns.
 * Region is left out here because these records carry their own.
 */
export function commerceBrandIds(
  heldBrandIds: readonly string[],
  scope: CommerceScope,
  campaigns: Pick<SeedDB['campaigns'][number], 'brandId' | 'businessUnitId' | 'regionIds'>[],
): string[] {
  return brandsInScope(heldBrandIds, { brandId: scope.brandId, businessUnitId: scope.businessUnitId }, campaigns);
}

export function inCommerceScope(
  record: { brandId: string; regionId?: string },
  brandIds: readonly string[],
  regionId: string | undefined,
): boolean {
  return brandIds.includes(record.brandId) && (!regionId || !record.regionId || record.regionId === regionId);
}

export interface SalesView {
  /** Storefront, marketplace and retail sales, plus individuals. */
  consumer: boolean;
  /** CRM and partner orders, plus accounts. */
  partner: boolean;
}

/** M7.5 scenario coverage. A brand with no consumer model has no storefront to show. */
export function salesViewOf(brandIds: readonly string[], edb: EnterpriseDB): SalesView {
  const models = brandIds.map((id) => businessModelOf(id, edb));
  return { consumer: models.some(showsHouseholds), partner: models.some(showsAccounts) };
}

/** What a retailer column reads as, so a B2B brand never reads as retail. */
export function sourceWord(view: SalesView): string {
  if (view.consumer && view.partner) return 'Retailer or partner';
  return view.partner ? 'Partner' : 'Retailer';
}

/* ------------------------------------------------------------------ */
/* FR-7.5.01 Connector status                                          */
/* ------------------------------------------------------------------ */

/** The live connector, when a consumer brand it covers is in scope. */
export function storefrontFor(
  connectors: readonly Connector[],
  brandIds: readonly string[],
  edb: EnterpriseDB,
): Connector | undefined {
  const connector = connectors.find((c) => c.id === STOREFRONT_CONNECTOR_ID);
  if (!connector) return undefined;
  const covered = brandIds.filter(
    (id) => showsHouseholds(businessModelOf(id, edb)) && (connector.brandIds.length === 0 || connector.brandIds.includes(id)),
  );
  return covered.length > 0 ? connector : undefined;
}

/** One row of the status list, whichever store the feed lives in. */
export interface FeedStatusRow {
  id: string;
  name: string;
  kind: SalesChannel;
  /** Empty on the storefront, which covers every consumer brand. */
  brandId: string;
  productId: string;
  regionId: string;
  status: ConnectorStatus;
  schedule: string;
  lastRunAt: string;
  lastSuccessAt: string;
  lastError?: string;
  rowCount: number;
  lastRunRows: number;
  retriedBy?: string;
}

const STATUS_ORDER: Record<ConnectorStatus, number> = { Failed: 0, Delayed: 1, Healthy: 2 };

/** Failed first, because that is what someone opens this list to find. */
export function feedStatusRows(
  feeds: readonly CommerceFeed[],
  storefront: Connector | undefined,
  storefrontRuns: readonly Pick<ConnectorRun, 'rowsWritten'>[],
): FeedStatusRow[] {
  const rows: FeedStatusRow[] = feeds.map((f) => ({
    id: f.id,
    name: f.source,
    kind: f.kind,
    brandId: f.brandId,
    productId: f.productId,
    regionId: f.regionId,
    status: f.status,
    schedule: f.schedule,
    lastRunAt: f.lastRunAt,
    lastSuccessAt: f.lastSuccessAt,
    lastError: f.lastError,
    rowCount: f.rowCount,
    lastRunRows: f.lastRunRows,
    retriedBy: f.retriedBy,
  }));
  if (storefront) {
    rows.push({
      id: storefront.id,
      name: storefront.name,
      kind: 'Storefront',
      brandId: '',
      productId: '',
      regionId: '',
      status: storefront.status,
      schedule: storefront.schedule,
      lastRunAt: storefront.lastRunAt,
      lastSuccessAt: storefront.lastSuccessAt,
      lastError: storefront.lastError,
      rowCount: storefront.rowCount,
      lastRunRows: storefrontRuns[0]?.rowsWritten ?? 0,
    });
  }
  return rows.sort((a, b) => {
    const [left, right] = [a.name, b.name];
    return STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || left.localeCompare(right, DEFAULT_LOCALE);
  });
}

/** Global convention: each of these shows its last good sync and a retry. */
export const failedFeeds = (rows: readonly FeedStatusRow[]): FeedStatusRow[] => rows.filter((r) => r.status === 'Failed');

/** Empty means this person can retry now. The storefront uses X7's `retryBlockers`. */
export function feedRetryBlockers(role: AppRole, feed: Pick<CommerceFeed, 'status'>): string[] {
  const blockers = canMaintainFeeds(role) ? [] : ['Only a Platform Admin, as data engineer, can retry a retailer feed.'];
  return feed.status === 'Healthy' ? [...blockers, 'This feed is healthy, so there is nothing to retry.'] : blockers;
}

/* The same spread the seed uses, so a recovered week reads like a delivered one. */
const reportNoise = (key: string): number => (stableFraction(`report-${key}`) - 0.5) * 0.024;
const reportedFrom = (warehouse: number, key: string): number => Math.round(warehouse * (1 + reportNoise(key)));

export interface FeedRecovery {
  feedPatch: Partial<CommerceFeed>;
  factPatches: { id: string; patch: Pick<SalesFact, 'reportedAmount'> }[];
}

/** Simulated. The weeks the feed missed arrive, and reconciliation can read them. */
export function retryFeed(feed: CommerceFeed, facts: readonly SalesFact[], actorId: string): FeedRecovery {
  const waiting = facts.filter((f) => f.feedId === feed.id && f.reportedAmount === null);
  const recovered = waiting.reduce((total, f) => total + f.units, 0);
  return {
    feedPatch: {
      status: 'Healthy',
      lastError: undefined,
      lastRunAt: DEMO_NOW_ISO,
      lastSuccessAt: DEMO_NOW_ISO,
      rowCount: feed.rowCount + recovered,
      lastRunRows: recovered,
      retriedBy: actorId,
    },
    factPatches: waiting.map((f) => ({ id: f.id, patch: { reportedAmount: reportedFrom(f.warehouseAmount, f.id) } })),
  };
}

/* ------------------------------------------------------------------ */
/* Sales: the one weekly total                                         */
/* ------------------------------------------------------------------ */

export interface SalesFilter {
  brandIds?: readonly string[];
  productIds?: readonly string[];
  regionId?: string;
  channels?: readonly SalesChannel[];
}

export interface WeeklySalesTotal {
  weekStart: string;
  units: number;
  amount: number;
  currency: string;
}

export const toEnterpriseCurrency = (amount: number, currency: string): number => amount * usdPerUnit(currency);

export function salesInFilter(facts: readonly SalesFact[], filter: SalesFilter = {}): SalesFact[] {
  const { brandIds, productIds, regionId, channels } = filter;
  return facts.filter(
    (f) =>
      (!brandIds || brandIds.includes(f.brandId)) &&
      (!productIds || productIds.includes(f.productId)) &&
      (!regionId || f.regionId === regionId) &&
      (!channels || channels.includes(f.channel)),
  );
}

/**
 * Warehouse sales per week, oldest first. One currency stays as it is. Several convert
 * to the enterprise currency, so a total never adds euros to dollars.
 */
export function weeklySalesTotal(facts: readonly SalesFact[], filter: SalesFilter = {}): WeeklySalesTotal[] {
  const rows = salesInFilter(facts, filter);
  const currencies = new Set(rows.map((f) => f.currency));
  const currency = currencies.size === 1 ? rows[0].currency : ENTERPRISE_CURRENCY;
  const weeks = new Map<string, WeeklySalesTotal>();
  for (const fact of rows) {
    const week = weeks.get(fact.weekStart) ?? { weekStart: fact.weekStart, units: 0, amount: 0, currency };
    week.units += fact.units;
    week.amount += currencies.size === 1 ? fact.warehouseAmount : toEnterpriseCurrency(fact.warehouseAmount, fact.currency);
    weeks.set(fact.weekStart, week);
  }
  return [...weeks.values()]
    .map((w) => ({ ...w, amount: Math.round(w.amount) }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* FR-7.5.02 Product feed manager                                      */
/* ------------------------------------------------------------------ */

export const adPlatforms = (connectors: readonly Connector[]): Connector[] =>
  connectors.filter((c) => c.category === 'Ad platform');

export type ExclusionReason = 'Missing price' | 'Out of stock' | 'Below minimum stock' | 'Not on sale';

/** The price and availability checks. Empty means the item can go out. */
export function itemChecks(
  item: Pick<CatalogueItem, 'price' | 'stock'>,
  product: Pick<Product, 'status'> | undefined,
  minStock = 1,
): ExclusionReason[] {
  const reasons: ExclusionReason[] = [];
  if (item.price === null || !(item.price > 0)) reasons.push('Missing price');
  if (item.stock <= 0) reasons.push('Out of stock');
  else if (item.stock < minStock) reasons.push('Below minimum stock');
  if (product?.status !== 'Active') reasons.push('Not on sale');
  return reasons;
}

/** One item on one platform, as an active rule sends it. */
export interface FeedLine {
  id: string;
  ruleId: string;
  itemId: string;
  platformId: string;
  included: boolean;
  reasons: ExclusionReason[];
}

export function feedLines(
  items: readonly CatalogueItem[],
  rules: readonly CatalogueRule[],
  products: readonly Pick<Product, 'id' | 'status'>[],
): FeedLine[] {
  return rules
    .filter((rule) => rule.active)
    .flatMap((rule) =>
      items
        .filter((item) => item.productId === rule.productId)
        .map((item) => {
          const reasons = itemChecks(item, products.find((p) => p.id === item.productId), rule.minStock);
          return {
            id: `${rule.id}|${item.id}`,
            ruleId: rule.id,
            itemId: item.id,
            platformId: rule.platformId,
            included: reasons.length === 0,
            reasons,
          };
        }),
    );
}

export interface ExcludedItem {
  id: string;
  item: CatalogueItem;
  reasons: ExclusionReason[];
  /** The platforms it would otherwise go to. */
  platformIds: string[];
}

/** Everything held back. A missing price lists here even before a rule names the product. */
export function excludedItems(
  items: readonly CatalogueItem[],
  lines: readonly FeedLine[],
  products: readonly Pick<Product, 'id' | 'status'>[],
): ExcludedItem[] {
  return items.flatMap((item) => {
    const held = lines.filter((l) => l.itemId === item.id && !l.included);
    const reasons = [...new Set([...itemChecks(item, products.find((p) => p.id === item.productId)), ...held.flatMap((l) => l.reasons)])];
    return reasons.length === 0 ? [] : [{ id: item.id, item, reasons, platformIds: [...new Set(held.map((l) => l.platformId))] }];
  });
}

export interface PlatformFeed {
  id: string;
  name: string;
  included: number;
  excluded: number;
}

export function platformFeeds(platforms: readonly Connector[], lines: readonly FeedLine[]): PlatformFeed[] {
  return platforms.map((p) => {
    const own = lines.filter((l) => l.platformId === p.id);
    return { id: p.id, name: p.system, included: own.filter((l) => l.included).length, excluded: own.filter((l) => !l.included).length };
  });
}

export function catalogueBlockers(role: AppRole, heldBrandIds: readonly string[], brandId: string): string[] {
  if (!canConfigureCatalogue(role)) return ['Only a Campaign Manager, as e-commerce manager, can change the catalogue.'];
  return heldBrandIds.includes(brandId) ? [] : ['This brand is not assigned to you.'];
}

export function validatePrice(text: string): DraftErrors {
  if (text.trim() === '') return { price: 'Enter a price.' };
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? {} : { price: 'Enter a price above zero.' };
}

export interface RuleDraft {
  productId: string;
  platformId: string;
  minStock: string;
}

export const BLANK_RULE: RuleDraft = { productId: '', platformId: '', minStock: String(DEFAULT_MIN_STOCK) };

export function validateRuleDraft(draft: RuleDraft, rules: readonly CatalogueRule[]): DraftErrors {
  const stock = Number(draft.minStock);
  const taken = rules.some((r) => r.productId === draft.productId && r.platformId === draft.platformId);
  return {
    productId: draft.productId ? undefined : 'Choose a product.',
    platformId: !draft.platformId ? 'Choose an ad platform.' : taken ? 'A rule already sends this product to this platform.' : undefined,
    minStock: draft.minStock.trim() !== '' && Number.isInteger(stock) && stock >= 0 ? undefined : 'Enter a whole number, zero or more.',
  };
}

export function ruleFromDraft(draft: RuleDraft, brandId: string): Omit<CatalogueRule, 'id'> {
  return { brandId, productId: draft.productId, platformId: draft.platformId, minStock: Number(draft.minStock), active: true };
}

/* ------------------------------------------------------------------ */
/* FR-7.5.03 Reconciliation view                                       */
/* ------------------------------------------------------------------ */

export type ReconState = 'Within tolerance' | 'Flagged for review' | 'Reviewed' | 'Awaiting report';

/** One source's sales for one brand in one week, summed across its products. */
export interface ReconRow {
  id: string;
  brandId: string;
  source: string;
  channel: SalesChannel;
  regionId: string;
  weekStart: string;
  currency: string;
  warehouse: number;
  /** Null while any of the week's feeds has not delivered. */
  reported: number | null;
  difference: number | null;
  differencePct: number | null;
  aboveTolerance: boolean;
  state: ReconState;
  review?: ReconciliationReview;
}

/** Reported less warehouse, as an amount and as a percent of the warehouse. */
export function reconDifference(reported: number, warehouse: number): { amount: number; pct: number } {
  const amount = reported - warehouse;
  if (warehouse === 0) return { amount, pct: amount === 0 ? 0 : 100 };
  return { amount, pct: (amount / warehouse) * 100 };
}

/** Above, not at. Either direction counts. */
export const isAboveTolerance = (pct: number, tolerancePct: number = RECON_TOLERANCE_PCT): boolean => Math.abs(pct) > tolerancePct;

/** The storefront is the direct channel: nobody outside reports it, so it has nothing to compare. */
export function reconciliationRows(
  facts: readonly SalesFact[],
  reviews: readonly ReconciliationReview[],
  tolerancePct: number = RECON_TOLERANCE_PCT,
): ReconRow[] {
  const groups = new Map<string, SalesFact[]>();
  for (const fact of facts) {
    if (fact.channel === 'Storefront') continue;
    const key = `${fact.brandId}|${fact.source}|${fact.weekStart}`;
    groups.set(key, [...(groups.get(key) ?? []), fact]);
  }
  return [...groups.entries()].map(([id, group]) => {
    const [first] = group;
    const warehouse = group.reduce((total, f) => total + f.warehouseAmount, 0);
    const waiting = group.some((f) => f.reportedAmount === null);
    const reported = waiting ? null : group.reduce((total, f) => total + (f.reportedAmount as number), 0);
    const diff = reported === null ? null : reconDifference(reported, warehouse);
    const aboveTolerance = diff !== null && isAboveTolerance(diff.pct, tolerancePct);
    const review = reviews.find((r) => r.rowId === id);
    /* Report R27: a gap above tolerance is closed only once a second person confirms the review. */
    const flagged: ReconState = review?.confirmedByStakeholderId ? 'Reviewed' : 'Flagged for review';
    return {
      id,
      brandId: first.brandId,
      source: first.source,
      channel: first.channel,
      regionId: first.regionId,
      weekStart: first.weekStart,
      currency: first.currency,
      warehouse,
      reported,
      difference: diff?.amount ?? null,
      differencePct: diff?.pct ?? null,
      aboveTolerance,
      state: reported === null ? 'Awaiting report' : aboveTolerance ? flagged : 'Within tolerance',
      review,
    };
  });
}

const STATE_ORDER: Record<ReconState, number> = { 'Flagged for review': 0, 'Awaiting report': 1, Reviewed: 2, 'Within tolerance': 3 };

/** What needs a person first, then the newest week. */
export function sortReconRows(rows: readonly ReconRow[]): ReconRow[] {
  return [...rows].sort((a, b) => {
    const [left, right] = [a.weekStart, b.weekStart];
    return STATE_ORDER[a.state] - STATE_ORDER[b.state] || right.localeCompare(left, DEFAULT_LOCALE);
  });
}

export const flaggedRows = (rows: readonly ReconRow[]): ReconRow[] => rows.filter((r) => r.state === 'Flagged for review');

export function reviewBlockers(
  role: AppRole,
  heldBrandIds: readonly string[],
  row: Pick<ReconRow, 'brandId' | 'state'> & Partial<Pick<ReconRow, 'review'>>,
): string[] {
  if (!canReconcile(role)) return ['Only a Campaign Manager, as retail account manager, can record a review.'];
  if (!heldBrandIds.includes(row.brandId)) return ['This brand is not assigned to you.'];
  if (row.state !== 'Flagged for review') return ['This row is not waiting for a review.'];
  return row.review ? ['A review is recorded and waits for a second person to confirm it.'] : [];
}

export interface ReviewDraft {
  outcome: string;
  note: string;
}

export const BLANK_REVIEW: ReviewDraft = { outcome: '', note: '' };

export function validateReview(draft: ReviewDraft): DraftErrors {
  return {
    outcome: REVIEW_OUTCOMES.includes(draft.outcome as ReviewOutcome) ? undefined : 'Choose an outcome.',
    note: draft.note.trim() ? undefined : 'Say what you found.',
  };
}

export function reviewFrom(row: ReconRow, draft: ReviewDraft, actorId: string): Omit<ReconciliationReview, 'id'> {
  return {
    rowId: row.id,
    brandId: row.brandId,
    outcome: draft.outcome as ReviewOutcome,
    note: draft.note.trim(),
    reviewerStakeholderId: actorId,
    at: DEMO_NOW_ISO,
    difference: row.difference ?? 0,
    differencePct: row.differencePct ?? 0,
  };
}

/* ------------------------------------------------------------------ */
/* FR-7.5.04 Checkout event tracking                                   */
/* ------------------------------------------------------------------ */

type PlanSeed = Omit<TrackingPlanEntry, 'id'>;

/* The personas plan has no cart or checkout events, so these extend it. */
const COMMERCE_PLAN: readonly PlanSeed[] = [
  { name: 'cart_item_added', label: 'Cart item added', applies: 'B2C', properties: ['sku', 'quantity', 'basket_value'] },
  { name: 'cart_viewed', label: 'Cart viewed', applies: 'B2C', properties: ['items', 'basket_value'] },
  { name: 'checkout_started', label: 'Checkout started', applies: 'B2C', properties: ['items', 'basket_value'] },
  { name: 'delivery_option_selected', label: 'Delivery option selected', applies: 'B2C', properties: ['option', 'delivery_cost'] },
  { name: 'payment_submitted', label: 'Payment submitted', applies: 'B2C', properties: ['method', 'basket_value'] },
  { name: 'order_completed', label: 'Order completed', applies: 'B2C', properties: ['order_id', 'order_value'] },
  { name: 'promo_code_applied', label: 'Promo code applied', applies: 'B2C', properties: ['code', 'discount_value'] },
  { name: 'partner_quote_requested', label: 'Partner quote requested', applies: 'B2B', properties: ['sku', 'quantity', 'account_id'] },
  { name: 'partner_order_submitted', label: 'Partner order submitted', applies: 'B2B', properties: ['order_id', 'order_value', 'account_id'] },
  { name: 'partner_order_confirmed', label: 'Partner order confirmed', applies: 'B2B', properties: ['order_id', 'account_id'] },
  { name: 'partner_order_invoiced', label: 'Partner order invoiced', applies: 'B2B', properties: ['order_id', 'invoice_value'] },
];

/** The personas tracking plan, with the commerce events added after it. */
export function commercePlan(plan: readonly TrackingPlanEntry[]): TrackingPlanEntry[] {
  const added = COMMERCE_PLAN.map((entry, index) => ({
    ...entry,
    id: `TRK-${String(plan.length + index + 1).padStart(3, '0')}`,
    properties: [...entry.properties],
  }));
  return [...plan, ...added];
}

/** A B2C brand maps to B2C events and the shared ones, and so on. Mixed brands see all. */
export function mappableEntries(plan: readonly TrackingPlanEntry[], model: BusinessModel): TrackingPlanEntry[] {
  return plan.filter((entry) => model === 'mixed' || entry.applies === 'both' || entry.applies === model);
}

export const isMapped = (event: Pick<CheckoutEvent, 'mappedTo'>, plan: readonly TrackingPlanEntry[]): boolean =>
  planEntry(event.mappedTo, plan) !== undefined;

/** Listed for mapping. A mapping to a name the plan no longer holds counts as none. */
export const unmappedEvents = <T extends Pick<CheckoutEvent, 'mappedTo'>>(events: readonly T[], plan: readonly TrackingPlanEntry[]): T[] =>
  events.filter((e) => !isMapped(e, plan));

export const mappedEvents = <T extends Pick<CheckoutEvent, 'mappedTo'>>(events: readonly T[], plan: readonly TrackingPlanEntry[]): T[] =>
  events.filter((e) => isMapped(e, plan));

export interface EventCoverage {
  total: number;
  mapped: number;
  unmapped: number;
  totalVolume: number;
  /** Volume kept while its event waits for a mapping. Nothing is dropped. */
  heldVolume: number;
}

export function eventCoverage(events: readonly CheckoutEvent[], plan: readonly TrackingPlanEntry[]): EventCoverage {
  const held = unmappedEvents(events, plan);
  const volume = (rows: readonly CheckoutEvent[]): number => rows.reduce((total, e) => total + e.volume, 0);
  return {
    total: events.length,
    mapped: events.length - held.length,
    unmapped: held.length,
    totalVolume: volume(events),
    heldVolume: volume(held),
  };
}

export function mappingBlockers(role: AppRole, heldBrandIds: readonly string[], event: Pick<CheckoutEvent, 'brandId'>): string[] {
  if (!canMapEvents(role)) return ['Only a Campaign Manager, as e-commerce manager, can map an event.'];
  return heldBrandIds.includes(event.brandId) ? [] : ['This brand is not assigned to you.'];
}

export function validateMapping(name: string, plan: readonly TrackingPlanEntry[], model: BusinessModel): DraftErrors {
  if (!name) return { mappedTo: 'Choose a tracking plan event.' };
  const allowed = mappableEntries(plan, model).some((entry) => entry.name === name);
  return allowed ? {} : { mappedTo: 'That event is not in the tracking plan for this brand.' };
}

export function mapEvent(name: string, actorId: string): Pick<CheckoutEvent, 'mappedTo' | 'mappedBy' | 'mappedAt'> {
  return { mappedTo: name, mappedBy: actorId, mappedAt: DEMO_NOW_ISO };
}

/* ------------------------------------------------------------------ */
/* Orders: per individual and per account                              */
/* ------------------------------------------------------------------ */

export interface BuyerRow {
  id: string;
  individualId: string;
  brandId: string;
  orders: number;
  units: number;
  spend: number;
  currency: string;
  /** ISO date */
  lastOrderOn: string;
}

const buyerOf = (id: string, merges: readonly MergeRecord[]): string => survivorOfMerged(id, merges) ?? id;

/** One row per person and brand. A merged profile's purchases follow its survivor. */
export function buyerRows(purchases: readonly PurchaseRecord[], merges: readonly MergeRecord[]): BuyerRow[] {
  const rows = new Map<string, BuyerRow>();
  for (const purchase of purchases) {
    const individualId = buyerOf(purchase.individualId, merges);
    const id = `${individualId}|${purchase.brandId}`;
    const row = rows.get(id) ?? {
      id,
      individualId,
      brandId: purchase.brandId,
      orders: 0,
      units: 0,
      spend: 0,
      currency: purchase.currency,
      lastOrderOn: purchase.orderedOn,
    };
    row.orders += 1;
    row.units += purchase.units;
    row.spend += purchase.amount;
    if (purchase.orderedOn > row.lastOrderOn) row.lastOrderOn = purchase.orderedOn;
    rows.set(id, row);
  }
  return [...rows.values()];
}

/** One person's purchases with one brand, newest first. */
export function purchaseHistory(
  purchases: readonly PurchaseRecord[],
  row: Pick<BuyerRow, 'individualId' | 'brandId'>,
  merges: readonly MergeRecord[],
): PurchaseRecord[] {
  return purchases
    .filter((p) => p.brandId === row.brandId && buyerOf(p.individualId, merges) === row.individualId)
    .sort((a, b) => b.orderedOn.localeCompare(a.orderedOn, DEFAULT_LOCALE));
}

/* ------------------------------------------------------------------ */
/* KPI tiles                                                           */
/* ------------------------------------------------------------------ */

const SIMULATED_FEED = 'Simulated feeds';

const shared = (periodLabel: string, lastRefreshAt: string | null) =>
  ({ trend: null, confidence: 'Modelled', periodLabel, lastRefreshAt, sourceLabel: SIMULATED_FEED, stale: false }) as const;

const newest = (values: readonly string[]): string | null =>
  values.reduce<string | null>((max, value) => (max === null || value > max ? value : max), null);

const pctText = (part: number, whole: number): string => `${(whole === 0 ? 0 : (part / whole) * 100).toFixed(1)}%`;

export function feedTiles(rows: readonly FeedStatusRow[]): GovernedTileView[] {
  const healthy = rows.filter((r) => r.status === 'Healthy').length;
  const failed = failedFeeds(rows).length;
  const base = shared(`As of ${fmtDateShort(TODAY)}`, newest(rows.map((r) => r.lastRunAt)));
  return [
    {
      ...base,
      name: 'Healthy feeds',
      definition: 'Storefront, marketplace, retailer and partner feeds in scope whose latest run succeeded on time.',
      unitLabel: `${healthy} of ${plural(rows.length, 'feed')}`,
      valueText: pctText(healthy, rows.length),
      targetText: '100.0%',
      status: failed > 0 ? 'Off track' : 'On track',
    },
    {
      ...base,
      name: 'Failed feeds',
      definition: 'Feeds in scope whose latest run failed. Each shows its last successful sync and a retry.',
      unitLabel: 'feeds',
      valueText: String(failed),
      targetText: '0',
      status: failed > 0 ? 'Off track' : 'On track',
    },
    {
      ...base,
      name: 'Rows received',
      definition: 'Rows loaded so far across the feeds in scope.',
      unitLabel: 'rows',
      valueText: fmtCompact(rows.reduce((total, r) => total + r.rowCount, 0)),
      status: 'No target',
    },
  ];
}

export function reconTiles(rows: readonly ReconRow[], facts: readonly SalesFact[]): GovernedTileView[] {
  const weeks = weeklySalesTotal(facts);
  const latest = weeks[weeks.length - 1];
  const compared = rows.filter((r) => r.reported !== null);
  const usd = (pick: (row: ReconRow) => number): number =>
    compared.reduce((total, r) => total + toEnterpriseCurrency(pick(r), r.currency), 0);
  const net = reconDifference(usd((r) => r.reported ?? 0), usd((r) => r.warehouse));
  const flagged = flaggedRows(rows).length;
  const window = weeks.length === 0 ? 'No weeks in scope' : `${plural(weeks.length, 'week')} to ${fmtDateShort(plusDays(latest.weekStart, 6))}`;
  const base = shared(window, weeks.length === 0 ? null : `${plusDays(latest.weekStart, 7)}T06:00:00Z`);
  return [
    {
      ...base,
      name: 'Warehouse sales',
      definition: 'Warehouse sales in the last full week, the book of record for every feed in scope. Several currencies convert at an illustrative rate.',
      unitLabel: latest ? `per week, ${latest.currency}` : 'per week',
      valueText: latest ? fmtMoney(latest.amount, latest.currency) : 'No figure',
      valueHint: latest ? moneyHint(latest.amount, latest.currency) : undefined,
      periodLabel: latest ? `Week of ${fmtDateShort(latest.weekStart)}` : 'No weeks in scope',
      status: 'No target',
    },
    {
      ...base,
      name: 'Net difference',
      definition: 'Reported sales less warehouse sales, as a percent of warehouse sales, across every week and source that has reported.',
      unitLabel: 'percent of warehouse sales',
      valueText: compared.length === 0 ? 'No figure' : fmtChange(net.pct),
      targetText: `within ${RECON_TOLERANCE_PCT.toFixed(1)}%`,
      status: compared.length === 0 ? 'No data yet' : isAboveTolerance(net.pct) ? 'Off track' : 'On track',
    },
    {
      ...base,
      name: 'Flagged for review',
      definition: `Weeks and sources more than ${RECON_TOLERANCE_PCT.toFixed(1)}% from the warehouse with no review recorded.`,
      unitLabel: 'weeks and sources',
      valueText: String(flagged),
      targetText: '0',
      status: flagged > 0 ? 'At risk' : 'On track',
    },
  ];
}

export function eventTiles(coverage: EventCoverage, events: readonly CheckoutEvent[]): GovernedTileView[] {
  const base = shared('7 days to ' + fmtDateShort(TODAY), newest(events.map((e) => e.lastSeenAt)));
  return [
    {
      ...base,
      name: 'Events mapped',
      definition: 'Cart, checkout and partner order events with a tracking plan event behind them.',
      unitLabel: `${coverage.mapped} of ${plural(coverage.total, 'event')}`,
      valueText: pctText(coverage.mapped, coverage.total),
      targetText: '100.0%',
      status: coverage.unmapped > 0 ? 'At risk' : 'On track',
    },
    {
      ...base,
      name: 'Volume held for mapping',
      definition: 'Events received with no mapping yet. They are kept, not dropped, and count once they are mapped.',
      unitLabel: `events received, of ${fmtCompact(coverage.totalVolume)}`,
      valueText: fmtCompact(coverage.heldVolume),
      targetText: '0',
      status: coverage.heldVolume > 0 ? 'At risk' : 'On track',
    },
  ];
}

/** SC-07: B2C counts individuals, B2B counts accounts, and each tile says which. */
export function orderTiles(buyers: readonly BuyerRow[], orders: readonly PartnerOrder[], view: SalesView): GovernedTileView[] {
  const base = shared(`120 days to ${fmtDateShort(TODAY)}`, newest([...buyers.map((b) => b.lastOrderOn), ...orders.map((o) => o.orderedOn)]));
  const consumer: GovernedTileView = {
    ...base,
    name: 'Buyers',
    definition: 'People with at least one purchase in the period, counted once per brand.',
    unitLabel: 'per individual',
    valueText: String(new Set(buyers.map((b) => b.id)).size),
    status: 'No target',
  };
  const partner: GovernedTileView = {
    ...base,
    name: 'Ordering accounts',
    definition: 'Accounts with at least one partner or CRM order in the period.',
    unitLabel: 'per account',
    valueText: String(new Set(orders.map((o) => o.accountId)).size),
    status: 'No target',
  };
  return [...(view.consumer ? [consumer] : []), ...(view.partner ? [partner] : [])];
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

const pad = (value: number, width = 3): string => String(value).padStart(width, '0');
const hoursAgo = (hours: number): string => new Date(DEMO_NOW_MS - hours * 3_600_000).toISOString();
const between = (key: string, low: number, high: number): number => low + Math.floor(stableFraction(key) * (high - low + 1));

/** Mondays, oldest first, ending at the last full week. */
export const SALES_WEEK_STARTS: readonly string[] = Array.from({ length: SALES_WEEKS }, (_, index) =>
  plusDays(LAST_FEED_WEEK, -7 * (SALES_WEEKS - 1 - index)),
);

const WEEKLY_UNITS: Record<SalesChannel, readonly [number, number]> = {
  Storefront: [150, 700],
  Retailer: [200, 900],
  Marketplace: [80, 350],
  'Partner orders': [4, 18],
  'CRM orders': [2, 9],
};

/** The size of the seeded difference. Everything else stays within 1.2%. */
const SEEDED_OVERAGE = 1.056;

interface SalesSource {
  kind: FeedKind;
  source: string;
  schedule: string;
  regionId: string;
}

/** Offers and partner sales run in the thousands, consumer prices in the hundreds. */
const listPrice = (offer: Offer, consumer: boolean): number => {
  const fraction = stableFraction(`price-${offer.id}`);
  return consumer ? Math.round(30 + fraction * 470) - 0.01 : Math.round(4 + fraction * 46) * 1000;
};

function sourcesFor(brandName: string, model: BusinessModel, retailers: readonly string[], regionIds: readonly string[]): SalesSource[] {
  const list: Omit<SalesSource, 'regionId'>[] = [];
  if (showsHouseholds(model)) {
    list.push(...retailers.map((source) => ({ kind: 'Retailer' as const, source, schedule: 'Daily' })));
    list.push({ kind: 'Marketplace', source: `${brandName} marketplace store`, schedule: 'Every 6 hours' });
  }
  if (showsAccounts(model)) {
    list.push({ kind: 'Partner orders', source: `${brandName} channel partners`, schedule: 'Daily' });
    list.push({ kind: 'CRM orders', source: `${brandName} CRM orders`, schedule: 'Hourly' });
  }
  return list.map((s, index) => ({ ...s, regionId: regionIds[index % regionIds.length] }));
}

/**
 * Which offer has no price and which has no stock. Both sit on products that are on
 * sale, so each is excluded for that reason alone, and a consumer brand keeps an offer
 * that does go out wherever it has one to spare.
 */
function heldBackOffers(
  offers: readonly Offer[],
  products: readonly Product[],
  consumer: (brandId: string) => boolean,
): { noPrice?: Offer; outOfStock?: Offer } {
  const brandOf = (offer: Offer): string => products.find((p) => p.id === offer.productId)?.brandId ?? '';
  const active = offers.filter((o) => products.find((p) => p.id === o.productId)?.status === 'Active');
  const others = (offer: Offer, without?: Offer): number =>
    active.filter((o) => o !== offer && o !== without && brandOf(o) === brandOf(offer)).length;
  const noPrice =
    active.find((o) => consumer(brandOf(o)) && others(o) > 0) ??
    [...active].reverse().find((o) => !consumer(brandOf(o))) ??
    active[active.length - 1];
  const outOfStock = active.find(
    (o) => noPrice && brandOf(o) !== brandOf(noPrice) && (!consumer(brandOf(o)) || others(o, noPrice) > 0),
  );
  return { noPrice, outOfStock };
}

type EventRow = readonly [sourceName: string, stage: EventStage, mappedTo: string];

const CONSUMER_EVENTS: readonly EventRow[] = [
  ['sf.cart.add', 'Cart', 'cart_item_added'],
  ['sf.cart.view', 'Cart', 'cart_viewed'],
  ['sf.checkout.begin', 'Checkout', 'checkout_started'],
  ['sf.checkout.delivery', 'Checkout', 'delivery_option_selected'],
  ['sf.checkout.pay', 'Checkout', 'payment_submitted'],
  ['sf.checkout.complete', 'Checkout', 'order_completed'],
  ['sf.cart.promo_code', 'Cart', ''],
];

const PARTNER_EVENTS: readonly EventRow[] = [
  ['portal.quote.request', 'Partner order', 'partner_quote_requested'],
  ['portal.order.submit', 'Partner order', 'partner_order_submitted'],
  ['portal.order.confirm', 'Partner order', 'partner_order_confirmed'],
  ['portal.order.invoice', 'Partner order', ''],
];

interface SeedContext {
  edb: EnterpriseDB;
  priceOf: (productId: string) => number;
  volumeOf: (productId: string) => number;
  currencyOfBrand: (brandId: string) => string;
  retailers: readonly string[];
  storefrontName: string;
}

function buildPurchases(
  relationships: readonly BrandRelationship[],
  individuals: readonly Individual[],
  db: SeedDB,
  ctx: SeedContext,
): PurchaseRecord[] {
  const purchases: PurchaseRecord[] = [];
  const onSale = new Set(ctx.edb.products.filter((p) => p.status === 'Active').map((p) => p.id));
  for (const relation of relationships) {
    const { productId, brandId } = relation;
    if (relation.kind === 'account-contact' || !productId || !onSale.has(productId)) continue;
    const brandName = brandLabel(db.brands, brandId);
    const regionId = individuals.find((p) => p.id === relation.individualId)?.regionId ?? '';
    const count = between(`orders-${relation.id}`, 1, 3);
    for (let n = 0; n < count; n += 1) {
      const key = `${relation.id}-${n}`;
      const units = between(`units-${key}`, 1, 2);
      const route = purchases.length % 3;
      purchases.push({
        id: `PUR-${pad(purchases.length + 1, 4)}`,
        individualId: relation.individualId,
        brandId,
        productId,
        regionId,
        channel: route === 0 ? 'Storefront' : route === 1 ? 'Retailer' : 'Marketplace',
        source:
          route === 0 ? ctx.storefrontName : route === 1 ? ctx.retailers[purchases.length % ctx.retailers.length] : `${brandName} marketplace store`,
        orderedOn: plusDays(TODAY, -between(`day-${key}`, 3, 120)),
        units,
        amount: Math.round(ctx.priceOf(productId) * units),
        currency: ctx.currencyOfBrand(brandId),
      });
    }
  }
  return purchases;
}

function buildPartnerOrders(accounts: readonly Account[], db: SeedDB, sellingBrandIds: readonly string[], ctx: SeedContext): PartnerOrder[] {
  const orders: PartnerOrder[] = [];
  for (const brandId of sellingBrandIds) {
    if (!showsAccounts(businessModelOf(brandId, ctx.edb))) continue;
    const brandName = brandLabel(db.brands, brandId);
    const products = ctx.edb.products.filter((p) => p.brandId === brandId && p.status === 'Active');
    for (const account of accounts.filter((a) => a.brandIds.includes(brandId))) {
      const count = between(`partner-${brandId}-${account.id}`, 1, 2);
      for (let n = 0; n < count; n += 1) {
        const key = `${brandId}-${account.id}-${n}`;
        const product = products[orders.length % products.length];
        const units = between(`units-${key}`, 1, 6) * ctx.volumeOf(product.id);
        const partner = orders.length % 3 !== 0;
        orders.push({
          id: `PTO-${pad(orders.length + 1)}`,
          accountId: account.id,
          brandId,
          productId: product.id,
          businessUnitId: account.businessUnitId,
          regionId: account.regionId,
          channel: partner ? 'Partner orders' : 'CRM orders',
          source: partner ? `${brandName} channel partners` : `${brandName} CRM orders`,
          orderedOn: plusDays(TODAY, -between(`day-${key}`, 3, 120)),
          units,
          amount: Math.round(ctx.priceOf(product.id) * units),
          currency: ctx.currencyOfBrand(brandId),
        });
      }
    }
  }
  return orders;
}

function buildEvents(db: SeedDB, sellingBrandIds: readonly string[], edb: EnterpriseDB): CheckoutEvent[] {
  const events: CheckoutEvent[] = [];
  for (const brandId of sellingBrandIds) {
    const model = businessModelOf(brandId, edb);
    const rows = [...(showsHouseholds(model) ? CONSUMER_EVENTS : []), ...(showsAccounts(model) ? PARTNER_EVENTS : [])];
    for (const [sourceName, stage, mappedTo] of rows) {
      const key = `${brandId}-${sourceName}`;
      events.push({
        id: `CKE-${pad(events.length + 1)}`,
        brandId,
        sourceName,
        stage,
        volume: stage === 'Partner order' ? between(`volume-${key}`, 40, 400) : between(`volume-${key}`, 1_200, 42_000),
        lastSeenAt: hoursAgo(between(`seen-${key}`, 1, 20)),
        mappedTo,
      });
    }
  }
  return events;
}

function build(pack: DemoPackId): CommerceSeed {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const customer = getCustomerDataSeed(pack);
  const { accounts } = getAccountsSeed(pack);
  const retailers = [...new Set(getConnectorsSeed(pack).retailSources.map((s) => s.retailer))];
  const storefront = customer.connectors.find((c) => c.id === STOREFRONT_CONNECTOR_ID);
  const platforms = adPlatforms(customer.connectors);

  const modelOf = (brandId: string): BusinessModel => businessModelOf(brandId, edb);
  const consumer = (brandId: string): boolean => showsHouseholds(modelOf(brandId));
  const currencyOfBrand = (brandId: string): string =>
    edb.brandProfiles.find((b) => b.brandId === brandId)?.reportingCurrency ?? ENTERPRISE_CURRENCY;
  const activeOf = (brandId: string): Product[] => edb.products.filter((p) => p.brandId === brandId && p.status === 'Active');
  const illustrativePrice = (productId: string): number => {
    const offer = edb.offers.find((o) => o.productId === productId);
    const product = edb.products.find((p) => p.id === productId);
    return offer && product ? listPrice(offer, consumer(product.brandId)) : 0;
  };
  /* ATTR-002. A product with a known average price sells at it. */
  const priceOf = (productId: string): number =>
    edb.products.find((p) => p.id === productId)?.averagePrice ?? illustrativePrice(productId);
  /**
   * Weekly and trade volumes are sized for the illustrative price. A product sold at its
   * real, lower price moves that many times more units, so its sales value holds; a
   * shopper's own basket is not scaled.
   */
  const volumeOf = (productId: string): number => {
    const real = edb.products.find((p) => p.id === productId)?.averagePrice;
    return real ? Math.max(1, Math.round(illustrativePrice(productId) / real)) : 1;
  };
  const regionsOf = (brandId: string): string[] => {
    const held = [...new Set(db.campaigns.filter((c) => c.brandId === brandId).flatMap((c) => c.regionIds))];
    return held.length > 0 ? held : db.regions.map((r) => r.id);
  };

  /* A brand with nothing on sale has no sales to feed: a corporate brand, say. */
  const selling = db.brands.filter((b) => activeOf(b.id).length > 0);
  const sellingIds = selling.map((b) => b.id);
  const sourcesOf = new Map(selling.map((b) => [b.id, sourcesFor(b.name, modelOf(b.id), retailers, regionsOf(b.id))]));

  /* The failed feed sits on a consumer brand. The flagged row sits on a brand the
     Campaign Manager holds, so the person who reconciles can reach it on every pack. */
  const failedBrandId = sellingIds.find(consumer) ?? sellingIds[0];
  const failedSource = sourcesOf.get(failedBrandId)?.[1]?.source;
  const failedProductId = activeOf(failedBrandId)[0]?.id;
  const delayedSource = sourcesOf.get(failedBrandId)?.[2]?.source;
  const held = db.stakeholders.find((s) => s.role === RETAIL_ACCOUNT_MANAGER_ROLE)?.brandIds ?? [];
  const flaggedBrandId = held.find((id) => sellingIds.includes(id)) ?? sellingIds[0];
  const flaggedSource = sourcesOf.get(flaggedBrandId)?.find((s) => s.source !== failedSource)?.source;
  const flaggedWeek = plusDays(LAST_FEED_WEEK, -7);

  const feeds: CommerceFeed[] = [];
  const salesFacts: SalesFact[] = [];
  const addFact = (fact: Omit<SalesFact, 'id'>): void => {
    salesFacts.push({ ...fact, id: `SLF-${pad(salesFacts.length + 1, 4)}` });
  };
  const unitsFor = (channel: SalesChannel, key: string): number => between(key, WEEKLY_UNITS[channel][0], WEEKLY_UNITS[channel][1]);

  for (const brand of selling) {
    const currency = currencyOfBrand(brand.id);
    for (const product of activeOf(brand.id)) {
      if (consumer(brand.id) && storefront) {
        const regionIds = regionsOf(brand.id);
        SALES_WEEK_STARTS.forEach((weekStart, index) => {
          const units = unitsFor('Storefront', `${product.id}-${weekStart}`) * volumeOf(product.id);
          const warehouseAmount = Math.round(units * priceOf(product.id));
          addFact({
            feedId: storefront.id,
            channel: 'Storefront',
            source: storefront.name,
            brandId: brand.id,
            productId: product.id,
            regionId: regionIds[index % regionIds.length],
            weekStart,
            units,
            warehouseAmount,
            reportedAmount: warehouseAmount,
            currency,
          });
        });
      }
      for (const source of sourcesOf.get(brand.id) ?? []) {
        const id = `CMF-${pad(feeds.length + 1)}`;
        const failed = brand.id === failedBrandId && source.source === failedSource && product.id === failedProductId;
        const delayed = brand.id === failedBrandId && source.source === delayedSource && product.id === failedProductId;
        const lastGood = `${plusDays(LAST_FEED_WEEK, -7)}T06:00:00Z`;
        const weeks = SALES_WEEK_STARTS.map((weekStart) => {
          const key = `${id}-${weekStart}`;
          const units = unitsFor(source.kind, key) * volumeOf(product.id);
          const warehouseAmount = Math.round(units * priceOf(product.id));
          const waiting = failed && plusDays(weekStart, 7) > lastGood.slice(0, 10);
          const overage = brand.id === flaggedBrandId && source.source === flaggedSource && weekStart === flaggedWeek;
          const reportedAmount = waiting ? null : overage ? Math.round(warehouseAmount * SEEDED_OVERAGE) : reportedFrom(warehouseAmount, key);
          return { units, warehouseAmount, reportedAmount, weekStart };
        });
        for (const week of weeks) {
          addFact({
            ...week,
            feedId: id,
            channel: source.kind,
            source: source.source,
            brandId: brand.id,
            productId: product.id,
            regionId: source.regionId,
            currency,
          });
        }
        const delivered = weeks.filter((w) => w.reportedAmount !== null);
        const lastRun = hoursAgo(between(`run-${id}`, 1, 6));
        feeds.push({
          id,
          brandId: brand.id,
          productId: product.id,
          regionId: source.regionId,
          kind: source.kind,
          source: source.source,
          schedule: source.schedule,
          status: failed ? 'Failed' : delayed ? 'Delayed' : 'Healthy',
          lastRunAt: failed ? hoursAgo(3) : delayed ? hoursAgo(9) : lastRun,
          lastSuccessAt: failed ? lastGood : delayed ? hoursAgo(30) : lastRun,
          lastError: failed ? 'The retailer refused the last two sales deliveries.' : undefined,
          rowCount: delivered.reduce((total, w) => total + w.units, 0),
          lastRunRows: failed ? 0 : (delivered[delivered.length - 1]?.units ?? 0),
        });
      }
    }
  }

  const { noPrice, outOfStock } = heldBackOffers(edb.offers, edb.products, consumer);
  const regionIds = db.regions.map((r) => r.id);
  const catalogue: CatalogueItem[] = edb.offers.flatMap((offer, index) => {
    const product = edb.products.find((p) => p.id === offer.productId);
    if (!product) return [];
    const regionId = offerRegionId(offer.sku, regionIds);
    /* Report R05 and the currency theme: an offer on the company's price list is priced as
       the list prices it, in its market's currency (SKU-SD-IN-750 at ₹199, not in euros). */
    const listed = listPriceOf(pack, offer.sku);
    const seeded = listed?.price ?? product.averagePrice ?? listPrice(offer, consumer(product.brandId));
    return [
      {
        id: `CTL-${pad(index + 1)}`,
        offerId: offer.id,
        productId: product.id,
        brandId: product.brandId,
        name: offer.name,
        sku: offer.sku,
        ...(regionId ? { regionId } : {}),
        price: offer === noPrice ? null : seeded,
        currency: listed?.currency ?? currencyOfBrand(product.brandId),
        stock: offer === outOfStock ? 0 : between(`stock-${offer.id}`, 40, 900),
        ...(seeded > 0 ? { referencePrice: seeded } : {}),
      },
    ];
  });

  /* Consumer products go to every ad platform, B2B products to search alone. */
  const search = platforms[platforms.length - 1];
  const rules: CatalogueRule[] = edb.products
    .filter((p) => edb.offers.some((o) => o.productId === p.id))
    .flatMap((product) => (consumer(product.brandId) ? platforms : [search]).map((platform) => ({ product, platform })))
    .map(({ product, platform }, index) => ({
      id: `CRL-${pad(index + 1)}`,
      brandId: product.brandId,
      productId: product.id,
      platformId: platform.id,
      minStock: DEFAULT_MIN_STOCK,
      active: true,
    }));

  const ctx: SeedContext = { edb, priceOf, volumeOf, currencyOfBrand, retailers, storefrontName: storefront?.name ?? 'Storefront' };
  return {
    feeds,
    catalogue,
    rules,
    salesFacts,
    reviews: [],
    trackingPlan: commercePlan(getPersonasSeed(pack).trackingPlan),
    checkoutEvents: buildEvents(db, sellingIds, edb),
    purchases: buildPurchases(customer.relationships, customer.individuals, db, ctx),
    partnerOrders: buildPartnerOrders(accounts, db, sellingIds, ctx),
  };
}

const cache = new Map<DemoPackId, CommerceSeed>();

export function getCommerceSeed(pack: DemoPackId = activeDemoPackId()): CommerceSeed {
  const cached = cache.get(pack);
  if (cached) return cached;
  const built = build(pack);
  cache.set(pack, built);
  return built;
}

/** Every link in this module's seed. Empty means healthy. */
export function assertCommerceLinks(
  seed: CommerceSeed,
  db: Pick<SeedDB, 'brands' | 'regions'>,
  edb: Pick<EnterpriseDB, 'products' | 'offers'>,
  people: readonly Pick<Individual, 'id'>[],
  accounts: readonly Pick<Account, 'id'>[],
  connectors: readonly Pick<Connector, 'id'>[],
): string[] {
  const problems: string[] = [];
  const brands = new Set(db.brands.map((b) => b.id));
  const regions = new Set(db.regions.map((r) => r.id));
  const products = new Set(edb.products.map((p) => p.id));
  const offers = new Set(edb.offers.map((o) => o.id));
  const individuals = new Set(people.map((p) => p.id));
  const accountIds = new Set(accounts.map((a) => a.id));
  const connectorIds = new Set(connectors.map((c) => c.id));
  const feedIds = new Set(seed.feeds.map((f) => f.id));
  const checkBrandProduct = (row: { id: string; brandId: string; productId: string }): void => {
    if (!brands.has(row.brandId)) problems.push(`${row.id} -> brand`);
    if (!products.has(row.productId)) problems.push(`${row.id} -> product`);
  };
  for (const feed of seed.feeds) {
    checkBrandProduct(feed);
    if (!regions.has(feed.regionId)) problems.push(`${feed.id} -> region`);
  }
  for (const fact of seed.salesFacts) {
    checkBrandProduct(fact);
    if (!regions.has(fact.regionId)) problems.push(`${fact.id} -> region`);
    if (!feedIds.has(fact.feedId) && !connectorIds.has(fact.feedId)) problems.push(`${fact.id} -> feed`);
  }
  for (const item of seed.catalogue) {
    checkBrandProduct(item);
    if (!offers.has(item.offerId)) problems.push(`${item.id} -> offer`);
  }
  for (const rule of seed.rules) {
    checkBrandProduct(rule);
    if (!connectorIds.has(rule.platformId)) problems.push(`${rule.id} -> platform`);
  }
  for (const event of seed.checkoutEvents) {
    if (!brands.has(event.brandId)) problems.push(`${event.id} -> brand`);
    if (event.mappedTo && !planEntry(event.mappedTo, seed.trackingPlan)) problems.push(`${event.id} -> ${event.mappedTo}`);
  }
  for (const purchase of seed.purchases) {
    checkBrandProduct(purchase);
    if (!individuals.has(purchase.individualId)) problems.push(`${purchase.id} -> person`);
  }
  for (const order of seed.partnerOrders) {
    checkBrandProduct(order);
    if (!accountIds.has(order.accountId)) problems.push(`${order.id} -> account`);
  }
  return problems;
}
