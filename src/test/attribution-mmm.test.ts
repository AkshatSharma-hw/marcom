/**
 * M8.1 Marketing Analytics, Attribution and MMM: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block. The channel
 * totals proof closes the wave 5 gap on FR-5.3.05.
 */

import { usdPerUnit } from '@/lib/money';
import { createElement as h, useEffect, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { getAdtechSeed } from '@/data/enterprise/adtech';
import {
  ANALYTICS_DIRECTOR_ROLE,
  ATTRIBUTION_COLLECTIONS,
  CURRENT_PLAN,
  DATA_ANALYST_ROLE,
  ECONOMETRICIAN_ROLE,
  FINANCE_VALIDATOR_ROLE,
  FORECAST_SCENARIOS,
  MAX_PATH_TOUCHES,
  MIN_PATH_CONVERSIONS,
  MMM_WEEKS,
  NOT_DISTINGUISHABLE,
  RECONCILIATION_LEVEL_PTS,
  accountInfluence,
  accountJourneys,
  adstock,
  applySpendFills,
  assertAttributionLinks,
  attributionBrandIds,
  attributionFigure,
  attributionLens,
  attributionTiles,
  brandRollupRows,
  canApproveRun,
  canEditMmm,
  canPublishFigures,
  canSetDefaultModel,
  canValidateRun,
  changeDefaultModel,
  channelSignal,
  compareMmmWithMta,
  currentRun,
  defaultModelOf,
  enterpriseRollup,
  figureBlockers,
  figureConfidence,
  figureFromAdjustment,
  figureKpi,
  fitOls,
  forecast,
  getAttributionSeed,
  journeyPaths,
  journeysFor,
  missingSpendWeeks,
  mmmRunBlockers,
  mmmWeekStarts,
  modelComparison,
  modelShifts,
  nextQuarter,
  personaCut,
  pipelineJourneys,
  planWeeklySpend,
  publishFigure,
  reconciliationNote,
  responseCurve,
  runFigures,
  runMmm,
  saturate,
  spendFillKey,
  startingModel,
  tCritical95,
  validateAdjustment,
  validateMmmSettings,
  validateModelChange,
  validateSpendFills,
  valueAttribution,
  weeklySpendFromFacts,
  type AttributionRecords,
  type FigureAdjustment,
  type FigurePublication,
  type Journey,
  type JourneyRecords,
  type MmmInputSet,
  type MmmRun,
  type ModelChange,
  type PublishContext,
  type PublishableFigure,
} from '@/data/enterprise/attribution';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { MIX_PERIODS, getChannelsSeed } from '@/data/enterprise/channels';
import { getCommerceSeed, weeklySalesTotal } from '@/data/enterprise/commerce';
import {
  attributionSources,
  attributionTotals,
  channelTotals,
  compareWithAttribution,
  getConnectorsSeed,
  inPeriod,
  periodRange,
  rowCost,
  templateFor,
} from '@/data/enterprise/connectors';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { confidenceFor, getLoopSeed, testResult, type LoopTest } from '@/data/enterprise/loop';
import { getScorecardSeed } from '@/data/enterprise/scorecard';
import { getPackDB } from '@/data/seed';
import { fmtDateShort } from '@/lib/format';
import { DEFAULT_LOCALE } from '@/lib/i18n';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AttributionPage from '@/pages/AttributionPage';
import { ATTRIBUTION_MODELS, attributeCampaign, type AttributionModelKey } from '@/services/attribution';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
type Pack = (typeof PACKS)[number];
const add = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

function recordsOf(pack: Pack): JourneyRecords {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const connectors = getConnectorsSeed(pack);
  const accounts = getAccountsSeed(pack);
  const commerce = getCommerceSeed(pack);
  return {
    db,
    channels: getChannelCreativeSeed(pack).channels,
    results: connectors.results,
    retailRows: connectors.retailRows,
    conversions: getAdtechSeed(pack).conversions,
    accounts: accounts.accounts,
    contacts: accounts.contacts,
    touches: accounts.touches,
    opportunities: accounts.opportunities,
    purchases: commerce.purchases,
    partnerOrders: commerce.partnerOrders,
    relationships: getCustomerDataSeed(pack).relationships,
    pack,
    currencyOf: (id) => edb.brandProfiles.find((p) => p.brandId === id)?.reportingCurrency ?? 'USD',
  };
}

const campaignsOf = (pack: Pack, brandId: string) => getPackDB(pack).campaigns.filter((c) => c.brandId === brandId).map((c) => c.id);
const complete = (sets: readonly MmmInputSet[]) => sets.filter((s) => missingSpendWeeks(s).length === 0);
const blocked = (sets: readonly MmmInputSet[]) => sets.filter((s) => missingSpendWeeks(s).length > 0);

/** A small clean set, so a rule can be proved without leaning on the seed. */
function tinySet(overrides: Partial<MmmInputSet> = {}): MmmInputSet {
  const weeks = mmmWeekStarts().map((weekStart, index) => {
    const a = 100 + 80 * ((index * 7) % 5);
    const b = 50 + 40 * ((index * 3) % 4);
    return {
      weekStart,
      sales: 1000 + a * 2 + b + ((index * 13) % 7),
      actual: false,
      price: 10 + ((index * 5) % 3) * 0.2,
      distributionPct: 60 + index * 0.2,
      seasonalIndex: 1 + ((index * 11) % 9) / 100,
      spend: { A: a, B: b } as Record<string, number | null>,
    };
  });
  return {
    id: 'T', name: 'Tiny', brandId: 'BRD-T', productId: '', currency: 'USD', salesSource: '', spendShare: 1,
    channelIds: ['A', 'B'], weeks, adstockDecay: 0.3, usePrice: true, useDistribution: true, useSeasonality: true,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* Seed                                                                */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getAttributionSeed(pack);
  const { salesFacts } = getCommerceSeed(pack);
  const { periodFacts } = getChannelsSeed(pack);
  const modelOf = (id: string) => businessModelOf(id, edb);
  const selling = db.brands.filter((b) => weeklySalesTotal(salesFacts, { brandIds: [b.id] }).length > 0);

  it('links to real records', () => {
    expect(assertAttributionLinks(seed, db, edb)).toEqual([]);
  });

  it('gives every brand a default model, and logs the change that set it', () => {
    expect(seed.settings.map((s) => s.brandId).sort()).toEqual(db.brands.map((b) => b.id).sort());
    for (const setting of seed.settings) expect(setting.modelKey).toBe(startingModel(modelOf(setting.brandId)));
    expect(seed.modelChanges.length).toBeGreaterThan(0);
    for (const change of seed.modelChanges) expect(change.shifts.length).toBeGreaterThan(0);
  });

  it('models B2C per product and everything else per brand', () => {
    expect(selling.length).toBeGreaterThan(0);
    for (const brand of selling) {
      const own = complete(seed.inputSets.filter((s) => s.brandId === brand.id));
      expect(own.length).toBeGreaterThan(0);
      if (modelOf(brand.id) === 'B2C') expect(own.every((s) => s.productId !== '')).toBe(true);
      else expect(own.map((s) => s.productId)).toEqual(['']);
    }
  });

  it('seeds a set with missing spend weeks on every selling brand', () => {
    for (const brand of selling) {
      const gaps = blocked(seed.inputSets.filter((s) => s.brandId === brand.id));
      expect(gaps).toHaveLength(1);
      expect(add(missingSpendWeeks(gaps[0]).map((m) => m.weeks.length))).toBe(5);
    }
  });

  it('reads the real sales weeks through weeklySalesTotal and keeps them as they are', () => {
    for (const set of complete(seed.inputSets)) {
      const filter = set.productId ? { productIds: [set.productId] } : { brandIds: [set.brandId] };
      const actual = weeklySalesTotal(salesFacts, filter);
      expect(set.weeks.filter((w) => w.actual).map((w) => [w.weekStart, w.sales])).toEqual(actual.map((a) => [a.weekStart, a.amount]));
      expect(set.weeks).toHaveLength(MMM_WEEKS);
    }
  });

  it('spreads each full quarter of period facts over its weeks without losing any', () => {
    const full = MIX_PERIODS.slice(1, 4);
    for (const fact of periodFacts.filter((f) => full.some((p) => p.id === f.periodId))) {
      const weeks = weeklySpendFromFacts(periodFacts, fact.brandId, fact.channelId);
      const inQuarter = [...weeks].filter(([week]) => inPeriod(week, fact.periodId)).map(([, amount]) => amount);
      expect(add(inQuarter)).toBe(fact.spend);
    }
  });

  it('has a run for every complete set, and none for a blocked one', () => {
    const ran = new Set(seed.runs.map((r) => r.inputSetId));
    for (const set of complete(seed.inputSets)) expect(ran.has(set.id)).toBe(true);
    for (const set of blocked(seed.inputSets)) expect(ran.has(set.id)).toBe(false);
    expect(seed.runs.some((r) => r.status === 'Awaiting approval')).toBe(true);
  });

  it('seeds at least one channel that crosses zero in every run, and fits well enough to read', () => {
    for (const run of seed.runs) {
      expect(run.channels.some((c) => c.signal === NOT_DISTINGUISHABLE && c.contributionLow <= 0 && c.contributionHigh >= 0)).toBe(true);
      expect(run.fit.rSquared).toBeGreaterThan(0.7);
    }
  });

  it('seeds an unlabelled figure per selling brand, and publishes only labelled ones', () => {
    expect(seed.adjustments.map((a) => a.brandId).sort()).toEqual(selling.map((b) => b.id).sort());
    expect(seed.adjustments.every((a) => a.label === null)).toBe(true);
    expect(seed.publications.length).toBeGreaterThan(0);
    expect(seed.publications.every((p) => ['Tested', 'Modelled', 'Judgement'].includes(p.label))).toBe(true);
  });

  it('is deterministic: the same inputs give the same run', () => {
    const set = complete(seed.inputSets)[0];
    const first = runMmm(set, { actorId: 'A', at: 'T' });
    const second = runMmm(set, { actorId: 'A', at: 'T' });
    expect(first).toEqual(second);
  });
});

/* ------------------------------------------------------------------ */
/* FR-5.3.05, closing the wave 5 gap                                   */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('FR-5.3.05 channel view against this page on the %s pack', (pack) => {
  const records = recordsOf(pack);
  const { db, channels, results, retailRows, conversions } = records;
  const plan = getChannelsSeed(pack);

  const pageTotals = (channel: (typeof channels)[number], brandId: string, periodId: string, modelKey: AttributionModelKey) =>
    channelTotals({
      db, channel, brandId, periodId, modelKey,
      campaignIds: campaignsOf(pack, brandId),
      lines: plan.lines, facts: plan.periodFacts, results, retailRows, conversions,
    });

  /* Worked out here from the raw rows, so the proof does not lean on either module. */
  function fromRawRows(channel: (typeof channels)[number], brandId: string, periodId: string, modelKey: AttributionModelKey): number {
    const { start, end } = periodRange(periodId);
    const within = (date: string) => date.slice(0, 10) >= start && date.slice(0, 10) <= end;
    const period = { ...db, metricResults: db.metricResults.filter((m) => within(m.period)) };
    const campaignIds = campaignsOf(pack, brandId);
    const delivery = channel.channelId
      ? add(campaignIds.map((id) => attributeCampaign(period, id, modelKey).allocations.find((a) => a.channelId === channel.channelId)?.value ?? 0))
      : 0;
    const template = templateFor(channel.kind);
    const rows = template
      ? results.filter((r) => r.status === 'Accepted' && r.brandId === brandId && r.channelId === channel.id && within(r.week) && campaignIds.includes(r.campaignId))
      : [];
    const reported = template ? add(rows.map((r) => Number(r.values[template.conversionKey]))) : 0;
    const retail = channel.kind === 'retail-media'
      ? add(retailRows.filter((r) => r.campaignId !== '' && r.brandId === brandId && within(r.week) && campaignIds.includes(r.campaignId)).map((r) => r.sales))
      : 0;
    const returned = conversions.filter((c) => c.brandId === brandId && c.channelId === channel.id && within(c.at) && campaignIds.includes(c.campaignId)).length;
    return delivery + reported + retail + returned;
  }

  it('matches for every channel with data, every brand, period and model', () => {
    let compared = 0;
    const withData = new Set<string>();
    for (const brand of db.brands) {
      const campaignIds = campaignsOf(pack, brand.id);
      for (const period of MIX_PERIODS) {
        const comparison = modelComparison(records, campaignIds, period.id);
        for (const row of comparison.rows) {
          const channel = channels.find((c) => c.id === row.id)!;
          withData.add(channel.id);
          for (const { key } of ATTRIBUTION_MODELS) {
            const totals = pageTotals(channel, brand.id, period.id, key);
            const service = attributionTotals({ db, channel, campaignIds, periodId: period.id, modelKey: key, results, retailRows, conversions });
            expect(compareWithAttribution(totals, service)).toMatchObject({ covered: true, matches: true });
            expect(totals.credited).toBeCloseTo(row.credited[key], 6);
            expect(row.credited[key]).toBeCloseTo(fromRawRows(channel, brand.id, period.id, key), 6);
            compared += 1;
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(0);
    /* Connector-only and AdTech-only channels are the ones the gap left out. */
    const connectorOnly = channels.filter((c) => !c.channelId && templateFor(c.kind) && withData.has(c.id));
    expect(connectorOnly.length).toBeGreaterThan(0);
    expect(channels.some((c) => !c.channelId && !templateFor(c.kind) && withData.has(c.id))).toBe(true);
  });

  it('reports the register channels nothing can feed, rather than claim a match', () => {
    const unreachable = channels.filter((c) => attributionSources(c, conversions).length === 0);
    for (const channel of unreachable) {
      const brand = db.brands[0];
      const totals = pageTotals(channel, brand.id, MIX_PERIODS[0].id, 'linear');
      expect(totals.covered).toBe(false);
      expect(compareWithAttribution(totals, null)).toMatchObject({ covered: false, matches: false });
    }
  });

  it('adds AdTech conversions and keeps the view-through label', () => {
    const conversion = conversions.find((c) => c.kind === 'View-through')!;
    const channel = channels.find((c) => c.id === conversion.channelId)!;
    const period = MIX_PERIODS.find((p) => inPeriod(conversion.at, p.id))!;
    const without = attributionTotals({ db, channel, campaignIds: campaignsOf(pack, conversion.brandId), periodId: period.id, modelKey: 'linear', results, retailRows, conversions: [] });
    const withIt = attributionTotals({ db, channel, campaignIds: campaignsOf(pack, conversion.brandId), periodId: period.id, modelKey: 'linear', results, retailRows, conversions });
    expect(withIt.adtechCredited).toBeGreaterThan(0);
    expect(withIt.credited - without.credited).toBe(withIt.adtechCredited);
    expect(withIt.viewThrough).toBe(conversions.filter((c) => c.brandId === conversion.brandId && c.channelId === channel.id && c.kind === 'View-through' && inPeriod(c.at, period.id)).length);
  });

  it('counts accepted rows only', () => {
    const accepted = results.find((r) => r.status === 'Accepted')!;
    const channel = channels.find((c) => c.id === accepted.channelId)!;
    const period = MIX_PERIODS.find((p) => inPeriod(accepted.week, p.id))!;
    const input = { db, channel, campaignIds: campaignsOf(pack, accepted.brandId), periodId: period.id, modelKey: 'linear' as const, retailRows, conversions };
    const before = attributionTotals({ ...input, results });
    const after = attributionTotals({ ...input, results: [...results, { ...accepted, id: 'X', status: 'Rejected' as const }] });
    expect(after.credited).toBe(before.credited);
  });

  it('holds a cost total the same way, so nothing else moved', () => {
    const accepted = results.find((r) => r.status === 'Accepted')!;
    const channel = channels.find((c) => c.id === accepted.channelId)!;
    const template = templateFor(channel.kind)!;
    const period = MIX_PERIODS.find((p) => inPeriod(accepted.week, p.id))!;
    const own = results.filter((r) => r.status === 'Accepted' && r.channelId === channel.id && r.brandId === accepted.brandId && inPeriod(r.week, period.id));
    expect(pageTotals(channel, accepted.brandId, period.id, 'linear').connectorCost).toBeCloseTo(add(own.map((r) => rowCost(template, r.values))), 6);
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.1.01 Models                                                    */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('FR-8.1.01 models on the %s pack', (pack) => {
  const records = recordsOf(pack);
  const { db } = records;
  const edb = getEnterpriseDB(pack);
  const period = MIX_PERIODS[0].id;
  const seed = getAttributionSeed(pack);
  const modelOf = (id: string) => businessModelOf(id, edb);

  it('shows all five for the period, each adding up to the same total', () => {
    let moved = false;
    for (const brand of db.brands) {
      const { rows, totals, unattributed } = modelComparison(records, campaignsOf(pack, brand.id), period);
      for (const { key } of ATTRIBUTION_MODELS) {
        expect(totals[key]).toBeCloseTo(totals.linear, 6);
        expect(add(rows.map((r) => r.credited[key])) + unattributed).toBeCloseTo(totals[key], 6);
      }
      if (rows.some((r) => Math.abs(r.credited['first-touch'] - r.credited['last-touch']) > 1e-6)) moved = true;
    }
    expect(moved).toBe(true);
  });

  it('rolls up to the enterprise as the sum of the brands, by a separate route', () => {
    const brandIds = db.brands.map((b) => b.id);
    const rollup = enterpriseRollup(brandRollupRows({
      records, brandIds, campaignIdsOf: (id) => campaignsOf(pack, id), periodId: period,
      settings: seed.settings, modelOf, nameOf: (id) => id,
    }));
    /* All the campaigns at once, never going through a brand row. */
    const everything = modelComparison(records, db.campaigns.map((c) => c.id), period);
    for (const { key } of ATTRIBUTION_MODELS) {
      expect(rollup.credited[key]).toBeCloseTo(everything.totals[key], 6);
      expect(rollup.credited[key]).toBeCloseTo(add(rollup.rows.map((r) => r.credited[key])), 6);
    }
    expect(rollup.defaultCredited).toBeCloseTo(add(rollup.rows.map((r) => r.credited[r.defaultModel])), 6);
  });

  it('logs a change with its before and after, and only for the analytics director', () => {
    const brand = db.brands.find((b) => modelComparison(records, campaignsOf(pack, b.id), period).rows.length > 0)!;
    const { rows } = modelComparison(records, campaignsOf(pack, brand.id), period);
    const current = defaultModelOf(seed.settings, brand.id, modelOf(brand.id));
    const to: AttributionModelKey = current === 'first-touch' ? 'last-touch' : 'first-touch';
    const input = { brandId: brand.id, current, rows, periodId: period, actorId: 'STK-X' };

    const made = changeDefaultModel({ ...input, role: ANALYTICS_DIRECTOR_ROLE, draft: { to, reason: 'Testing' } });
    if (made.ok === false) throw new Error('expected a change');
    expect(made.setting).toMatchObject({ brandId: brand.id, modelKey: to, setBy: 'STK-X' });
    expect(made.change).toMatchObject({ from: current, to, reason: 'Testing', periodId: period, changedBy: 'STK-X' });
    for (const shift of made.change.shifts) {
      const row = rows.find((r) => r.id === shift.channelId)!;
      expect(shift.before).toBe(row.credited[current]);
      expect(shift.after).toBe(row.credited[to]);
    }

    expect(changeDefaultModel({ ...input, role: 'Campaign Manager', draft: { to, reason: 'Testing' } }).ok).toBe(false);
    expect(changeDefaultModel({ ...input, role: ANALYTICS_DIRECTOR_ROLE, draft: { to: current, reason: 'Testing' } }).ok).toBe(false);
    expect(changeDefaultModel({ ...input, role: ANALYTICS_DIRECTOR_ROLE, draft: { to, reason: ' ' } }).ok).toBe(false);
  });
});

describe('FR-8.1.01 rules', () => {
  it('asks for a new model and a reason', () => {
    expect(validateModelChange({ to: '', reason: '' }, 'linear')).toMatchObject({ to: expect.any(String), reason: expect.any(String) });
    expect(validateModelChange({ to: 'linear', reason: 'x' }, 'linear').to).toContain('already');
    expect(validateModelChange({ to: 'first-touch', reason: 'x' }, 'linear')).toEqual({});
  });

  it('orders the comparison by the biggest movement', () => {
    const credited = (first: number, last: number) => ({ 'first-touch': first, 'last-touch': last, linear: 0, 'time-decay': 0, 'position-based': 0 });
    const row = (id: string, first: number, last: number) => ({ id, name: id, sources: [], touches: 0, connectorRows: 0, connectorCredited: 0, adtechCredited: 0, viewThrough: 0, credited: credited(first, last) });
    expect(modelShifts([row('A', 1, 2), row('B', 10, 1)], 'first-touch', 'last-touch').map((s) => s.channelId)).toEqual(['B', 'A']);
  });

  it('sets the roles from the mapping, with the enterprise roles seeing every brand', () => {
    expect(ANALYTICS_DIRECTOR_ROLE).toBe('CMO');
    expect(ECONOMETRICIAN_ROLE).toBe('Campaign Manager');
    expect(DATA_ANALYST_ROLE).toBe('Campaign Manager');
    expect(FINANCE_VALIDATOR_ROLE).toBe('Executive');
    expect(canSetDefaultModel('CMO')).toBe(true);
    expect(canSetDefaultModel('Campaign Manager')).toBe(false);
    expect(canEditMmm('Campaign Manager')).toBe(true);
    expect(canEditMmm('CMO')).toBe(false);
    expect(canApproveRun('CMO')).toBe(true);
    expect(canApproveRun('Campaign Manager')).toBe(false);
    expect(canValidateRun('Executive')).toBe(true);
    expect(canPublishFigures('Executive')).toBe(false);
    const brands = [{ id: 'A' }, { id: 'B' }];
    expect(attributionBrandIds('Executive', [], brands)).toEqual(['A', 'B']);
    expect(attributionBrandIds('Brand Manager', ['B'], brands)).toEqual(['B']);
  });

  it('reads B2B as pipeline and accounts, and B2C as revenue', () => {
    expect(attributionLens('B2B')).toMatchObject({ valueLabel: 'Pipeline attributed', unit: 'account', showsPipeline: true, showsRevenue: false });
    expect(attributionLens('B2C')).toMatchObject({ valueLabel: 'Revenue attributed', unit: 'individual', showsPipeline: false, showsRevenue: true });
    expect(attributionLens('mixed')).toMatchObject({ showsPipeline: true, showsRevenue: true });
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.1.02 Journeys                                                  */
/* ------------------------------------------------------------------ */

describe('FR-8.1.02 path rules', () => {
  const journey = (id: string, channels: string[], kind: Journey['kind'] = 'account'): Journey => ({
    id, kind, source: 'Opportunity', brandId: 'B', regionId: '', productId: '', subjectId: 'S', at: '2026-08-01', value: 10, currency: 'USD',
    touches: channels.map((channelId, index) => ({ channelId, at: `2026-07-0${index + 1}` })),
  });
  const three = [journey('1', ['E', 'W']), journey('2', ['E', 'W']), journey('3', ['E', 'W'])];

  it('hides a path below the minimum and keeps only its count', () => {
    const view = journeyPaths([...three, journey('4', ['S']), journey('5', ['S', 'W'])], 3);
    expect(view.visible.map((p) => p.sequence)).toEqual([['E', 'W']]);
    expect(view.visible[0]).toMatchObject({ conversions: 3, touches: 2, value: 30 });
    expect(view).toMatchObject({ hiddenPaths: 2, hiddenConversions: 2 });
    expect(view.byTouches).toEqual([{ id: '2', touches: 2, paths: 1, conversions: 3 }]);
  });

  it('shows a path that reaches the minimum exactly, and hides it one above', () => {
    expect(journeyPaths(three, 3).visible).toHaveLength(1);
    expect(journeyPaths(three, 4).visible).toHaveLength(0);
    expect(journeyPaths(three, 4).hiddenPaths).toBe(1);
  });

  it('groups by the last touches, and keeps accounts and profiles apart', () => {
    const long = ['A', 'B', 'C', 'D', 'E', 'F'];
    const view = journeyPaths([journey('1', long), journey('2', ['Z', ...long])], 2);
    expect(view.visible[0].sequence).toEqual(long.slice(-MAX_PATH_TOUCHES));
    expect(view.visible[0].averageTouches).toBe(6.5);
    expect(view.byTouches.map((r) => [r.touches, r.conversions])).toEqual([[6, 1], [7, 1]]);
    expect(journeyPaths([journey('1', ['E']), journey('2', ['E'], 'profile')], 2).visible).toHaveLength(0);
  });

  it('leaves a journey with no touch out of the paths, and shows its value as unattributed', () => {
    const none = journey('1', []);
    expect(journeyPaths([none], 1).visible).toHaveLength(0);
    expect(valueAttribution([none, journey('2', ['E'])])).toMatchObject({ total: 20, unattributed: 10 });
  });

  it('converts when a list mixes currencies, so euros never add to dollars', () => {
    const euro = { ...journey('1', ['E']), currency: 'EUR' };
    const view = journeyPaths([euro, journey('2', ['E'])], 2);
    expect(view.currency).toBe('USD');
    expect(view.visible[0].value).toBeCloseTo(10 * usdPerUnit('EUR') + 10, 6);
  });
});

describe.each(PACKS)('FR-8.1.02 journeys on the %s pack', (pack) => {
  const records = recordsOf(pack);
  const { db } = records;
  const edb = getEnterpriseDB(pack);
  const period = MIX_PERIODS[0].id;
  const all = db.brands.map((b) => b.id);
  const journeys = journeysFor(records, all, period);

  it('has B2B account and B2C profile paths, with some hidden', () => {
    expect(journeys.accounts.length).toBeGreaterThan(0);
    expect(journeys.profiles.length).toBeGreaterThan(0);
    const accounts = journeyPaths(journeys.accounts);
    const profiles = journeyPaths(journeys.profiles);
    expect(accounts.visible.length + profiles.visible.length).toBeGreaterThan(0);
    expect(accounts.hiddenPaths + profiles.hiddenPaths).toBeGreaterThan(0);
    for (const path of [...accounts.visible, ...profiles.visible]) expect(path.conversions).toBeGreaterThanOrEqual(MIN_PATH_CONVERSIONS);
  });

  it('builds account paths from seeded touches and AdTech conversions', () => {
    const touched = journeys.accounts.find((j) => j.source === 'AdTech conversion' && j.touches.length > 1)!;
    expect(touched.touches[touched.touches.length - 1].at).toBe(touched.at);
    const before = touched.touches.slice(0, -1);
    expect(before.every((t) => t.at <= touched.at)).toBe(true);
    expect(accountJourneys(records, period).filter((j) => j.source === 'AdTech conversion')).toHaveLength(records.conversions.filter((c) => c.unit === 'account' && c.accountId && inPeriod(c.at, period)).length);
  });

  it('spreads pipeline by all five models without losing any, and skips lost deals', () => {
    const pipeline = pipelineJourneys(records, period);
    const value = valueAttribution(pipeline);
    for (const { key } of ATTRIBUTION_MODELS) expect(add(value.rows.map((r) => r.credited[key])) + value.unattributed).toBeCloseTo(value.total, 4);
    const lost = records.opportunities.filter((o) => o.stage === 'Closed lost').map((o) => o.id);
    expect(pipeline.some((j) => lost.includes(j.id))).toBe(false);
  });

  it('cuts by persona where the data exists, and adds up to what it covers', () => {
    const list = [...journeys.pipeline, ...journeys.accounts, ...journeys.profiles];
    const cut = personaCut(list, 'linear');
    expect(cut.rows.length).toBeGreaterThan(0);
    for (const row of cut.rows) expect(db.customerPersonas.some((p) => p.id === row.id)).toBe(true);
    const covered = list.filter((j) => j.touches.some((t) => t.personaId));
    expect(cut.withoutPersona).toBe(list.length - covered.length);
    expect(add(cut.rows.map((r) => r.conversions))).toBeCloseTo(covered.length, 6);
  });

  it('shows account influence for the B2B brands, tied to real pipeline', () => {
    const b2b = db.brands.filter((b) => businessModelOf(b.id, edb) !== 'B2C').map((b) => b.id);
    const rows = accountInfluence({ ...records, brandIds: b2b }, period);
    expect(rows.length).toBeGreaterThan(0);
    const influenced = rows.find((r) => r.influence === 'Pipeline influenced')!;
    expect(influenced.openPipeline + influenced.wonValue).toBeGreaterThan(0);
    expect(rows.every((r) => r.touches > 0)).toBe(true);
  });

  it('narrows to one brand and one region', () => {
    const brand = journeys.accounts[0].brandId;
    const own = journeysFor(records, [brand], period);
    expect(own.accounts.every((j) => j.brandId === brand)).toBe(true);
    const regionId = own.accounts.find((j) => j.regionId)?.regionId as string;
    expect(journeysFor(records, [brand], period, regionId).accounts.every((j) => j.regionId === regionId || j.regionId === '')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.1.03 The regression and the run                                */
/* ------------------------------------------------------------------ */

describe('the regression', () => {
  it('recovers a known line exactly', () => {
    const x = [1, 2, 3, 4, 5, 6, 7, 8];
    const fit = fitOls([x], x.map((v) => 3 + 2 * v))!;
    expect(fit.coefficients[0]).toBeCloseTo(3, 8);
    expect(fit.coefficients[1]).toBeCloseTo(2, 8);
    expect(fit.rSquared).toBeCloseTo(1, 8);
    expect(fit.rmse).toBeCloseTo(0, 6);
  });

  it('matches a hand calculation, statistics included', () => {
    /* Slope 0.6 and intercept 2.2, worked out by hand for these five points. */
    const fit = fitOls([[1, 2, 3, 4, 5]], [2, 4, 5, 4, 5])!;
    expect(fit.coefficients[0]).toBeCloseTo(2.2, 8);
    expect(fit.coefficients[1]).toBeCloseTo(0.6, 8);
    expect(fit.rSquared).toBeCloseTo(0.6, 8);
    expect(fit.adjustedRSquared).toBeCloseTo(1 - 0.4 * (4 / 3), 8);
    expect(fit.degreesOfFreedom).toBe(3);
    /* RSS 2.4: RMSE is sqrt(2.4 / 5), and the slope's error is sqrt((2.4 / 3) / 10). */
    expect(fit.rmse).toBeCloseTo(Math.sqrt(2.4 / 5), 8);
    expect(fit.standardErrors[1]).toBeCloseTo(Math.sqrt(0.08), 8);
    expect(fit.standardErrors[0]).toBeCloseTo(Math.sqrt(0.8 * (1 / 5 + 9 / 10)), 8);
  });

  it('solves several columns at once', () => {
    const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const b = [5, 1, 4, 2, 8, 3, 9, 1, 7, 2];
    const fit = fitOls([a, b], a.map((v, i) => 10 + 1.5 * v - 2 * b[i]))!;
    expect(fit.coefficients.map((c) => Math.round(c * 1e6) / 1e6)).toEqual([10, 1.5, -2]);
  });

  it('refuses columns it cannot separate, and too few rows', () => {
    const x = [1, 2, 3, 4, 5, 6];
    expect(fitOls([x, x.map((v) => v * 2)], x)).toBeNull();
    expect(fitOls([x.map(() => 7)], x)).toBeNull();
    expect(fitOls([[1, 2]], [1, 2])).toBeNull();
  });

  it('carries spend over and saturates it', () => {
    expect(adstock([100, 0, 0], 0.5)).toEqual([100, 50, 25]);
    expect(adstock([100, 100], 0)).toEqual([100, 100]);
    expect(saturate(0, 10)).toBe(0);
    expect(saturate(20, 10) / saturate(10, 10)).toBeLessThan(2);
  });

  it('gives Student t critical values close to the tables', () => {
    expect(tCritical95(10)).toBeCloseTo(2.228, 1);
    expect(tCritical95(30)).toBeCloseTo(2.042, 2);
    expect(tCritical95(1000)).toBeCloseTo(1.962, 2);
  });
});

describe('FR-8.1.03 the run', () => {
  it('blocks a run with missing spend weeks and lists them', () => {
    const [first, second] = mmmWeekStarts();
    const set = tinySet();
    const holed = { ...set, weeks: set.weeks.map((w) => (w.weekStart === first || w.weekStart === second ? { ...w, spend: { ...w.spend, A: null } } : w)) };
    expect(missingSpendWeeks(holed)).toEqual([{ channelId: 'A', weeks: [first, second] }]);
    const result = runMmm(holed, { actorId: 'A', nameOf: () => 'Alpha' });
    expect(result.ok).toBe(false);
    if (result.ok === false) {
      expect(result.blockers[0].weeks).toEqual([first, second]);
      expect(result.blockers[0].message).toContain(first);
      expect(result.blockers[0].message).toContain(second);
      expect(result.blockers[0].message).toContain('Alpha');
    }
  });

  it('treats a key that is not there as missing, and a zero as a value', () => {
    const set = tinySet();
    const week = set.weeks[3];
    const absent = { ...set, weeks: set.weeks.map((w) => (w === week ? { ...w, spend: { B: 1 } } : w)) };
    expect(missingSpendWeeks(absent)).toEqual([{ channelId: 'A', weeks: [week.weekStart] }]);
    const zero = { ...set, weeks: set.weeks.map((w) => (w === week ? { ...w, spend: { A: 0, B: 1 } } : w)) };
    expect(missingSpendWeeks(zero)).toEqual([]);
  });

  it('also blocks missing sales, too little history and an impossible carry-over', () => {
    const set = tinySet();
    const noSales = { ...set, weeks: set.weeks.map((w, i) => (i === 0 ? { ...w, sales: null } : w)) };
    expect(mmmRunBlockers(noSales).map((b) => b.field)).toEqual(['sales']);
    expect(mmmRunBlockers({ ...set, weeks: set.weeks.slice(0, 5) }).map((b) => b.field)).toEqual(['weeks']);
    expect(mmmRunBlockers({ ...set, adstockDecay: 0.95 }).map((b) => b.field)).toEqual(['decay']);
    expect(mmmRunBlockers(set)).toEqual([]);
  });

  it('validates the settings and the entered spend', () => {
    const draft = { adstockDecay: '0.4', usePrice: true, useDistribution: true, useSeasonality: true };
    expect(validateMmmSettings(draft)).toEqual({});
    expect(validateMmmSettings({ ...draft, adstockDecay: '2' }).adstockDecay).toBeDefined();
    expect(validateMmmSettings({ ...draft, adstockDecay: '' }).adstockDecay).toBeDefined();
    expect(validateSpendFills({ a: '100', b: '', c: '-1', d: 'x' })).toEqual({ c: expect.any(String), d: expect.any(String) });
  });

  it('unblocks once every missing week holds a value, and not before', () => {
    const [first, second] = mmmWeekStarts();
    const set = tinySet();
    const holed = { ...set, weeks: set.weeks.map((w) => (w.weekStart === first || w.weekStart === second ? { ...w, spend: { ...w.spend, A: null } } : w)) };
    const part = { ...holed, weeks: applySpendFills(holed.weeks, { [spendFillKey('A', first)]: '120', [spendFillKey('A', second)]: '' }) };
    expect(missingSpendWeeks(part)).toEqual([{ channelId: 'A', weeks: [second] }]);
    const whole = { ...part, weeks: applySpendFills(part.weeks, { [spendFillKey('A', second)]: '0' }) };
    expect(missingSpendWeeks(whole)).toEqual([]);
    expect(runMmm(whole, { actorId: 'A' }).ok).toBe(true);
  });

  it('computes rather than recalls: a changed input changes the fit', () => {
    const set = tinySet();
    const run = (s: MmmInputSet) => {
      const result = runMmm(s, { actorId: 'A' });
      if (result.ok === false) throw new Error('expected a run');
      return result.run;
    };
    const base = run(set);
    expect(base.fit.observations).toBe(MMM_WEEKS);
    expect(base.fit.parameters).toBe(6);
    expect(base.status).toBe('Awaiting approval');
    expect(run({ ...set, adstockDecay: 0.6 }).fit.rSquared).not.toBe(base.fit.rSquared);
    expect(run({ ...set, usePrice: false }).fit.parameters).toBe(5);
    expect(run({ ...set, usePrice: false }).drivers.map((d) => d.term)).toEqual(['Baseline', 'Distribution', 'Seasonality']);
    const moved = run({ ...set, weeks: set.weeks.map((w, i) => (i === 10 ? { ...w, sales: (w.sales ?? 0) * 3 } : w)) });
    expect(moved.fit.rmse).toBeGreaterThan(base.fit.rmse);
  });

  it('leaves out a channel with no spend and says so', () => {
    const set = tinySet();
    const result = runMmm({ ...set, weeks: set.weeks.map((w) => ({ ...w, spend: { ...w.spend, B: 0 } })) }, { actorId: 'A' });
    if (result.ok === false) throw new Error('expected a run');
    expect(result.run.channels.map((c) => c.channelId)).toEqual(['A']);
    expect(result.run.dropped).toEqual([{ channelId: 'B', reason: 'No spend in the window.' }]);
  });

  it('splits sales into baseline and channels with nothing left over', () => {
    const result = runMmm(tinySet(), { actorId: 'A' });
    if (result.ok === false) throw new Error('expected a run');
    const { run } = result;
    expect(run.baseSales + add(run.channels.map((c) => c.contribution))).toBeCloseTo(run.totalSales, 4);
    expect(add(run.series.map((s) => s.fitted))).toBeCloseTo(run.totalSales, 3);
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.1.04 Results                                                   */
/* ------------------------------------------------------------------ */

describe('FR-8.1.04 results', () => {
  const channel = (channelId: string, contribution: number, low: number, high: number) => ({
    channelId, contribution, contributionLow: low, contributionHigh: high, signal: channelSignal(low, high),
  }) as MmmRun['channels'][number];
  const nameOf = (id: string) => `Channel ${id}`;

  it('labels an interval that crosses zero, and only that', () => {
    expect(channelSignal(-1, 1)).toBe(NOT_DISTINGUISHABLE);
    expect(channelSignal(0, 1)).toBe(NOT_DISTINGUISHABLE);
    expect(channelSignal(-1, 0)).toBe(NOT_DISTINGUISHABLE);
    expect(channelSignal(0.1, 1)).toBe('Positive');
    expect(channelSignal(-1, -0.1)).toBe('Negative');
  });

  it('flags a difference above the level with a note, and leaves one below it', () => {
    const run = { channels: [channel('A', 60, 50, 70), channel('B', 40, -5, 80)] };
    const near = compareMmmWithMta({ run, mtaCredit: { A: 55, B: 45 }, modelName: 'Linear', nameOf });
    expect(near.every((r) => !r.flagged && r.note === '')).toBe(true);

    const far = compareMmmWithMta({ run, mtaCredit: { A: 20, B: 80 }, modelName: 'Linear', nameOf });
    expect(far.every((r) => r.flagged)).toBe(true);
    const a = far.find((r) => r.id === 'A')!;
    expect(a.differencePts).toBeCloseTo(40, 6);
    expect(a.note).toContain('40.0 points more than Linear');
    const b = far.find((r) => r.id === 'B')!;
    expect(b.note).toContain('points less than Linear');
    expect(b.note).toContain('not distinguishable from zero');
  });

  it('holds the level exactly: at the level is not above it', () => {
    const run = { channels: [channel('A', 60, 50, 70), channel('B', 40, 30, 50)] };
    const rows = compareMmmWithMta({ run, mtaCredit: { A: 50, B: 50 }, modelName: 'Linear', nameOf });
    expect(rows.find((r) => r.id === 'A')?.differencePts).toBeCloseTo(RECONCILIATION_LEVEL_PTS, 6);
    expect(rows.some((r) => r.flagged)).toBe(false);
    expect(compareMmmWithMta({ run, mtaCredit: { A: 50, B: 50 }, modelName: 'Linear', nameOf, levelPts: 5 }).filter((r) => r.flagged)).toHaveLength(2);
  });

  it('lists a channel outside the model without flagging it, and says when MTA has nothing', () => {
    const run = { channels: [channel('A', 60, 50, 70)] };
    const rows = compareMmmWithMta({ run, mtaCredit: { A: 5, Z: 50 }, modelName: 'Linear', nameOf });
    expect(rows.find((r) => r.id === 'Z')).toMatchObject({ mmmSharePct: null, flagged: false });
    expect(compareMmmWithMta({ run, mtaCredit: {}, modelName: 'Linear', nameOf })[0]).toMatchObject({ mtaSharePct: null, flagged: false });
  });

  it('writes a note either way', () => {
    expect(reconciliationNote({ name: 'X', differencePts: 12, model: 'Linear', signal: 'Positive' })).toContain('more');
    expect(reconciliationNote({ name: 'X', differencePts: -12, model: 'Linear', signal: 'Positive' })).toContain('incrementality');
  });
});

describe.each(PACKS)('FR-8.1.04 seeded results on the %s pack', (pack) => {
  const seed = getAttributionSeed(pack);
  const records = recordsOf(pack);

  it('keeps every interval around its estimate', () => {
    for (const run of seed.runs) {
      for (const c of run.channels) {
        expect(c.contributionLow).toBeLessThanOrEqual(c.contribution);
        expect(c.contributionHigh).toBeGreaterThanOrEqual(c.contribution);
        expect(c.signal).toBe(channelSignal(c.coefficientLow, c.coefficientHigh));
      }
    }
  });

  it('draws response curves that rise and flatten', () => {
    const run = seed.runs[0];
    const channel = run.channels.find((c) => c.signal === 'Positive')!;
    const curve = responseCurve(channel, run.adstockDecay);
    expect(curve[0]).toMatchObject({ multiple: 0, response: 0 });
    for (let i = 1; i < curve.length; i += 1) expect(curve[i].response).toBeGreaterThan(curve[i - 1].response);
    expect(curve[10].response - curve[0].response).toBeGreaterThan(curve[20].response - curve[10].response);
    expect(curve[10].weeklySpend).toBeCloseTo(channel.averageWeeklySpend, 6);
    expect(curve[10].low).toBeLessThanOrEqual(curve[10].response);
    expect(curve[10].high).toBeGreaterThanOrEqual(curve[10].response);
  });

  it('flags a real difference from MTA somewhere on the pack', () => {
    const { db } = records;
    const flagged = seed.runs.flatMap((run) => {
      const credit = Object.fromEntries(
        records.channels.map((c) => [c.id, add(MIX_PERIODS.map((p) => attributionTotals({
          db, channel: c, campaignIds: campaignsOf(pack, run.brandId), periodId: p.id, modelKey: 'linear',
          results: records.results, retailRows: records.retailRows, conversions: records.conversions,
        }).credited))]),
      );
      return compareMmmWithMta({ run, mtaCredit: credit, modelName: 'Linear', nameOf: (id) => id }).filter((r) => r.flagged);
    });
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged.every((r) => r.note.length > 0)).toBe(true);
  });

  it('reads an approved run ahead of a newer one still waiting', () => {
    const waiting = seed.runs.find((r) => r.status === 'Awaiting approval')!;
    const current = currentRun(seed.runs, waiting.inputSetId)!;
    expect(current.status).toBe('Approved');
    expect(current.ranAt < waiting.ranAt).toBe(true);
    expect(currentRun(seed.runs.filter((r) => r.id === waiting.id), waiting.inputSetId)?.id).toBe(waiting.id);
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.1.05 Forecast                                                  */
/* ------------------------------------------------------------------ */

describe('FR-8.1.05 quarters', () => {
  it('finds next quarter and its Mondays', () => {
    const quarter = nextQuarter('2026-Q3');
    expect(quarter).toMatchObject({ id: '2026-Q4', label: 'Q4 2026' });
    expect(quarter.weekStarts[0]).toBe('2026-10-05');
    expect(quarter.weekStarts).toHaveLength(13);
    expect(nextQuarter('2026-Q4').id).toBe('2027-Q1');
  });

  it('spreads the plan over the quarter, by the product share', () => {
    const set = { brandId: 'B', channelIds: ['A', 'Z'], spendShare: 0.5 };
    const lines = [{ brandId: 'B', channelId: 'A', budget: 1300 }, { brandId: 'B', channelId: 'A', budget: 1300 }, { brandId: 'C', channelId: 'A', budget: 999 }];
    expect(planWeeklySpend(set, lines, 13)).toEqual({ A: 100, Z: 0 });
  });
});

describe.each(PACKS)('FR-8.1.05 forecast on the %s pack', (pack) => {
  const seed = getAttributionSeed(pack);
  const { channels } = getChannelCreativeSeed(pack);
  const { lines } = getChannelsSeed(pack);
  const set = complete(seed.inputSets)[0];
  const run = currentRun(seed.runs, set.id)!;
  const project = (scenario = CURRENT_PLAN, openPipeline: number | null = 1_000_000) =>
    forecast({ run, set, lines, channels, scenario, openPipeline });

  it('shows its assumption list and the date of the last model run', () => {
    const result = project(FORECAST_SCENARIOS[0]);
    expect(result.lastRunAt).toBe(run.ranAt);
    expect(result.runId).toBe(run.id);
    expect(result.assumptions.length).toBeGreaterThanOrEqual(5);
    expect(result.assumptions[0]).toContain(fmtDateShort(run.ranAt));
    expect(result.assumptions.some((a) => a.includes(FORECAST_SCENARIOS[0].name))).toBe(true);
    expect(result.weeks).toHaveLength(result.quarter.weekStarts.length);
    expect(add(result.weeks.map((w) => w.plan))).toBeCloseTo(result.plan.sales, 4);
  });

  it('stays near recent sales under the plan, inside its own range', () => {
    const result = project();
    const trailing = add(set.weeks.slice(-13).map((w) => w.sales ?? 0));
    expect(result.plan.sales).toBeGreaterThan(trailing * 0.7);
    expect(result.plan.sales).toBeLessThan(trailing * 1.4);
    expect(result.plan.salesLow).toBeLessThan(result.plan.sales);
    expect(result.plan.salesHigh).toBeGreaterThan(result.plan.sales);
  });

  it('moves with the chosen scenario, and the plan side stays put', () => {
    const plan = project();
    expect(plan.scenario.sales).toBeCloseTo(plan.plan.sales, 6);
    const cut = project(FORECAST_SCENARIOS.find((s) => s.id === 'all-down'));
    expect(cut.plan.sales).toBeCloseTo(plan.plan.sales, 6);
    expect(cut.scenario.spend).toBeCloseTo(plan.plan.spend * 0.85, 4);
    expect(cut.scenario.sales).not.toBeCloseTo(plan.plan.sales, 0);
    const paid = project(FORECAST_SCENARIOS.find((s) => s.id === 'paid-up'));
    expect(paid.scenario.spend).toBeGreaterThan(paid.plan.spend);
    expect(paid.scenario.spend).toBeLessThan(paid.plan.spend * 1.2);
  });

  it('carries pipeline at today\'s coverage, and says where it does not apply', () => {
    const result = project();
    const trailing = add(set.weeks.slice(-13).map((w) => w.sales ?? 0));
    expect(result.plan.pipeline).toBeCloseTo((1_000_000 / trailing) * result.plan.sales, 2);
    const b2c = project(CURRENT_PLAN, null);
    expect(b2c.plan.pipeline).toBeNull();
    expect(b2c.pipelineNote).toContain('B2C');
    expect(project(CURRENT_PLAN, 0).pipelineNote).toContain('No open pipeline');
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.1.06 Labels and publishing                                     */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('FR-8.1.06 labels on the %s pack', (pack) => {
  const seed = getAttributionSeed(pack);
  const edb = getEnterpriseDB(pack);
  const { dictionary } = getScorecardSeed(pack);
  const { tests } = getLoopSeed(pack);
  const run = seed.runs.find((r) => r.status === 'Approved')!;
  const waiting = seed.runs.find((r) => r.status === 'Awaiting approval')!;
  const model = businessModelOf(run.brandId, edb);
  const ctx: PublishContext = { role: DATA_ANALYST_ROLE, tests, dictionary, runs: seed.runs, publications: [] };
  const figures = runFigures({ run, setName: 'Set', model, forecastSales: 100, quarterLabel: 'Q4 2026', dictionary });
  const adjustment = seed.adjustments[0];

  it('labels a model figure the way a scorecard cell is labelled', () => {
    for (const figure of figures) expect(figureConfidence(figure, tests)).toBe(confidenceFor(figure.kpiId, figure.brandId, tests));
  });

  it('labels a figure Tested when a significant test stands behind it', () => {
    const proved: LoopTest = { ...tests.find((t) => t.status === 'Complete' && testResult(t)?.significant === true)! };
    const figure: PublishableFigure = { ...figures[0], kpiId: proved.primaryKpiId, brandId: proved.brandId };
    expect(figureConfidence(figure, tests)).toBe('Tested');
    expect(figureConfidence({ ...figure, brandId: 'BRD-NONE' }, tests)).toBe('Modelled');
  });

  it('publishes a labelled number with its label', () => {
    expect(figureBlockers(figures[0], ctx)).toEqual([]);
    const result = publishFigure(figures[0], ctx, 'STK-X', 'NOW');
    if (result.ok === false) throw new Error('expected to publish');
    expect(result.record).toMatchObject({ figureId: figures[0].id, value: figures[0].value, publishedBy: 'STK-X', publishedAt: 'NOW' });
    expect(result.record.label).toBe(figureConfidence(figures[0], tests));
  });

  it('blocks a number with no label, however it lost it', () => {
    const noKpi = { ...figures[0], kpiId: '' };
    expect(figureConfidence(noKpi, tests)).toBeNull();
    expect(figureBlockers(noKpi, ctx).map((b) => b.message)).toContain('This number has no confidence label, so it cannot be published.');
    expect(publishFigure(noKpi, ctx, 'STK-X').ok).toBe(false);

    const unlabelled = figureFromAdjustment(adjustment);
    expect(figureConfidence(unlabelled, tests)).toBeNull();
    expect(figureBlockers(unlabelled, ctx).map((b) => b.field)).toContain('confidence');
    expect(publishFigure(unlabelled, ctx, 'STK-X').ok).toBe(false);
  });

  it('lets a manual number through only as Judgement, with its reason', () => {
    /* Report R33: a manual number also needs a second person's confirmation. */
    const fields = (label: FigureAdjustment['label'], rationale: string) =>
      figureBlockers(figureFromAdjustment({ ...adjustment, label, rationale, confirmedBy: 'STK-SECOND' }), ctx).map((b) => b.field);
    expect(fields('Judgement', '')).toEqual(['rationale']);
    expect(fields('Modelled', 'Because')).toEqual(['confidence']);
    expect(fields('Judgement', 'Because')).toEqual([]);
    expect(figureBlockers(figureFromAdjustment({ ...adjustment, label: 'Judgement', rationale: 'Because' }), ctx).map((b) => b.field)).toEqual(['confirmation']);
  });

  it('blocks an unapproved run, a missing unit, a KPI outside the dictionary, a blank figure and the wrong role', () => {
    const [waitingFigure] = runFigures({ run: waiting, setName: 'Set', model, forecastSales: 1, quarterLabel: 'Q', dictionary });
    expect(figureBlockers(waitingFigure, ctx).map((b) => b.field)).toEqual(['run']);
    expect(figureBlockers({ ...figures[0], unit: '' }, ctx).map((b) => b.field)).toEqual(['unit']);
    expect(figureBlockers({ ...figures[0], kpiId: 'KPD-NOPE' }, ctx).map((b) => b.field)).toEqual(['kpiId']);
    expect(figureBlockers({ ...figures[0], value: null }, ctx).map((b) => b.field)).toEqual(['figure']);
    expect(figureBlockers(figures[0], { ...ctx, role: 'Executive' }).map((b) => b.field)).toEqual(['role']);
  });

  it('will not publish the same number twice, and takes a new one', () => {
    const published = publishFigure(figures[0], ctx, 'STK-X');
    if (published.ok === false) throw new Error('expected to publish');
    const after = { ...ctx, publications: [published.record] };
    expect(figureBlockers(figures[0], after).map((b) => b.field)).toEqual(['published']);
    expect(figureBlockers({ ...figures[0], value: 1 }, after)).toEqual([]);
  });

  it('labels the attribution figure for the brand, and keeps the unit', () => {
    const figure = attributionFigure({ brandId: run.brandId, model, currency: 'USD', periodId: MIX_PERIODS[0].id, modelKey: 'linear', value: 5, dictionary });
    const kpi = figureKpi(model, dictionary)!;
    expect(figure).toMatchObject({ kpiId: kpi.kpiId, unit: kpi.units[0] });
    expect(figureConfidence(figure, tests)).not.toBeNull();
  });

  it('gives every tile a unit, period, refresh, source and label', () => {
    const tiles = attributionTiles({
      lens: attributionLens(model), credited: 10, modelName: 'Linear', value: 5, currency: 'USD', periodId: MIX_PERIODS[0].id,
      run, setName: 'Set', forecastResult: null, confidence: 'Tested',
    });
    for (const tile of tiles) {
      expect(tile.unitLabel).not.toBe('');
      expect(tile.periodLabel).not.toBe('');
      expect(tile.sourceLabel).not.toBe('');
      expect(tile.definition).not.toBe('');
      expect(tile.confidence).not.toBeNull();
    }
    expect(tiles.find((t) => t.name === 'Model fit')?.confidence).toBe('Modelled');
    expect(tiles.find((t) => t.name === 'Conversions credited')?.confidence).toBe('Modelled');
  });
});

describe('FR-8.1.06 adjustments', () => {
  it('saves a sound draft with no label, since the label is the gate\'s job', () => {
    expect(validateAdjustment({ title: 'X', value: '10', label: '', rationale: '' })).toEqual({});
    expect(validateAdjustment({ title: ' ', value: 'x', label: '', rationale: '' })).toMatchObject({ title: expect.any(String), value: expect.any(String) });
  });
});

/* ------------------------------------------------------------------ */
/* The mounted page                                                    */
/* ------------------------------------------------------------------ */

describe('the mounted page', () => {
  const pack = 'default' as const;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getAttributionSeed(pack);
  const records = recordsOf(pack);
  const plan = getChannelsSeed(pack);
  const period = MIX_PERIODS[0].id;
  const modelOf = (id: string) => businessModelOf(id, edb);
  const b2b = db.brands.find((b) => modelOf(b.id) === 'B2B')!;
  const b2c = db.brands.find((b) => modelOf(b.id) === 'B2C')!;

  const view = {} as {
    changes: ModelChange[];
    settings: { brandId: string; modelKey: string }[];
    runs: MmmRun[];
    sets: MmmInputSet[];
    publications: FigurePublication[];
    adjustments: FigureAdjustment[];
  };

  function Probe() {
    view.changes = useCollection<ModelChange>(ATTRIBUTION_COLLECTIONS.modelChanges, seed.modelChanges).records;
    view.settings = useCollection(ATTRIBUTION_COLLECTIONS.settings, seed.settings).records;
    view.runs = useCollection<MmmRun>(ATTRIBUTION_COLLECTIONS.runs, seed.runs).records;
    view.sets = useCollection<MmmInputSet>(ATTRIBUTION_COLLECTIONS.inputSets, seed.inputSets).records;
    view.publications = useCollection<FigurePublication>(ATTRIBUTION_COLLECTIONS.publications, seed.publications).records;
    view.adjustments = useCollection<FigureAdjustment>(ATTRIBUTION_COLLECTIONS.adjustments, seed.adjustments).records;
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(AttributionPage) }), h(Probe))))),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const options = (label: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    return offered;
  };
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const rowsOf = (list: string) => screen.queryAllByTestId(`${list}-row`);
  const row = (list: string, id: string) => rowsOf(list).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const creditIn = (rowElement: HTMLElement, key: AttributionModelKey) =>
    Number(within(rowElement).getByTestId(`credit-${key}`).getAttribute('data-value'));

  /* The econometrician only reaches the brands the Campaign Manager holds (SC-04). */
  const held = db.stakeholders.find((s) => s.role === 'Campaign Manager')!.brandIds;
  const mine = db.brands.find((b) => held.includes(b.id) && seed.inputSets.some((s) => s.brandId === b.id))!;
  const blockedSet = blocked(seed.inputSets).find((s) => s.brandId === mine.id)!;
  const readySet = complete(seed.inputSets).find((s) => s.brandId === mine.id)!;
  const b2bSet = complete(seed.inputSets).find((s) => s.brandId === b2b.id)!;
  const url = (tab: string, brandId: string, extra = '') => `/attribution?tab=${tab}&brand=${brandId}&period=${period}${extra}`;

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

  it('shows the active scope, the simulated label and governed tiles', () => {
    mount('/attribution', 'CMO', { brandId: b2c.id });
    expect(screen.getByText(new RegExp(`Scope: ${b2c.name}`))).toBeInTheDocument();
    expect(screen.getByText('Seeded and simulated data')).toBeInTheDocument();
    const tiles = within(screen.getByTestId('attribution-tiles'));
    for (const name of ['Conversions credited', 'Revenue attributed', 'Model fit']) expect(tiles.getByText(name)).toBeInTheDocument();
    expect(tiles.getAllByText('Modelled').length).toBeGreaterThan(0);
  });

  it('reads B2B as pipeline, with account influence', () => {
    mount(url('journeys', b2b.id));
    expect(within(screen.getByTestId('attribution-tiles')).getByText('Pipeline attributed')).toBeInTheDocument();
    expect(screen.getByText(/Pipeline attribution and account influence, Q3 2026/)).toBeInTheDocument();
    expect(screen.getByTestId('account-influence')).toBeInTheDocument();
    expect(rowsOf('attribution-accounts').length).toBeGreaterThan(0);
    expect(rowsOf('attribution-personas').length).toBeGreaterThan(0);
  });

  it('reads B2C as revenue, with no account influence', () => {
    mount(url('journeys', b2c.id));
    expect(within(screen.getByTestId('attribution-tiles')).getByText('Revenue attributed')).toBeInTheDocument();
    expect(screen.queryByTestId('account-influence')).not.toBeInTheDocument();
    expect(screen.getByTestId('paths-profile')).toBeInTheDocument();
    expect(screen.getByText(/each B2C conversion draws its touches/)).toBeInTheDocument();
  });

  describe('FR-8.1.01 models', () => {
    it('shows the five models side by side for the chosen period, and moves with the period', () => {
      mount(url('models', b2b.id));
      const { rows, totals } = modelComparison(records, campaignsOf(pack, b2b.id), period);
      for (const model of ATTRIBUTION_MODELS) {
        expect(screen.getAllByRole('columnheader', { name: new RegExp(`^${model.label}`) }).length).toBeGreaterThan(0);
        expect(Number(screen.getByTestId(`total-${model.key}`).getAttribute('data-value'))).toBeCloseTo(totals[model.key], 6);
      }
      expect(rowsOf('attribution-models')).toHaveLength(rows.length);
      pick('Period', 'Q2 2026');
      const earlier = modelComparison(records, campaignsOf(pack, b2b.id), MIX_PERIODS[1].id);
      expect(rowsOf('attribution-models')).toHaveLength(earlier.rows.length);
      expect(Number(screen.getByTestId('total-linear').getAttribute('data-value'))).toBeCloseTo(earlier.totals.linear, 6);
    });

    it('matches the channel view for every channel on the page, connector and AdTech channels included', () => {
      for (const brand of [b2b, b2c]) {
        mount(url('models', brand.id));
        const shown = rowsOf('attribution-models');
        expect(shown.length).toBeGreaterThan(0);
        for (const element of shown) {
          const channel = records.channels.find((c) => c.id === element.getAttribute('data-row-id'))!;
          const totals = channelTotals({
            db, channel, brandId: brand.id, periodId: period, modelKey: 'linear', campaignIds: campaignsOf(pack, brand.id),
            lines: plan.lines, facts: plan.periodFacts, results: records.results, retailRows: records.retailRows, conversions: records.conversions,
          });
          expect(creditIn(element, 'linear')).toBeCloseTo(totals.credited, 6);
        }
        cleanup();
      }
    });

    it('lets the analytics director change the default, logging it with the before and after', () => {
      const brand = b2b;
      const current = defaultModelOf(seed.settings, brand.id, modelOf(brand.id));
      mount(url('models', brand.id));
      expect(screen.getByTestId('default-model')).toHaveTextContent('Position based');
      const logged = view.changes.length;

      click('Change default model');
      const dialog = within(screen.getByTestId('default-model-dialog'));
      click('Save and log the change');
      expect(dialog.getAllByText('Choose the new default model.').length).toBeGreaterThan(0);
      expect(view.changes).toHaveLength(logged);

      pick('New default model', 'First touch');
      expect(within(screen.getByTestId('default-model-dialog')).getAllByTestId('model-shift').length).toBeGreaterThan(0);
      fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Testing the change' } });
      click('Save and log the change');

      expect(view.changes).toHaveLength(logged + 1);
      const change = view.changes.find((c) => c.reason === 'Testing the change')!;
      expect(change).toMatchObject({ brandId: brand.id, from: current, to: 'first-touch' });
      expect(change.shifts.length).toBeGreaterThan(0);
      expect(view.settings.find((s) => s.brandId === brand.id)?.modelKey).toBe('first-touch');
      expect(screen.getByTestId('default-model')).toHaveTextContent('First touch');

      const logRow = row('attribution-model-log', change.id);
      fireEvent.click(within(logRow).getByRole('button', { name: 'Before and after' }));
      expect(screen.getAllByTestId('model-shift')).toHaveLength(change.shifts.length);
    });

    it('offers the change to nobody else', () => {
      for (const role of ['Campaign Manager', 'Executive', 'Brand Manager'] as AppRole[]) {
        mount(url('models', b2b.id), role);
        expect(screen.queryByRole('button', { name: 'Change default model' })).not.toBeInTheDocument();
        cleanup();
      }
    });

    it('rolls brands up to the enterprise as their sum, and exports the list', () => {
      mount('/attribution?tab=models');
      const brands = screen.getAllByTestId('brand-credited').map((e) => Number(e.getAttribute('data-value')));
      expect(brands).toHaveLength(db.brands.length);
      expect(Number(screen.getByTestId('enterprise-total').getAttribute('data-value'))).toBeCloseTo(add(brands), 6);
      expect(screen.getByTestId('default-model')).toHaveTextContent('Each brand keeps its own default model');
      expect(screen.queryByRole('button', { name: 'Change default model' })).not.toBeInTheDocument();

      fireEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[0]);
      expect(exportCsv).toHaveBeenCalled();
    });

    it('narrows to a held brand for a brand manager', () => {
      const manager = db.stakeholders.find((s) => s.role === 'Brand Manager')!;
      mount('/attribution?tab=models', 'Brand Manager');
      const offered = options('Brand');
      const held = db.brands.filter((b) => manager.brandIds.includes(b.id));
      for (const brand of held) expect(offered).toContain(brand.name);
      for (const brand of db.brands.filter((b) => !manager.brandIds.includes(b.id))) expect(offered).not.toContain(brand.name);
    });
  });

  describe('FR-8.1.02 journeys', () => {
    it('hides paths below the minimum, and shows them when the minimum drops', () => {
      mount(url('journeys', b2b.id));
      const section = () => within(screen.getByTestId('paths-account'));
      const hidden = () => Number(section().getByTestId('hidden-paths').getAttribute('data-hidden'));
      expect(hidden()).toBeGreaterThan(0);
      const conversions = () => section().getAllByTestId('journey-path').map((p) => Number(p.getAttribute('data-conversions')));
      expect(conversions().every((c) => c >= MIN_PATH_CONVERSIONS)).toBe(true);
      const shown = conversions().length;
      const before = hidden();

      fireEvent.change(screen.getByLabelText('Minimum conversions per path'), { target: { value: '1' } });
      expect(hidden()).toBe(0);
      expect(conversions().length).toBe(shown + before);

      fireEvent.change(screen.getByLabelText('Minimum conversions per path'), { target: { value: '0' } });
      expect(screen.getByText('Enter a whole number, 1 or more.')).toBeInTheDocument();
    });
  });

  describe('FR-8.1.03 MMM run', () => {
    it('blocks a run with missing spend weeks and lists every week', () => {
      mount(url('run', mine.id, `&set=${blockedSet.id}`), 'Campaign Manager');
      const alert = screen.getByTestId('run-blocked');
      for (const { weeks } of missingSpendWeeks(blockedSet)) {
        for (const week of weeks) expect(alert).toHaveTextContent(fmtDateShort(week));
      }
      expect(screen.getByRole('button', { name: 'Run model' })).toBeDisabled();
      const runs = view.runs.length;
      click('Run model');
      expect(view.runs).toHaveLength(runs);
    });

    it('runs once the econometrician supplies the weeks, and shows the fit', () => {
      mount(url('run', mine.id, `&set=${blockedSet.id}`), 'Campaign Manager');
      const missing = missingSpendWeeks(blockedSet);
      const [first, ...rest] = missing.flatMap(({ channelId, weeks }) => weeks.map((week) => ({ channelId, week })));
      const label = (e: { channelId: string; week: string }) =>
        `Spend, ${records.channels.find((c) => c.id === e.channelId)!.name}, week of ${e.week}`;

      fireEvent.change(screen.getByLabelText(label(first)), { target: { value: 'lots' } });
      click('Save spend');
      expect(screen.getAllByText('Spend must be a number, 0 or more.').length).toBeGreaterThan(0);
      expect((screen.getByLabelText(label(first)) as HTMLInputElement).value).toBe('lots');

      fireEvent.change(screen.getByLabelText(label(first)), { target: { value: '4000' } });
      click('Save spend');
      expect(screen.getByRole('button', { name: 'Run model' })).toBeDisabled();

      for (const entry of rest) fireEvent.change(screen.getByLabelText(label(entry)), { target: { value: '4000' } });
      click('Save spend');
      expect(screen.queryByTestId('run-blocked')).not.toBeInTheDocument();

      const runs = view.runs.length;
      click('Run model');
      expect(view.runs).toHaveLength(runs + 1);
      const run = view.runs.find((r) => r.inputSetId === blockedSet.id)!;
      expect(run).toMatchObject({ status: 'Awaiting approval', ranBy: db.stakeholders.find((s) => s.role === 'Campaign Manager')!.id });
      expect(screen.getByTestId('fit-r2')).toHaveTextContent(run.fit.rSquared.toFixed(3));
      expect(screen.getByTestId('fit-mape')).toHaveTextContent(`${run.fit.mapePct.toFixed(1)}%`);
      expect(screen.getByTestId('fit-rmse')).toBeInTheDocument();
    });

    it('lets the econometrician change an input and see it in the next run', () => {
      mount(url('run', mine.id, `&set=${readySet.id}`), 'Campaign Manager');
      fireEvent.change(screen.getByLabelText('Carry-over (adstock)'), { target: { value: '5' } });
      click('Save inputs');
      expect(screen.getAllByText(/Carry-over must be a number between 0 and 0.9/).length).toBeGreaterThan(0);
      fireEvent.change(screen.getByLabelText('Carry-over (adstock)'), { target: { value: '0.2' } });
      fireEvent.click(screen.getByLabelText('Price'));
      click('Save inputs');
      expect(view.sets.find((s) => s.id === readySet.id)).toMatchObject({ adstockDecay: 0.2, usePrice: false });
      click('Run model');
      const newest = view.runs.filter((r) => r.inputSetId === readySet.id).sort((a, b) => b.id.localeCompare(a.id, DEFAULT_LOCALE))[0];
      expect(newest.adstockDecay).toBe(0.2);
      expect(newest.drivers.map((d) => d.term)).not.toContain('Price');
    });

    it('keeps the run to the econometrician, approval to the director and validation to finance', () => {
      const waiting = seed.runs.find((r) => r.status === 'Awaiting approval' && r.brandId === b2b.id)!;
      mount(url('run', b2b.id, `&set=${waiting.inputSetId}`), 'CMO');
      expect(screen.queryByRole('button', { name: 'Run model' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Carry-over (adstock)')).toBeDisabled();
      click('Approve run');
      /* Report R39: the decision is confirmed, beside Request changes and Reject. */
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
      expect(view.runs.find((r) => r.id === waiting.id)).toMatchObject({ status: 'Approved', approvedBy: db.stakeholders.find((s) => s.role === 'CMO')!.id });
      cleanup();
      localStorage.clear();

      mount(url('run', b2b.id, `&set=${waiting.inputSetId}`), 'Executive');
      expect(screen.queryByRole('button', { name: 'Approve run' })).not.toBeInTheDocument();
      click('Validate for finance');
      expect(view.runs.find((r) => r.id === waiting.id)?.validatedBy).toBe(db.stakeholders.find((s) => s.role === 'Executive')!.id);
    });

    it('explains a scope with no sales, with no input sets to run', () => {
      const unsold = db.brands.find((b) => !seed.inputSets.some((s) => s.brandId === b.id))!;
      mount(url('run', unsold.id));
      expect(screen.getByText('This scope has no MMM inputs.')).toBeInTheDocument();
    });
  });

  describe('FR-8.1.04 MMM results', () => {
    it('labels a channel whose interval crosses zero', () => {
      const run = currentRun(seed.runs, b2bSet.id)!;
      mount(url('results', b2b.id, `&set=${b2bSet.id}`));
      const crossing = run.channels.filter((c) => c.signal === NOT_DISTINGUISHABLE);
      expect(crossing.length).toBeGreaterThan(0);
      for (const channel of run.channels) {
        const element = row('attribution-contribution', channel.channelId);
        const interval = within(element).getByTestId('interval');
        const [low, high] = [Number(interval.getAttribute('data-low')), Number(interval.getAttribute('data-high'))];
        if (low <= 0 && high >= 0) expect(within(element).getByText(NOT_DISTINGUISHABLE)).toBeInTheDocument();
        else expect(within(element).queryByText(NOT_DISTINGUISHABLE)).not.toBeInTheDocument();
      }
      expect(screen.getByTestId('response-curve')).toBeInTheDocument();
    });

    it('flags differences from MTA above the level with a note', () => {
      mount(url('results', b2b.id, `&set=${b2bSet.id}`));
      const panel = within(screen.getByTestId('mta-comparison'));
      const flags = panel.getAllByTestId('reconcile-flag');
      expect(flags.length).toBeGreaterThan(0);
      const flaggedRow = flags[0].closest('tr') as HTMLElement;
      expect(within(flaggedRow).getByText(/points (more|less) than/)).toBeInTheDocument();
      expect(panel.getByText(new RegExp(`above ${RECONCILIATION_LEVEL_PTS} points`))).toBeInTheDocument();
    });

    it('says when a set has no run yet', () => {
      mount(url('results', mine.id, `&set=${blockedSet.id}`));
      expect(screen.getByText('This set has no model run.')).toBeInTheDocument();
    });
  });

  describe('FR-8.1.05 forecast', () => {
    it('shows the plan and the chosen scenario, the assumptions and the last run date', () => {
      const run = currentRun(seed.runs, b2bSet.id)!;
      mount(url('forecast', b2b.id, `&set=${b2bSet.id}&scenario=all-down`));
      const panel = within(screen.getByTestId('forecast'));
      expect(panel.getByTestId('last-run')).toHaveTextContent('Last model run');
      expect(panel.getByTestId('last-run')).toHaveTextContent(/2026/);
      expect(run.ranAt).toContain('2026-08-07');
      expect(panel.getAllByTestId('assumption').length).toBeGreaterThanOrEqual(5);
      expect(panel.getByText(/Scenario: All spend down 15%/)).toBeInTheDocument();
      const plan = Number(panel.getByTestId('plan-sales').getAttribute('data-value'));
      const chosen = Number(panel.getByTestId('scenario-sales').getAttribute('data-value'));
      expect(chosen).toBeLessThan(plan);
      expect(panel.getByTestId('plan-pipeline')).not.toHaveTextContent('Not applicable');

      pick('Scenario', 'Price up 3%');
      expect(screen.getByText(/Scenario: Price up 3%/)).toBeInTheDocument();
    });

    it('says pipeline does not apply on a B2C brand', () => {
      const set = complete(seed.inputSets).find((s) => s.brandId === b2c.id)!;
      mount(url('forecast', b2c.id, `&set=${set.id}`));
      expect(screen.getByTestId('plan-pipeline')).toHaveTextContent('Not applicable');
      expect(screen.getByText(/B2C is measured as revenue/)).toBeInTheDocument();
    });
  });

  describe('FR-8.1.06 labels and publishing', () => {
    const adjustment = () => seed.adjustments.find((a) => a.brandId === mine.id)!;

    it('shows every figure with its label, and blocks the one without', () => {
      mount(url('publish', mine.id), 'Campaign Manager');
      const figures = rowsOf('attribution-figures');
      expect(figures.length).toBeGreaterThan(2);
      const unlabelled = row('attribution-figures', adjustment().id);
      expect(within(unlabelled).getByText('No label')).toBeInTheDocument();
      expect(within(unlabelled).getByText(/no confidence label, so it cannot be published/)).toBeInTheDocument();
      const button = within(unlabelled).getByRole('button', { name: `Publish ${adjustment().title}` });
      expect(button).toBeDisabled();
      const before = view.publications.length;
      fireEvent.click(button);
      expect(view.publications).toHaveLength(before);
      for (const figure of figures.filter((f) => f !== unlabelled)) {
        expect(within(figure).getByTestId('figure-label').textContent).toMatch(/Tested|Modelled|Judgement/);
      }
    });

    it('publishes the figure once it carries Judgement and a reason', () => {
      mount(url('publish', mine.id), 'Campaign Manager');
      fireEvent.click(screen.getByRole('button', { name: `Edit ${adjustment().title}` }));
      pick('Confidence label', 'Judgement');
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(within(row('attribution-figures', adjustment().id)).getByText(/Say what the judgement rests on\./)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: `Edit ${adjustment().title}` }));
      fireEvent.change(screen.getByLabelText('What it rests on'), { target: { value: 'Regional sales calls' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));

      /* Report R33: the one who entered it cannot confirm it; the analytics director does. */
      expect(screen.queryByRole('button', { name: `Confirm ${adjustment().title}` })).toBeNull();
      expect(screen.getByRole('button', { name: `Publish ${adjustment().title}` })).toBeDisabled();
      cleanup();
      mount(url('publish', mine.id), 'CMO');
      fireEvent.click(screen.getByRole('button', { name: `Confirm ${adjustment().title}` }));
      cleanup();
      mount(url('publish', mine.id), 'Campaign Manager');

      const before = view.publications.length;
      fireEvent.click(screen.getByRole('button', { name: `Publish ${adjustment().title}` }));
      expect(view.publications).toHaveLength(before + 1);
      expect(view.publications.find((p) => p.figureId === adjustment().id)).toMatchObject({ label: 'Judgement', title: adjustment().title });
      expect(within(row('attribution-figures', adjustment().id)).getByText('On the scorecard')).toBeInTheDocument();
    });

    it('publishes a modelled figure with its label', () => {
      const run = currentRun(seed.runs, readySet.id)!;
      mount(url('publish', mine.id), 'Campaign Manager');
      fireEvent.click(within(row('attribution-figures', `FCT-${run.id}`)).getByRole('button', { name: /^Publish / }));
      const record = view.publications.find((p) => p.figureId === `FCT-${run.id}`)!;
      expect(record.kind).toBe('Forecast');
      expect(['Tested', 'Modelled']).toContain(record.label);
    });

    it('offers no publishing to finance', () => {
      mount(url('publish', b2b.id), 'Executive');
      expect(screen.queryByRole('button', { name: /^Publish / })).not.toBeInTheDocument();
    });
  });
});
