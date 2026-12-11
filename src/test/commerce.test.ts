/**
 * M7.5 Commerce and Retail Sales Connectors: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block.
 */

import { usdPerUnit } from '@/lib/money';
import { createElement as h, useEffect, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB, showsAccounts, showsHouseholds } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import {
  COMMERCE_COLLECTIONS,
  COMMERCE_TABS,
  DATA_ENGINEER_ROLE,
  ECOMMERCE_MANAGER_ROLE,
  RECON_TOLERANCE_PCT,
  RECONCILIATION_VIEWER_ROLE,
  RETAIL_ACCOUNT_MANAGER_ROLE,
  SALES_WEEK_STARTS,
  STOREFRONT_CONNECTOR_ID,
  adPlatforms,
  assertCommerceLinks,
  buyerRows,
  canConfigureCatalogue,
  canMaintainFeeds,
  canMapEvents,
  canReconcile,
  catalogueBlockers,
  commerceBrandIds,
  commercePlan,
  commerceTabs,
  eventCoverage,
  excludedItems,
  failedFeeds,
  feedLines,
  feedRetryBlockers,
  feedStatusRows,
  feedTiles,
  flaggedRows,
  getCommerceSeed,
  inCommerceScope,
  isAboveTolerance,
  isMapped,
  itemChecks,
  mapEvent,
  mappableEntries,
  mappedEvents,
  mappingBlockers,
  orderTiles,
  platformFeeds,
  purchaseHistory,
  reconDifference,
  reconTiles,
  reconciliationRows,
  retryFeed,
  reviewBlockers,
  reviewFrom,
  ruleFromDraft,
  salesInFilter,
  salesViewOf,
  sortReconRows,
  sourceWord,
  storefrontFor,
  unmappedEvents,
  validateMapping,
  validatePrice,
  validateReview,
  validateRuleDraft,
  weeklySalesTotal,
  type CatalogueItem,
  type CatalogueRule,
  type CheckoutEvent,
  type CommerceFeed,
  type PurchaseRecord,
  type ReconciliationReview,
  type SalesFact,
} from '@/data/enterprise/commerce';
import { DATA_COLLECTIONS, getCustomerDataSeed, type Connector } from '@/data/enterprise/customerData';
import type { MergeRecord } from '@/data/enterprise/customers';
import { INTEGRATION_COLLECTIONS, getIntegrationsSeed, runsOf, type ConnectorRun } from '@/data/enterprise/integrations';
import { getPersonasSeed, planEntry } from '@/data/enterprise/personas';
import { ENTERPRISE_CURRENCY } from '@/data/enterprise/scorecard';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { fmtStamp } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import CommercePage from '@/pages/CommercePage';
import IntegrationsPage from '@/pages/IntegrationsPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const fact = (patch: Partial<SalesFact>): SalesFact => ({
  id: 'F',
  feedId: 'CMF-001',
  channel: 'Retailer',
  source: 'Shop',
  brandId: 'B1',
  productId: 'P1',
  regionId: 'R1',
  weekStart: '2026-08-03',
  units: 10,
  warehouseAmount: 1000,
  reportedAmount: 1000,
  currency: 'USD',
  ...patch,
});

const item = (patch: Partial<CatalogueItem>): CatalogueItem => ({
  id: 'I1',
  offerId: 'O1',
  productId: 'P1',
  brandId: 'B1',
  name: 'Item',
  sku: 'SKU',
  price: 10,
  currency: 'USD',
  stock: 100,
  ...patch,
});

const rule = (patch: Partial<CatalogueRule>): CatalogueRule => ({
  id: 'R1',
  brandId: 'B1',
  productId: 'P1',
  platformId: 'CON-007',
  minStock: 5,
  active: true,
  ...patch,
});

const event = (patch: Partial<CheckoutEvent>): CheckoutEvent => ({
  id: 'E1',
  brandId: 'B1',
  sourceName: 'sf.cart.add',
  stage: 'Cart',
  volume: 10,
  lastSeenAt: DEMO_NOW_ISO,
  mappedTo: '',
  ...patch,
});

describe.each(PACKS)('M7.5 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const customer = getCustomerDataSeed(pack);
  const seed = getCommerceSeed(pack);
  const rows = reconciliationRows(seed.salesFacts, seed.reviews);
  const lines = feedLines(seed.catalogue, seed.rules, edb.products);
  const excluded = excludedItems(seed.catalogue, lines, edb.products);
  const selling = db.brands.filter((b) => edb.products.some((p) => p.brandId === b.id && p.status === 'Active'));
  const model = (id: string) => businessModelOf(id, edb);

  it('links every record to its pack', () => {
    expect(assertCommerceLinks(seed, db, edb, customer.individuals, getAccountsSeed(pack).accounts, customer.connectors)).toEqual([]);
  });

  it('memoises per pack', () => {
    expect(getCommerceSeed(pack)).toBe(seed);
  });

  it('holds every feed per brand and product', () => {
    for (const feed of seed.feeds) {
      const product = edb.products.find((p) => p.id === feed.productId);
      expect(product?.brandId).toBe(feed.brandId);
      expect(product?.status).toBe('Active');
    }
    for (const brand of selling) expect(seed.feeds.some((f) => f.brandId === brand.id)).toBe(true);
  });

  it('reads B2B as CRM and partner orders and B2C as marketplace and retail', () => {
    for (const brand of selling) {
      const kinds = new Set(seed.feeds.filter((f) => f.brandId === brand.id).map((f) => f.kind));
      expect(kinds.has('Retailer')).toBe(showsHouseholds(model(brand.id)));
      expect(kinds.has('Marketplace')).toBe(showsHouseholds(model(brand.id)));
      expect(kinds.has('Partner orders')).toBe(showsAccounts(model(brand.id)));
      expect(kinds.has('CRM orders')).toBe(showsAccounts(model(brand.id)));
    }
  });

  it('seeds exactly one failed retailer feed, on a consumer brand, with a last good sync', () => {
    const failed = seed.feeds.filter((f) => f.status === 'Failed');
    expect(failed).toHaveLength(1);
    expect(failed[0].kind).toBe('Retailer');
    expect(showsHouseholds(model(failed[0].brandId))).toBe(true);
    expect(failed[0].lastError).toBeTruthy();
    expect(Date.parse(failed[0].lastSuccessAt)).toBeLessThan(Date.parse(failed[0].lastRunAt));
  });

  it('reads the storefront from the connector, which starts failed', () => {
    const storefront = customer.connectors.find((c) => c.id === STOREFRONT_CONNECTOR_ID) as Connector;
    expect(storefront.category).toBe('Commerce');
    expect(storefront.status).toBe('Failed');
    expect(seed.feeds.some((f) => f.id === STOREFRONT_CONNECTOR_ID)).toBe(false);
  });

  it('builds the catalogue from the product hierarchy, with one offer missing its price', () => {
    expect(seed.catalogue.map((i) => i.offerId).sort()).toEqual(edb.offers.map((o) => o.id).sort());
    const missing = seed.catalogue.filter((i) => i.price === null);
    expect(missing).toHaveLength(1);
    expect(edb.products.find((p) => p.id === missing[0].productId)?.status).toBe('Active');
    expect(missing[0].stock).toBeGreaterThan(0);
  });

  it('excludes and lists the missing price, and still sends something', () => {
    const [missing] = seed.catalogue.filter((i) => i.price === null);
    const entry = excluded.find((e) => e.id === missing.id);
    expect(entry?.reasons).toEqual(['Missing price']);
    expect(entry?.platformIds.length).toBeGreaterThan(0);
    expect(lines.filter((l) => l.itemId === missing.id).every((l) => !l.included)).toBe(true);
    expect(lines.some((l) => l.included)).toBe(true);
  });

  it('holds back one offer for availability alone', () => {
    const empty = seed.catalogue.filter((i) => i.stock === 0);
    expect(empty).toHaveLength(1);
    expect(excluded.find((e) => e.id === empty[0].id)?.reasons).toEqual(['Out of stock']);
  });

  it('keeps an included item on every consumer brand that can have one', () => {
    for (const brand of selling.filter((b) => showsHouseholds(model(b.id)))) {
      const ids = seed.catalogue.filter((i) => i.brandId === brand.id).map((i) => i.id);
      expect(lines.some((l) => ids.includes(l.itemId) && l.included)).toBe(true);
    }
  });

  it('seeds exactly one difference above the tolerance, away from the failed feed', () => {
    const flagged = flaggedRows(rows);
    expect(flagged).toHaveLength(1);
    expect(Math.abs(flagged[0].differencePct as number)).toBeGreaterThan(RECON_TOLERANCE_PCT);
    const failed = seed.feeds.find((f) => f.status === 'Failed') as CommerceFeed;
    expect(flagged[0].source).not.toBe(failed.source);
  });

  it('puts the flagged row on a brand the retail account manager holds', () => {
    const manager = db.stakeholders.find((s) => s.role === RETAIL_ACCOUNT_MANAGER_ROLE);
    expect(manager?.brandIds).toContain(flaggedRows(rows)[0].brandId);
  });

  it('leaves the failed feed awaiting its report rather than flagged', () => {
    const failed = seed.feeds.find((f) => f.status === 'Failed') as CommerceFeed;
    const waiting = rows.filter((r) => r.state === 'Awaiting report');
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.every((r) => r.source === failed.source && r.reported === null && r.difference === null)).toBe(true);
  });

  it('holds eight full weeks of sales on every feed and on the storefront', () => {
    for (const feed of seed.feeds) {
      expect(seed.salesFacts.filter((f) => f.feedId === feed.id).map((f) => f.weekStart)).toEqual([...SALES_WEEK_STARTS]);
    }
    expect(seed.salesFacts.some((f) => f.channel === 'Storefront')).toBe(true);
    expect(SALES_WEEK_STARTS).toHaveLength(8);
    expect(SALES_WEEK_STARTS.every((w) => new Date(w).getUTCDay() === 1)).toBe(true);
  });

  it('holds sales in the brand reporting currency', () => {
    for (const row of seed.salesFacts) {
      expect(row.currency).toBe(edb.brandProfiles.find((b) => b.brandId === row.brandId)?.reportingCurrency);
    }
  });

  it('gives the weekly total every week, tying back to the facts', () => {
    const brandId = selling[0].id;
    const weeks = weeklySalesTotal(seed.salesFacts, { brandIds: [brandId] });
    expect(weeks.map((w) => w.weekStart)).toEqual([...SALES_WEEK_STARTS]);
    const direct = seed.salesFacts.filter((f) => f.brandId === brandId).reduce((total, f) => total + f.warehouseAmount, 0);
    expect(weeks.reduce((total, w) => total + w.amount, 0)).toBe(direct);
  });

  it('extends the personas tracking plan rather than replacing it', () => {
    const base = getPersonasSeed(pack).trackingPlan;
    expect(seed.trackingPlan.slice(0, base.length)).toEqual(base);
    expect(new Set(seed.trackingPlan.map((e) => e.id)).size).toBe(seed.trackingPlan.length);
    expect(new Set(seed.trackingPlan.map((e) => e.name)).size).toBe(seed.trackingPlan.length);
    for (const name of ['cart_item_added', 'checkout_started', 'order_completed']) {
      expect(planEntry(name, seed.trackingPlan)).toBeDefined();
      expect(planEntry(name, base)).toBeUndefined();
    }
  });

  it('seeds cart and checkout events, with one unmapped on every selling brand', () => {
    for (const brand of selling) {
      const own = seed.checkoutEvents.filter((e) => e.brandId === brand.id);
      expect(unmappedEvents(own, seed.trackingPlan).length).toBeGreaterThan(0);
      expect(mappedEvents(own, seed.trackingPlan).length).toBeGreaterThan(0);
      expect(own.some((e) => e.stage === 'Checkout')).toBe(showsHouseholds(model(brand.id)));
      expect(own.some((e) => e.stage === 'Partner order')).toBe(showsAccounts(model(brand.id)));
    }
  });

  it('holds a mapping target for every unmapped event', () => {
    for (const e of unmappedEvents(seed.checkoutEvents, seed.trackingPlan)) {
      expect(mappableEntries(seed.trackingPlan, model(e.brandId)).length).toBeGreaterThan(0);
    }
  });

  it('seeds purchase history per individual and partner orders per account', () => {
    const people = new Set(customer.individuals.map((p) => p.id));
    expect(seed.purchases.length).toBeGreaterThan(0);
    expect(seed.purchases.every((p) => people.has(p.individualId) && showsHouseholds(model(p.brandId)))).toBe(true);
    expect(seed.partnerOrders.length).toBeGreaterThan(0);
    expect(seed.partnerOrders.every((o) => showsAccounts(model(o.brandId)))).toBe(true);
  });

  it('shows a partner view and no storefront for a brand with no consumer model', () => {
    const b2b = db.brands.find((b) => !showsHouseholds(model(b.id)));
    if (!b2b) return;
    expect(storefrontFor(customer.connectors, [b2b.id], edb)).toBeUndefined();
    expect(salesViewOf([b2b.id], edb)).toEqual({ consumer: false, partner: true });
    expect(sourceWord(salesViewOf([b2b.id], edb))).toBe('Partner');
  });

  it('builds a unit-labelled tile for every view', () => {
    const view = salesViewOf(db.brands.map((b) => b.id), edb);
    const buyers = buyerRows(seed.purchases, []);
    const tiles = [
      ...feedTiles(feedStatusRows(seed.feeds, undefined, [])),
      ...reconTiles(rows, seed.salesFacts),
      ...orderTiles(buyers, seed.partnerOrders, view),
    ];
    for (const tile of tiles) {
      expect(tile.unitLabel).not.toBe('');
      expect(tile.definition).not.toBe('');
      expect(tile.sourceLabel).toMatch(/simulated/i);
    }
  });
});

describe('roles', () => {
  it('maps the spec roles to named constants', () => {
    expect(ECOMMERCE_MANAGER_ROLE).toBe('Campaign Manager');
    expect(RETAIL_ACCOUNT_MANAGER_ROLE).toBe('Campaign Manager');
    expect(DATA_ENGINEER_ROLE).toBe('Platform Admin');
    expect(RECONCILIATION_VIEWER_ROLE).toBe('Executive');
  });

  it('gives each role its own rights and leaves the rest reading', () => {
    expect(canConfigureCatalogue('Campaign Manager')).toBe(true);
    expect(canMapEvents('Campaign Manager')).toBe(true);
    expect(canReconcile('Campaign Manager')).toBe(true);
    expect(canMaintainFeeds('Platform Admin')).toBe(true);
    for (const role of ['CMO', 'Executive'] as AppRole[]) {
      expect(canConfigureCatalogue(role) || canMapEvents(role) || canReconcile(role) || canMaintainFeeds(role)).toBe(false);
    }
    expect(canConfigureCatalogue('Platform Admin')).toBe(false);
    expect(canMaintainFeeds('Campaign Manager')).toBe(false);
  });

  it('opens reconciliation alone to an Executive', () => {
    expect(commerceTabs('Executive')).toEqual(['reconciliation']);
    expect(commerceTabs('CMO')).toEqual(COMMERCE_TABS);
  });
});

describe('scope', () => {
  const db = getSeedDB();
  const held = db.brands.map((b) => b.id);

  it('narrows brands by the active brand and by business unit through campaigns', () => {
    expect(commerceBrandIds(held, { brandId: held[1] }, db.campaigns)).toEqual([held[1]]);
    const unit = db.campaigns[0].businessUnitId;
    const inUnit = commerceBrandIds(held, { businessUnitId: unit }, db.campaigns);
    expect(inUnit).toContain(db.campaigns[0].brandId);
    expect(inUnit.every((id) => db.campaigns.some((c) => c.brandId === id && c.businessUnitId === unit))).toBe(true);
  });

  it('never widens past the brands someone holds', () => {
    expect(commerceBrandIds([held[0]], { brandId: held[1] }, db.campaigns)).toEqual([]);
  });

  it('filters by region where a record carries one', () => {
    expect(inCommerceScope({ brandId: 'B', regionId: 'R1' }, ['B'], 'R2')).toBe(false);
    expect(inCommerceScope({ brandId: 'B', regionId: 'R1' }, ['B'], 'R1')).toBe(true);
    expect(inCommerceScope({ brandId: 'B' }, ['B'], 'R2')).toBe(true);
    expect(inCommerceScope({ brandId: 'C' }, ['B'], undefined)).toBe(false);
  });
});

describe('FR-7.5.01 connector status', () => {
  const edb = getEnterpriseDB();
  const seed = getCommerceSeed();
  const { connectors } = getCustomerDataSeed();
  const storefront = connectors.find((c) => c.id === STOREFRONT_CONNECTOR_ID) as Connector;
  const failed = seed.feeds.find((f) => f.status === 'Failed') as CommerceFeed;

  it('lists status, last sync and rows for the storefront and every feed, failed first', () => {
    const rows = feedStatusRows(seed.feeds, storefront, [{ rowsWritten: 12 }]);
    expect(rows).toHaveLength(seed.feeds.length + 1);
    expect(rows.slice(0, 2).every((r) => r.status === 'Failed')).toBe(true);
    const row = rows.find((r) => r.id === storefront.id);
    expect(row).toMatchObject({ kind: 'Storefront', rowCount: storefront.rowCount, lastRunRows: 12, lastSuccessAt: storefront.lastSuccessAt });
  });

  it('reads a retry from the connector record, so it needs no copy', () => {
    const healthy: Connector = { ...storefront, status: 'Healthy', lastError: undefined, lastSuccessAt: DEMO_NOW_ISO };
    const rows = feedStatusRows([], healthy, []);
    expect(rows[0]).toMatchObject({ status: 'Healthy', lastSuccessAt: DEMO_NOW_ISO });
    expect(failedFeeds(rows)).toEqual([]);
  });

  it('shows the storefront only for a brand with a consumer model that it covers', () => {
    const consumer = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId as string;
    const b2b = edb.brandProfiles.find((b) => b.businessModel === 'B2B')?.brandId as string;
    expect(storefrontFor(connectors, [consumer], edb)?.id).toBe(storefront.id);
    expect(storefrontFor(connectors, [b2b], edb)).toBeUndefined();
    const narrowed = connectors.map((c) => (c.id === storefront.id ? { ...c, brandIds: [b2b] } : c));
    expect(storefrontFor(narrowed, [consumer], edb)).toBeUndefined();
  });

  it('lets the data engineer retry and tells anyone else why not', () => {
    expect(feedRetryBlockers('Platform Admin', failed)).toEqual([]);
    expect(feedRetryBlockers('Campaign Manager', failed)[0]).toMatch(/Platform Admin/);
    expect(feedRetryBlockers('Platform Admin', { status: 'Healthy' })[0]).toMatch(/nothing to retry/);
  });

  it('recovers the missed weeks on a retry, within tolerance, and adds their rows', () => {
    const { feedPatch, factPatches } = retryFeed(failed, seed.salesFacts, 'STK-X');
    const waiting = seed.salesFacts.filter((f) => f.feedId === failed.id && f.reportedAmount === null);
    expect(waiting.length).toBeGreaterThan(0);
    expect(factPatches.map((p) => p.id)).toEqual(waiting.map((f) => f.id));
    expect(feedPatch).toMatchObject({ status: 'Healthy', lastSuccessAt: DEMO_NOW_ISO, lastError: undefined, retriedBy: 'STK-X' });
    expect(feedPatch.rowCount).toBe(failed.rowCount + waiting.reduce((total, f) => total + f.units, 0));
    const after = seed.salesFacts.map((f) => ({ ...f, ...factPatches.find((p) => p.id === f.id)?.patch }));
    const rows = reconciliationRows(after, []);
    expect(rows.filter((r) => r.state === 'Awaiting report')).toEqual([]);
    expect(flaggedRows(rows)).toHaveLength(1);
  });
});

describe('sales', () => {
  const facts = [
    fact({ id: 'A', warehouseAmount: 100, units: 1, weekStart: '2026-08-03' }),
    fact({ id: 'B', warehouseAmount: 200, units: 2, weekStart: '2026-07-27', brandId: 'B2', productId: 'P2' }),
    fact({ id: 'C', warehouseAmount: 300, units: 3, weekStart: '2026-08-03', reportedAmount: null, regionId: 'R2' }),
  ];

  it('adds warehouse amounts per week, oldest first', () => {
    expect(weeklySalesTotal(facts)).toEqual([
      { weekStart: '2026-07-27', units: 2, amount: 200, currency: 'USD' },
      { weekStart: '2026-08-03', units: 4, amount: 400, currency: 'USD' },
    ]);
  });

  it('counts a week the retailer has not reported, because the warehouse is the record', () => {
    expect(weeklySalesTotal([facts[2]])[0].amount).toBe(300);
  });

  it('filters by brand, product, region and channel', () => {
    expect(weeklySalesTotal(facts, { brandIds: ['B2'] })).toHaveLength(1);
    expect(weeklySalesTotal(facts, { productIds: ['P2'] })[0].amount).toBe(200);
    expect(weeklySalesTotal(facts, { regionId: 'R2' })[0].amount).toBe(300);
    expect(weeklySalesTotal(facts, { channels: ['Storefront'] })).toEqual([]);
    expect(salesInFilter(facts, { brandIds: ['B1'], regionId: 'R1' }).map((f) => f.id)).toEqual(['A']);
  });

  it('keeps a single currency and converts when there are several', () => {
    const euro = fact({ warehouseAmount: 100, currency: 'EUR' });
    expect(weeklySalesTotal([euro])[0]).toMatchObject({ amount: 100, currency: 'EUR' });
    const both = weeklySalesTotal([euro, fact({ warehouseAmount: 100 })]);
    expect(both[0]).toMatchObject({ amount: Math.round(100 * usdPerUnit('EUR') + 100), currency: ENTERPRISE_CURRENCY });
  });

  it('returns nothing for nothing', () => {
    expect(weeklySalesTotal([])).toEqual([]);
  });
});

describe('FR-7.5.02 product feed manager', () => {
  const products = [{ id: 'P1', status: 'Active' as const }, { id: 'P2', status: 'In development' as const }];

  it('checks price and availability', () => {
    expect(itemChecks(item({}), products[0])).toEqual([]);
    expect(itemChecks(item({ price: null }), products[0])).toEqual(['Missing price']);
    expect(itemChecks(item({ price: 0 }), products[0])).toEqual(['Missing price']);
    expect(itemChecks(item({ stock: 0 }), products[0])).toEqual(['Out of stock']);
    expect(itemChecks(item({ stock: 3 }), products[0], 5)).toEqual(['Below minimum stock']);
    expect(itemChecks(item({}), products[1])).toEqual(['Not on sale']);
  });

  it('sends a product only where an active rule sends it', () => {
    const items = [item({})];
    expect(feedLines(items, [], products)).toEqual([]);
    expect(feedLines(items, [rule({ active: false })], products)).toEqual([]);
    expect(feedLines(items, [rule({ productId: 'P2' })], products)).toEqual([]);
    const [line] = feedLines(items, [rule({})], products);
    expect(line).toMatchObject({ included: true, platformId: 'CON-007', reasons: [] });
  });

  it('applies each rule its own minimum stock, per platform', () => {
    const lines = feedLines([item({ stock: 10 })], [rule({ minStock: 5 }), rule({ id: 'R2', platformId: 'CON-008', minStock: 50 })], products);
    expect(lines.map((l) => l.included)).toEqual([true, false]);
    expect(excludedItems([item({ stock: 10 })], lines, products)[0]).toMatchObject({ reasons: ['Below minimum stock'], platformIds: ['CON-008'] });
  });

  it('excludes and lists a missing price, even with no rule behind it', () => {
    const missing = item({ price: null });
    const withRule = feedLines([missing], [rule({})], products);
    expect(withRule[0].included).toBe(false);
    expect(excludedItems([missing], withRule, products)[0].reasons).toEqual(['Missing price']);
    expect(excludedItems([missing], [], products)[0]).toMatchObject({ reasons: ['Missing price'], platformIds: [] });
  });

  it('returns an item to the feed once it has a price', () => {
    const lines = feedLines([item({ price: 25 })], [rule({})], products);
    expect(lines[0].included).toBe(true);
    expect(excludedItems([item({ price: 25 })], lines, products)).toEqual([]);
  });

  it('counts each platform', () => {
    const lines = feedLines([item({}), item({ id: 'I2', price: null })], [rule({})], products);
    const platforms = adPlatforms(getCustomerDataSeed().connectors);
    expect(platforms.length).toBeGreaterThan(1);
    expect(platformFeeds(platforms, lines).find((p) => p.id === 'CON-007')).toMatchObject({ included: 1, excluded: 1 });
  });

  it('validates a price and a rule', () => {
    expect(validatePrice('').price).toBeTruthy();
    expect(validatePrice('abc').price).toBeTruthy();
    expect(validatePrice('0').price).toBeTruthy();
    expect(validatePrice('-1').price).toBeTruthy();
    expect(validatePrice('19.99')).toEqual({});
    const blank = validateRuleDraft({ productId: '', platformId: '', minStock: '' }, []);
    expect(Object.values(blank).filter(Boolean)).toHaveLength(3);
    const dup = validateRuleDraft({ productId: 'P1', platformId: 'CON-007', minStock: '5' }, [rule({})]);
    expect(dup.platformId).toMatch(/already/);
    expect(validateRuleDraft({ productId: 'P1', platformId: 'CON-007', minStock: '1.5' }, []).minStock).toBeTruthy();
    expect(Object.values(validateRuleDraft({ productId: 'P1', platformId: 'CON-007', minStock: '0' }, [])).filter(Boolean)).toEqual([]);
    expect(ruleFromDraft({ productId: 'P1', platformId: 'CON-007', minStock: '7' }, 'B1')).toEqual({
      brandId: 'B1', productId: 'P1', platformId: 'CON-007', minStock: 7, active: true,
    });
  });

  it('keeps the catalogue with the e-commerce manager, on brands they hold', () => {
    expect(catalogueBlockers('Campaign Manager', ['B1'], 'B1')).toEqual([]);
    expect(catalogueBlockers('Campaign Manager', ['B1'], 'B2')[0]).toMatch(/not assigned/);
    expect(catalogueBlockers('CMO', ['B1'], 'B1')[0]).toMatch(/Campaign Manager/);
  });
});

describe('FR-7.5.03 reconciliation', () => {
  const review = (rowId: string): ReconciliationReview => ({
    id: 'CRR-001', rowId, brandId: 'B1', outcome: 'Accepted as a timing difference', note: 'n', reviewerStakeholderId: 'S', at: DEMO_NOW_ISO, difference: 0, differencePct: 0,
  });

  it('gives the difference in amount and percent of the warehouse', () => {
    expect(reconDifference(1100, 1000)).toEqual({ amount: 100, pct: 10 });
    expect(reconDifference(900, 1000)).toEqual({ amount: -100, pct: -10 });
    expect(reconDifference(0, 0)).toEqual({ amount: 0, pct: 0 });
    expect(reconDifference(5, 0)).toEqual({ amount: 5, pct: 100 });
  });

  it('flags above the tolerance in either direction, and not at it', () => {
    expect(isAboveTolerance(RECON_TOLERANCE_PCT)).toBe(false);
    expect(isAboveTolerance(-RECON_TOLERANCE_PCT)).toBe(false);
    expect(isAboveTolerance(RECON_TOLERANCE_PCT + 0.01)).toBe(true);
    expect(isAboveTolerance(-RECON_TOLERANCE_PCT - 0.01)).toBe(true);
    expect(isAboveTolerance(4, 5)).toBe(false);
  });

  it('compares by week and source, summing the products', () => {
    const rows = reconciliationRows(
      [
        fact({ id: 'A', productId: 'P1', warehouseAmount: 1000, reportedAmount: 1010 }),
        fact({ id: 'B', productId: 'P2', warehouseAmount: 1000, reportedAmount: 1010 }),
        fact({ id: 'C', weekStart: '2026-07-27', warehouseAmount: 1000, reportedAmount: 1100 }),
        fact({ id: 'D', source: 'Other', warehouseAmount: 1000, reportedAmount: 1000 }),
      ],
      [],
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ warehouse: 2000, reported: 2020, difference: 20, state: 'Within tolerance' });
    expect(rows[1]).toMatchObject({ differencePct: 10, aboveTolerance: true, state: 'Flagged for review' });
    expect(flaggedRows(rows)).toHaveLength(1);
  });

  it('never counts a missing report as a difference', () => {
    const [row] = reconciliationRows([fact({ reportedAmount: null }), fact({ id: 'B', productId: 'P2' })], []);
    expect(row).toMatchObject({ reported: null, difference: null, differencePct: null, aboveTolerance: false, state: 'Awaiting report' });
  });

  it('leaves the storefront out, since nobody outside reports it', () => {
    expect(reconciliationRows([fact({ channel: 'Storefront' })], [])).toEqual([]);
  });

  it('clears the flag once a review is recorded and confirmed by a second person, and keeps the difference on the row', () => {
    const facts = [fact({ reportedAmount: 1200 })];
    const [flagged] = reconciliationRows(facts, []);
    /* Report R27: the reviewer alone does not close a gap above tolerance. */
    expect(reconciliationRows(facts, [review(flagged.id)])[0].state).toBe('Flagged for review');
    const [reviewed] = reconciliationRows(facts, [{ ...review(flagged.id), confirmedByStakeholderId: 'S2' }]);
    expect(reviewed).toMatchObject({ state: 'Reviewed', aboveTolerance: true, differencePct: 20 });
    expect(flaggedRows([reviewed])).toEqual([]);
  });

  it('sorts what needs a person first', () => {
    const rows = reconciliationRows(
      [
        fact({ id: 'A', source: 'S1', weekStart: '2026-07-27' }),
        fact({ id: 'B', source: 'S2', weekStart: '2026-08-03' }),
        fact({ id: 'C', source: 'S3', weekStart: '2026-07-20', reportedAmount: 2000 }),
      ],
      [],
    );
    expect(sortReconRows(rows).map((r) => r.source)).toEqual(['S3', 'S2', 'S1']);
  });

  it('asks for an outcome and a note', () => {
    expect(Object.values(validateReview({ outcome: '', note: ' ' })).filter(Boolean)).toHaveLength(2);
    expect(validateReview({ outcome: 'Something else', note: 'x' }).outcome).toBeTruthy();
    expect(Object.values(validateReview({ outcome: 'Query raised with the source', note: 'x' })).filter(Boolean)).toEqual([]);
  });

  it('records who reviewed what, with the difference as it stood', () => {
    const [row] = reconciliationRows([fact({ reportedAmount: 1200 })], []);
    expect(reviewFrom(row, { outcome: 'Query raised with the source', note: '  late credit ' }, 'STK-1')).toMatchObject({
      rowId: row.id, reviewerStakeholderId: 'STK-1', note: 'late credit', difference: 200, differencePct: 20, at: DEMO_NOW_ISO,
    });
  });

  it('keeps the review with the retail account manager, on a flagged row they hold', () => {
    const row = { brandId: 'B1', state: 'Flagged for review' as const };
    expect(reviewBlockers('Campaign Manager', ['B1'], row)).toEqual([]);
    expect(reviewBlockers('Executive', ['B1'], row)[0]).toMatch(/Campaign Manager/);
    expect(reviewBlockers('Campaign Manager', [], row)[0]).toMatch(/not assigned/);
    expect(reviewBlockers('Campaign Manager', ['B1'], { ...row, state: 'Reviewed' })[0]).toMatch(/not waiting/);
  });

  it('counts only unreviewed rows on the flag tile', () => {
    const facts = [fact({ reportedAmount: 1200 })];
    const [open] = reconciliationRows(facts, []);
    const tile = (rows: ReturnType<typeof reconciliationRows>) => reconTiles(rows, facts).find((t) => t.name === 'Flagged for review');
    expect(tile([open])?.valueText).toBe('1');
    expect(tile(reconciliationRows(facts, [review(open.id)]))?.valueText).toBe('1');
    expect(tile(reconciliationRows(facts, [{ ...review(open.id), confirmedByStakeholderId: 'S2' }]))?.valueText).toBe('0');
  });
});

describe('FR-7.5.04 checkout event tracking', () => {
  const plan = commercePlan([{ id: 'TRK-001', name: 'engaged_session', label: 'Engaged session', applies: 'both', properties: [] }]);

  it('lists an unmapped event rather than dropping it, with its volume', () => {
    const events = [event({ id: 'A', volume: 30 }), event({ id: 'B', volume: 70, mappedTo: 'cart_item_added' })];
    expect(unmappedEvents(events, plan).map((e) => e.id)).toEqual(['A']);
    expect(eventCoverage(events, plan)).toEqual({ total: 2, mapped: 1, unmapped: 1, totalVolume: 100, heldVolume: 30 });
  });

  it('clears the event from the list once mapped, and loses no volume', () => {
    const before = [event({ volume: 30 })];
    const after = [{ ...before[0], ...mapEvent('cart_item_added', 'STK-1') }];
    expect(unmappedEvents(after, plan)).toEqual([]);
    expect(mappedEvents(after, plan)).toHaveLength(1);
    expect(eventCoverage(after, plan).totalVolume).toBe(eventCoverage(before, plan).totalVolume);
    expect(after[0]).toMatchObject({ mappedBy: 'STK-1', mappedAt: DEMO_NOW_ISO });
  });

  it('treats a mapping to a name the plan no longer holds as none', () => {
    expect(isMapped(event({ mappedTo: 'gone_from_plan' }), plan)).toBe(false);
    expect(unmappedEvents([event({ mappedTo: 'gone_from_plan' })], plan)).toHaveLength(1);
  });

  it('offers a brand only the plan events for its business model', () => {
    const names = (model: 'B2B' | 'B2C' | 'mixed') => mappableEntries(plan, model).map((e) => e.name);
    expect(names('B2C')).toContain('cart_item_added');
    expect(names('B2C')).not.toContain('partner_order_submitted');
    expect(names('B2B')).toContain('partner_order_submitted');
    expect(names('B2B')).not.toContain('cart_item_added');
    expect(names('B2B')).toContain('engaged_session');
    expect(names('mixed')).toHaveLength(plan.length);
  });

  it('checks the mapping against that same list', () => {
    expect(validateMapping('', plan, 'B2C').mappedTo).toBeTruthy();
    expect(validateMapping('partner_order_submitted', plan, 'B2C').mappedTo).toBeTruthy();
    expect(validateMapping('not_a_plan_event', plan, 'mixed').mappedTo).toBeTruthy();
    expect(validateMapping('cart_item_added', plan, 'B2C')).toEqual({});
  });

  it('keeps mapping with the e-commerce manager, on brands they hold', () => {
    expect(mappingBlockers('Campaign Manager', ['B1'], event({}))).toEqual([]);
    expect(mappingBlockers('Campaign Manager', [], event({}))[0]).toMatch(/not assigned/);
    expect(mappingBlockers('CMO', ['B1'], event({}))[0]).toMatch(/Campaign Manager/);
  });
});

describe('orders', () => {
  const purchase = (patch: Partial<PurchaseRecord>): PurchaseRecord => ({
    id: 'PUR-1', individualId: 'A', brandId: 'B1', productId: 'P1', regionId: 'R1', channel: 'Retailer', source: 'Shop', orderedOn: '2026-08-01', units: 1, amount: 100, currency: 'USD', ...patch,
  });
  const merge = { survivorId: 'A', mergedId: 'B', status: 'Active' } as unknown as MergeRecord;

  it('holds purchase history per individual and brand', () => {
    const rows = buyerRows([purchase({}), purchase({ id: 'PUR-2', amount: 50, orderedOn: '2026-08-05' }), purchase({ id: 'PUR-3', brandId: 'B2' })], []);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ individualId: 'A', brandId: 'B1', orders: 2, spend: 150, lastOrderOn: '2026-08-05' });
  });

  it('lists one person with one brand, newest first', () => {
    const purchases = [purchase({ id: 'PUR-1' }), purchase({ id: 'PUR-2', orderedOn: '2026-08-05' }), purchase({ id: 'PUR-3', individualId: 'Z' })];
    expect(purchaseHistory(purchases, { individualId: 'A', brandId: 'B1' }, []).map((p) => p.id)).toEqual(['PUR-2', 'PUR-1']);
  });

  it('follows a merged profile to its survivor', () => {
    const purchases = [purchase({}), purchase({ id: 'PUR-2', individualId: 'B' })];
    const rows = buyerRows(purchases, [merge]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ individualId: 'A', orders: 2 });
    expect(purchaseHistory(purchases, rows[0], [merge])).toHaveLength(2);
  });

  it('counts individuals for B2C and accounts for B2B', () => {
    const seed = getCommerceSeed();
    const buyers = buyerRows(seed.purchases, []);
    const names = (view: { consumer: boolean; partner: boolean }) => orderTiles(buyers, seed.partnerOrders, view).map((t) => t.unitLabel);
    expect(names({ consumer: true, partner: false })).toEqual(['per individual']);
    expect(names({ consumer: false, partner: true })).toEqual(['per account']);
  });
});

describe('M7.5 on the mounted page', () => {
  const db = getSeedDB();
  const edb = getEnterpriseDB();
  const seed = getCommerceSeed();
  const x7 = getIntegrationsSeed();
  const customer = getCustomerDataSeed();
  const storefront = customer.connectors.find((c) => c.id === STOREFRONT_CONNECTOR_ID) as Connector;
  const failedFeed = seed.feeds.find((f) => f.status === 'Failed') as CommerceFeed;
  const missing = seed.catalogue.find((i) => i.price === null) as CatalogueItem;
  const flagged = flaggedRows(reconciliationRows(seed.salesFacts, seed.reviews))[0];
  const b2b = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B' && seed.feeds.some((f) => f.brandId === b.id))?.id as string;
  const unmapped = unmappedEvents(seed.checkoutEvents, seed.trackingPlan).find((e) => e.stage !== 'Partner order') as CheckoutEvent;

  const view = {} as {
    connectors: Connector[];
    runs: ConnectorRun[];
    feeds: CommerceFeed[];
    facts: SalesFact[];
    catalogue: CatalogueItem[];
    rules: CatalogueRule[];
    reviews: ReconciliationReview[];
    events: CheckoutEvent[];
  };

  /* Reads the same collections X7 and M8.1 read. */
  function Probe() {
    view.connectors = useCollection<Connector>(DATA_COLLECTIONS.connectors, customer.connectors).records;
    view.runs = useCollection<ConnectorRun>(INTEGRATION_COLLECTIONS.runs, x7.runs).records;
    view.feeds = useCollection<CommerceFeed>(COMMERCE_COLLECTIONS.feeds, seed.feeds).records;
    view.facts = useCollection<SalesFact>(COMMERCE_COLLECTIONS.salesFacts, seed.salesFacts).records;
    view.catalogue = useCollection<CatalogueItem>(COMMERCE_COLLECTIONS.catalogue, seed.catalogue).records;
    view.rules = useCollection<CatalogueRule>(COMMERCE_COLLECTIONS.rules, seed.rules).records;
    view.reviews = useCollection<ReconciliationReview>(COMMERCE_COLLECTIONS.reviews, seed.reviews).records;
    view.events = useCollection<CheckoutEvent>(COMMERCE_COLLECTIONS.events, seed.checkoutEvents).records;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}, page: typeof CommercePage = CommercePage) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(page) }), h(Probe))))),
      ) as never,
    );
  };
  /* The store persists after each write, so a remount is a sign-in as someone else. */
  const signInAs = (path: string, role: AppRole, scope: Scope = {}, page: typeof CommercePage = CommercePage) => {
    cleanup();
    return mount(path, role, scope, page);
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const rowsOf = (list: string) => screen.queryAllByTestId(`${list}-row`);
  const row = (list: string, id: string) => rowsOf(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const notice = (id: string) => screen.getAllByTestId('feed-failure').find((n) => n.getAttribute('data-feed-id') === id) as HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('page shell', () => {
    it('shows the active scope, says it is simulated, and names the stand-in roles', () => {
      mount('/commerce', 'CMO', { brandId: failedFeed.brandId });
      expect(screen.getByText(new RegExp(`Scope: ${db.brands.find((b) => b.id === failedFeed.brandId)?.name}`))).toBeInTheDocument();
      expect(screen.getByText(/No live storefront, retailer or ad platform/)).toBeInTheDocument();
      expect(screen.getByText(/The Campaign Manager runs the feeds and the catalogue/)).toBeInTheDocument();
    });

    it('opens every tab on seeded data for every role that can reach it', () => {
      for (const role of ['CMO', 'Campaign Manager', 'Platform Admin'] as AppRole[]) {
        for (const tab of COMMERCE_TABS) {
          signInAs(`/commerce?tab=${tab}`, role);
          expect(screen.getByRole('tab', { selected: true })).toBeInTheDocument();
          expect(screen.queryByText(/Something went wrong/i)).not.toBeInTheDocument();
        }
      }
    });

    it('links to X7 and M5.3 rather than repeating them', () => {
      mount('/commerce');
      expect(screen.getByRole('link', { name: 'Integrations' })).toHaveAttribute('href', '/integrations');
      expect(screen.getByRole('link', { name: 'Channel connectors' })).toHaveAttribute('href', '/connectors?tab=retail');
      expect(screen.getByRole('link', { name: 'Open in Integrations' })).toHaveAttribute('href', `/integrations?connector=${STOREFRONT_CONNECTOR_ID}`);
    });

    it('stays on held brands when the scope is pointed at another (FR-X4.03)', () => {
      const other = db.brands.find((b) => !db.stakeholders.find((s) => s.role === 'Campaign Manager')?.brandIds.includes(b.id))?.id as string;
      mount('/commerce', 'Campaign Manager', { brandId: other });
      expect(screen.queryByText(/No brand of yours is in this scope/)).not.toBeInTheDocument();
      expect(screen.queryAllByRole('tab').length).toBeGreaterThan(0);
    });
  });

  describe('FR-7.5.01 connector status', () => {
    it('shows each failed feed with its last successful sync and a retry', () => {
      mount('/commerce', 'Platform Admin');
      for (const [id, name, at] of [
        [storefront.id, storefront.name, storefront.lastSuccessAt],
        [failedFeed.id, failedFeed.source, failedFeed.lastSuccessAt],
      ]) {
        const box = within(notice(id));
        expect(box.getByText(`Last successful sync: ${fmtStamp(at)} UTC`)).toBeInTheDocument();
        expect(box.getByRole('button', { name: `Retry ${name}` })).toBeEnabled();
      }
    });

    it('lists status, last sync and rows on every feed', () => {
      mount('/commerce');
      expect(rowsOf('commerce-feeds')).toHaveLength(seed.feeds.length + 1);
      const cells = within(row('commerce-feeds', failedFeed.id));
      expect(cells.getByText('Failed')).toBeInTheDocument();
      expect(cells.getAllByText(`${fmtStamp(failedFeed.lastSuccessAt)} UTC`).length).toBeGreaterThan(0);
    });

    it('keeps the retry on screen but blocked for someone who cannot run it', () => {
      mount('/commerce', 'CMO');
      const box = within(notice(failedFeed.id));
      expect(box.getByRole('button', { name: `Retry ${failedFeed.source}` })).toBeDisabled();
      expect(box.getByText(/Only a Platform Admin/)).toBeInTheDocument();
      expect(within(notice(storefront.id)).getByRole('button', { name: `Retry ${storefront.name}` })).toBeDisabled();
    });

    it('retries a retailer feed and fills the weeks it missed', () => {
      mount('/commerce', 'Platform Admin');
      click(`Retry ${failedFeed.source}`);
      expect(view.feeds.find((f) => f.id === failedFeed.id)).toMatchObject({ status: 'Healthy', lastSuccessAt: DEMO_NOW_ISO });
      expect(view.facts.filter((f) => f.feedId === failedFeed.id).every((f) => f.reportedAmount !== null)).toBe(true);
      expect(screen.getAllByTestId('feed-failure').map((n) => n.getAttribute('data-feed-id'))).toEqual([storefront.id]);
      expect(within(row('commerce-feeds', failedFeed.id)).getByText(/Retried by .* \(simulated\)/)).toBeInTheDocument();
    });

    it('retries the storefront through X7, so the run log and the connector both move', () => {
      const before = runsOf(storefront.id, x7.runs).length;
      mount('/commerce', 'Platform Admin');
      click(`Retry ${storefront.name}`);
      expect(view.connectors.find((c) => c.id === storefront.id)).toMatchObject({ status: 'Healthy', lastSuccessAt: DEMO_NOW_ISO });
      expect(runsOf(storefront.id, view.runs)).toHaveLength(before + 1);
      expect(runsOf(storefront.id, view.runs)[0].kind).toBe('Retry');
    });

    it('lets the connector owner retry the storefront, as X7 does', () => {
      mount('/commerce', 'Campaign Manager', { brandId: db.stakeholders.find((s) => s.role === 'Campaign Manager')?.brandIds.find((id) => showsHouseholds(businessModelOf(id, edb))) });
      click(`Retry ${storefront.name}`);
      expect(view.connectors.find((c) => c.id === storefront.id)?.status).toBe('Healthy');
    });

    it('shows a retry made at /integrations', () => {
      mount(`/integrations?connector=${storefront.id}`, 'Platform Admin', {}, IntegrationsPage);
      click('Retry');
      expect(view.connectors.find((c) => c.id === storefront.id)?.status).toBe('Healthy');
      signInAs('/commerce', 'Platform Admin');
      expect(within(row('commerce-feeds', storefront.id)).getByText('Healthy')).toBeInTheDocument();
      expect(screen.getAllByTestId('feed-failure').map((n) => n.getAttribute('data-feed-id'))).toEqual([failedFeed.id]);
    });

    it('shows partner orders rather than a storefront on a brand with no consumer model', () => {
      mount('/commerce', 'CMO', { brandId: b2b });
      expect(row('commerce-feeds', storefront.id)).toBeUndefined();
      expect(screen.getByTestId('partner-note')).toBeInTheDocument();
      expect(rowsOf('commerce-feeds').length).toBeGreaterThan(0);
      expect(screen.queryByText('Retailer')).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Partner order events/ })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Partner orders' })).toBeInTheDocument();
    });

    it('narrows feeds by region', () => {
      const regionId = seed.feeds[0].regionId;
      mount('/commerce', 'CMO', { regionId });
      const expected = seed.feeds.filter((f) => f.regionId === regionId).length + 1;
      expect(rowsOf('commerce-feeds')).toHaveLength(expected);
    });

    it('exports what the scope shows', () => {
      mount('/commerce', 'CMO', { brandId: b2b });
      click(/Export CSV/);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows).toHaveLength(seed.feeds.filter((f) => f.brandId === b2b).length);
      expect(rows[0]).not.toHaveProperty('Actions');
    });
  });

  describe('FR-7.5.02 product feed manager', () => {
    const managerPath = '/commerce?tab=catalogue';

    it('lists the item with no price as excluded', () => {
      mount(managerPath);
      const cells = within(row('commerce-excluded', missing.id));
      expect(cells.getByText(missing.name)).toBeInTheDocument();
      expect(cells.getByText('Missing price')).toBeInTheDocument();
      expect(within(row('commerce-catalogue', missing.id)).getByText('Not sent')).toBeInTheDocument();
    });

    it('offers no price or rule change to a role that only reads', () => {
      mount(managerPath, 'CMO');
      expect(screen.queryByRole('button', { name: `Set price of ${missing.name}` })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Add rule' })).not.toBeInTheDocument();
    });

    it('refuses a bad price beside the field, keeps it, then takes a good one', () => {
      mount(managerPath, 'Campaign Manager', { brandId: missing.brandId });
      click(`Set price of ${missing.name}`);
      type(/^Price/, '0');
      click('Save price');
      expect(screen.getAllByText('Enter a price above zero.').length).toBe(2);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByLabelText(/^Price/)).toHaveValue('0');
      expect(view.catalogue.find((i) => i.id === missing.id)?.price).toBeNull();

      /* Report R05: a good price is one inside the SKU's band, which applies at once. */
      const good = Number((missing.referencePrice as number).toFixed(2));
      type(/^Price/, String(good));
      click('Save price');
      expect(view.catalogue.find((i) => i.id === missing.id)?.price).toBe(good);
      expect(row('commerce-excluded', missing.id)).toBeUndefined();
      expect(within(row('commerce-catalogue', missing.id)).queryByText('Not sent')).not.toBeInTheDocument();
    });

    it('takes a product off a platform when its rule is turned off', () => {
      const target = seed.rules.find((r) => r.brandId === missing.brandId) as CatalogueRule;
      mount(managerPath, 'Campaign Manager', { brandId: missing.brandId });
      click(`Turn off ${target.id}`);
      expect(view.rules.find((r) => r.id === target.id)?.active).toBe(false);
      expect(within(row('commerce-rules', target.id)).getByText('Off')).toBeInTheDocument();
    });

    it('adds a rule, and refuses a duplicate with the entries kept', () => {
      const taken = seed.rules.find((r) => r.brandId === missing.brandId) as CatalogueRule;
      const product = edb.products.find((p) => p.id === taken.productId) as (typeof edb.products)[number];
      const platform = customer.connectors.find((c) => c.id === taken.platformId) as Connector;
      mount(managerPath, 'Campaign Manager', { brandId: missing.brandId });
      click('Add rule');
      pick('Product', new RegExp(product.name));
      pick('Ad platform', platform.system);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add rule' }));
      expect(screen.getAllByText('A rule already sends this product to this platform.').length).toBe(2);
      expect(view.rules).toHaveLength(seed.rules.length);
      expect(screen.getByRole('combobox', { name: 'Product' })).toHaveTextContent(product.name);
    });
  });

  describe('FR-7.5.03 reconciliation', () => {
    const path = '/commerce?tab=reconciliation';

    it('flags the row above tolerance, with the difference in amount and percent', () => {
      mount(path);
      const cells = within(row('commerce-recon', flagged.id));
      expect(cells.getByText('Flagged for review')).toBeInTheDocument();
      expect(cells.getByText(`+${(flagged.differencePct as number).toFixed(1)}%`)).toBeInTheDocument();
      expect(rowsOf('commerce-recon')[0].getAttribute('data-row-id')).toBe(flagged.id);
      expect(screen.getByRole('tab', { name: /Reconciliation \(1 flagged\)/ })).toBeInTheDocument();
    });

    it('asks for an outcome and a note, then records the review and clears the flag', () => {
      mount(path, 'Campaign Manager');
      click(`Record review of ${flagged.source}`);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record review' }));
      expect(screen.getAllByText('Choose an outcome.').length).toBe(2);
      expect(view.reviews).toEqual([]);

      pick('Outcome', 'Query raised with the source');
      type('What you found', 'Credit note posted late');
      expect(screen.getByLabelText('What you found')).toHaveValue('Credit note posted late');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record review' }));
      expect(view.reviews).toHaveLength(1);
      expect(view.reviews[0]).toMatchObject({ rowId: flagged.id, outcome: 'Query raised with the source', note: 'Credit note posted late' });
      /* Report R27: the gap closes once a second person, here the CMO, confirms the review. */
      expect(within(row('commerce-recon', flagged.id)).getByText(/Waiting for a second person/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: `Confirm review of ${flagged.source}` })).toBeNull();
      signInAs(path, 'CMO');
      click(`Confirm review of ${flagged.source}`);
      expect(within(row('commerce-recon', flagged.id)).getByText('Reviewed')).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Reconciliation' })).toBeInTheDocument();
    });

    it('lets an Executive view reconciliation and nothing else', () => {
      mount('/commerce', 'Executive');
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([expect.stringMatching(/^Reconciliation/)]);
      expect(row('commerce-recon', flagged.id)).toBeDefined();
      expect(screen.queryByRole('button', { name: /Record review/ })).not.toBeInTheDocument();
      signInAs('/commerce?tab=feeds', 'Executive');
      expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(/^Reconciliation/);
      expect(rowsOf('commerce-feeds')).toEqual([]);
    });

    it('shows a missing report as waiting, not as a difference', () => {
      mount(path);
      const waiting = rowsOf('commerce-recon').filter((r) => within(r).queryByText('Awaiting report'));
      expect(waiting.length).toBeGreaterThan(0);
      expect(within(waiting[0]).getByText('No report yet')).toBeInTheDocument();
    });

    it('keeps another brand out of the view for someone who does not hold it', () => {
      const manager = db.stakeholders.find((s) => s.role === 'Campaign Manager');
      mount(path, 'Campaign Manager');
      const brandNames = db.brands.filter((b) => !manager?.brandIds.includes(b.id)).map((b) => b.name);
      click(/Export CSV/);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.some((r) => brandNames.includes(String(r.Brand)))).toBe(false);
    });
  });

  describe('FR-7.5.04 checkout event tracking', () => {
    const path = '/commerce?tab=events';
    const brandName = db.brands.find((b) => b.id === unmapped.brandId)?.name as string;
    const scope = { brandId: unmapped.brandId };

    it('lists an unmapped event for mapping', () => {
      mount(path, 'CMO', scope);
      expect(within(row('commerce-unmapped', unmapped.id)).getByText(unmapped.sourceName)).toBeInTheDocument();
      expect(within(row('commerce-unmapped', unmapped.id)).getByText('Held for mapping')).toBeInTheDocument();
    });

    it('offers mapping to the e-commerce manager only', () => {
      mount(path, 'CMO', scope);
      expect(screen.queryByRole('button', { name: `Map ${unmapped.sourceName} on ${brandName}` })).not.toBeInTheDocument();
    });

    it('refuses an empty mapping, then clears the event once it is mapped', () => {
      mount(path, 'Campaign Manager', scope);
      click(`Map ${unmapped.sourceName} on ${brandName}`);
      click('Save mapping');
      expect(screen.getAllByText('Choose a tracking plan event.').length).toBe(2);
      pick('Tracking plan event', /promo_code_applied/);
      click('Save mapping');
      expect(view.events.find((e) => e.id === unmapped.id)?.mappedTo).toBe('promo_code_applied');
      expect(row('commerce-unmapped', unmapped.id)).toBeUndefined();
      expect(within(row('commerce-mapped', unmapped.id)).getByText('Promo code applied')).toBeInTheDocument();
      expect(view.events).toHaveLength(seed.checkoutEvents.length);
    });
  });

  describe('orders', () => {
    const path = '/commerce?tab=orders';
    const consumerBrand = seed.purchases[0].brandId;

    it('holds purchase history per individual, and masks email for a role without PII', () => {
      mount(path, 'CMO', { brandId: consumerBrand });
      const [first] = rowsOf('commerce-buyers');
      expect(first.querySelector('[data-masked="true"]')).not.toBeNull();
      fireEvent.click(within(first).getAllByRole('button')[0]);
      expect(screen.getByTestId('purchase-history')).toBeInTheDocument();
      click(/Export CSV/);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows.every((r) => String(r.Email).includes('Restricted'))).toBe(true);
    });

    it('shows the full email to a role with PII', () => {
      mount(path, 'Platform Admin', { brandId: consumerBrand });
      expect(rowsOf('commerce-buyers')[0].querySelector('[data-masked="true"]')).toBeNull();
    });

    it('shows accounts, not individuals, on a brand with no consumer model', () => {
      mount(path, 'CMO', { brandId: b2b });
      expect(rowsOf('commerce-partner-orders').length).toBeGreaterThan(0);
      expect(rowsOf('commerce-buyers')).toEqual([]);
      expect(screen.queryByText('Purchase history')).not.toBeInTheDocument();
    });
  });
});
