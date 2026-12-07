/**
 * ATTR-001 and ATTR-002 on Meridian. The attributed-value tile is the sum of the brand rows,
 * in the company's reporting currency, under the company's own wording, and stays in that
 * currency whatever brand is picked. The Q1 forecast for Sparkle Dish rests on a dish-liquid
 * price, and its tile names the one set it reads.
 */

import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { fmtMoney, getAccountsSeed } from '@/data/enterprise/accounts';
import { getAdtechSeed } from '@/data/enterprise/adtech';
import {
  CURRENT_PLAN,
  attributionLens,
  attributionTiles,
  brandRollupRows,
  currentRun,
  enterpriseRollup,
  forecast,
  getAttributionSeed,
  missingSpendWeeks,
  nextQuarter,
  type BrandRollupRow,
  type JourneyRecords,
} from '@/data/enterprise/attribution';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { CURRENT_MIX_PERIOD, getChannelsSeed } from '@/data/enterprise/channels';
import { getCommerceSeed } from '@/data/enterprise/commerce';
import { getConnectorsSeed } from '@/data/enterprise/connectors';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId, DEMO_PACKS } from '@/lib/demoPack';
import { usdPerUnit } from '@/lib/money';
import AttributionPage from '@/pages/AttributionPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const seed = getAttributionSeed(PACK);
const period = CURRENT_MIX_PERIOD.id;
const SPARKLE_DISH = 'BRD-001';
const currencyOf = (id: string) => edb.brandProfiles.find((p) => p.brandId === id)?.reportingCurrency ?? 'USD';

function records(): JourneyRecords {
  const connectors = getConnectorsSeed(PACK);
  const accounts = getAccountsSeed(PACK);
  const commerce = getCommerceSeed(PACK);
  return {
    db,
    channels: getChannelCreativeSeed(PACK).channels,
    results: connectors.results,
    retailRows: connectors.retailRows,
    conversions: getAdtechSeed(PACK).conversions,
    accounts: accounts.accounts,
    contacts: accounts.contacts,
    touches: accounts.touches,
    opportunities: accounts.opportunities,
    purchases: commerce.purchases,
    partnerOrders: commerce.partnerOrders,
    relationships: getCustomerDataSeed(PACK).relationships,
    pack: PACK,
    currencyOf,
  };
}

const rollup = enterpriseRollup(brandRollupRows({
  records: records(),
  brandIds: db.brands.map((b) => b.id),
  campaignIdsOf: (id) => db.campaigns.filter((c) => c.brandId === id).map((c) => c.id),
  periodId: period,
  settings: seed.settings,
  modelOf: (id) => businessModelOf(id, edb),
  nameOf: (id) => id,
}), PACK);
const brandSum = rollup.rows.reduce((total, r) => total + r.value, 0);

describe('ATTR-001: the attributed value is the sum of its brands, in euros', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('names the figure in the company\'s words, as one total, on every brand and the roll-up', () => {
    for (const model of ['mixed', 'B2B', 'B2C'] as const) {
      expect(attributionLens(model, PACK)).toMatchObject({ valueLabel: 'Sales value attributed', title: 'Sales value attribution', moneyPerUnit: false });
    }
    /* A company with no wording of its own keeps the business-model names. */
    expect(attributionLens('mixed', 'default')).toMatchObject({ valueLabel: 'Pipeline and revenue attributed', moneyPerUnit: true });
    expect(attributionLens('B2C', 'hospitality').valueLabel).toBe('Revenue attributed');
  });

  it('sums the roll-up from the brand rows in the reporting currency, with no round trip through dollars', () => {
    expect(rollup.rows).toHaveLength(db.brands.length);
    for (const row of rollup.rows) expect(row.currency).toBe('EUR');
    expect(rollup.currency).toBe(DEMO_PACKS[PACK].money.reportingCurrency);
    expect(rollup.value).toBe(brandSum);
    expect(fmtMoney(rollup.value, rollup.currency)).toBe(fmtMoney(brandSum, 'EUR'));
  });

  it('converts only a brand in another currency, at the company\'s one rate', () => {
    const row = (value: number, currency: string): BrandRollupRow => ({ ...rollup.rows[0], value, currency });
    const rate = usdPerUnit('EUR', PACK);
    expect(enterpriseRollup([row(100, 'EUR'), row(rate * 50, 'USD')], PACK).value).toBeCloseTo(150, 9);
    /* A company that reports in dollars sums in dollars, at its own rate. */
    const usd = enterpriseRollup([row(100, 'EUR'), row(50, 'USD')], 'default');
    expect(usd.currency).toBe('USD');
    expect(usd.value).toBeCloseTo(100 * usdPerUnit('EUR', 'default') + 50, 9);
  });

  it('reads the tile as the brand sum in euros, with no "per individual"', () => {
    const tiles = attributionTiles({
      lens: attributionLens('mixed', PACK), credited: 0, modelName: 'Linear', value: rollup.value, currency: rollup.currency,
      periodId: period, run: undefined, setName: '', forecastResult: null, confidence: null,
    });
    const value = tiles.find((t) => t.name === 'Sales value attributed')!;
    expect(value.valueText).toBe(fmtMoney(brandSum, 'EUR'));
    expect(value.valueText.startsWith('€')).toBe(true);
    expect(value.unitLabel).toBe('EUR');
    expect(tiles.map((t) => t.unitLabel).join(' ')).not.toMatch(/per (individual|account)/);
  });
});

describe('ATTR-002: the Sparkle Dish forecast rests on a dish-liquid price', () => {
  const set = seed.inputSets.find((s) => s.brandId === SPARKLE_DISH && missingSpendWeeks(s).length === 0)!;
  const run = currentRun(seed.runs, set.id)!;
  const result = forecast({
    run, set, lines: getChannelsSeed(PACK).lines, channels: getChannelCreativeSeed(PACK).channels,
    scenario: CURRENT_PLAN, openPipeline: null,
  });

  it('holds Sparkle Dish Liquid at about €2.50 a unit', () => {
    expect(edb.products.find((p) => p.id === 'PRD-SD-LIQ')?.averagePrice).toBe(2.49);
    const facts = getCommerceSeed(PACK).salesFacts.filter((f) => f.productId === 'PRD-SD-LIQ' && f.units > 0);
    expect(facts.length).toBeGreaterThan(0);
    for (const f of facts) expect(f.warehouseAmount / f.units).toBeCloseTo(2.49, 2);
    for (const week of set.weeks) {
      expect(week.price).toBeGreaterThan(2);
      expect(week.price).toBeLessThan(3);
    }
  });

  it('states the price in the forecast assumptions, in euros with cents', () => {
    expect(result.assumptions).toContain(
      `Average price stays at €${set.weeks[set.weeks.length - 1].price.toFixed(2)} and distribution at ${set.weeks[set.weeks.length - 1].distributionPct.toFixed(1)}%.`,
    );
    expect(result.assumptions.join(' ')).toMatch(/Average price stays at €2\.\d\d /);
  });

  it('forecasts a quarter in line with the last thirteen weeks of sales', () => {
    const trailing = set.weeks.slice(-13).reduce((total, w) => total + (w.sales ?? 0), 0);
    expect(result.plan.sales).toBeGreaterThan(trailing * 0.5);
    expect(result.plan.sales).toBeLessThan(trailing * 2);
  });
});

describe('ATTR-001 and ATTR-002 on the Meridian attribution page', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const tile = (name: string | RegExp) =>
    within(screen.getByTestId('attribution-tiles')).getAllByTestId('governed-tile')
      .find((t) => (typeof name === 'string' ? t.textContent?.includes(name) : name.test(t.textContent ?? ''))) as HTMLElement;

  it('shows the CMO the brand sum in euros, and the line under the table says so', () => {
    mountPage(AttributionPage, `/attribution?tab=models&period=${period}`, 'CMO');
    const value = tile('Sales value attributed');
    expect(value).toBeTruthy();
    expect(value.textContent).toContain(fmtMoney(brandSum, 'EUR'));
    expect(value.textContent).not.toMatch(/per individual|\$|USD/);
    expect(screen.queryByText('Pipeline and revenue attributed')).toBeNull();
    const total = screen.getByTestId('enterprise-total');
    expect(total.textContent).toContain(`${fmtMoney(brandSum, 'EUR')} sales value attributed. This is the sum of the brands above.`);
    expect(Number(screen.getByTestId('enterprise-value').getAttribute('data-value'))).toBe(brandSum);
  });

  it('stays in euros when the brand picker changes', () => {
    for (const brand of db.brands) {
      mountPage(AttributionPage, `/attribution?tab=models&period=${period}&brand=${brand.id}`, 'CMO');
      const value = tile('Sales value attributed');
      const row = rollup.rows.find((r) => r.id === brand.id)!;
      expect(value.textContent, brand.name).toContain(fmtMoney(row.value, 'EUR'));
      expect(value.textContent, brand.name).not.toMatch(/\$|USD|per individual/);
      cleanup();
    }
  });

  it('names the forecast tile for Sparkle Dish only, and reads the price on Forecast', () => {
    mountPage(AttributionPage, `/attribution?tab=forecast&period=${period}`, 'CMO');
    const name = `Sales forecast ${nextQuarter().label}, Sparkle Dish only`;
    const forecastTile = tile(name);
    expect(forecastTile).toBeTruthy();
    expect(forecastTile.textContent).toMatch(/€/);
    expect(forecastTile.textContent).not.toMatch(/per individual/);
    expect(document.body.textContent).toMatch(/Average price stays at €2\.\d\d/);
    expect(document.body.textContent).not.toMatch(/Average price stays at €2\d\d/);
  });
});
