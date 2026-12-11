/**
 * M8.3 Performance Scorecard: each acceptance check proved on every pack, then
 * proved again through the mounted page where the check is about behaviour (a
 * refused publish, a neutral cell, a drill-down that matches, a role's view).
 */

import { usdPerUnit } from '@/lib/money';
import { cloneElement, createElement as h, type ReactElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { statusTone } from '@/components/marcomm/statusTone';
import { businessModelOf, channelsForBrand, getEnterpriseDB, kpisForBrand } from '@/data/enterprise';
import { LOOP_COLLECTIONS, getLoopSeed, type LoopTest } from '@/data/enterprise/loop';
import {
  ANALYTICS_DIRECTOR_ROLES,
  CURRENT_PERIOD_ID,
  DATA_ENGINEER_ROLES,
  FUNNEL_STAGES,
  LAGGING_KPI_ID,
  MASKED_TEXT,
  MISSED_RUN_DATE,
  NO_TARGET_KPI_ID,
  SCORECARD_COLLECTIONS,
  SCORECARD_PERIODS,
  aggregateFacts,
  brandComparison,
  budgetForRow,
  buildMatrix,
  canAuthorTiles,
  canEditDictionary,
  canRetryRefresh,
  canSeeBudget,
  cellConfidence,
  cellFor,
  columnVersions,
  columnsFor,
  comparableKpis,
  convertedHint,
  createKpi,
  currentKpi,
  currentKpis,
  dictionaryInScope,
  drillDownFor,
  emptyKpiDraft,
  factInAccess,
  factsInView,
  fmtKpiValue,
  getScorecardSeed,
  governedTileView,
  judgementFromDraft,
  kpiDraftFrom,
  laggingBrandId,
  lastRefreshOverall,
  leavesForCell,
  matrixCsvRows,
  measureOf,
  noTargetBrandId,
  previousPeriodId,
  publishTile,
  refreshFeeds,
  refreshStateFor,
  retryRun,
  reviseKpi,
  rowsFor,
  scorecardAccess,
  sortMatrixRows,
  staleFeedsFor,
  statusFor,
  targetFor,
  tileConfidence,
  tilePublishBlockers,
  tileVisible,
  trendFor,
  usesOneVersion,
  validateJudgementDraft,
  validateKpiDraft,
  validateTileDraft,
  type CellRef,
  type GovernedKpi,
  type JudgementDraft,
  type JudgementFigure,
  type RefreshRun,
  type ScorecardAccess,
  type ScorecardContext,
  type ScorecardDimension,
  type ScorecardFact,
  type ScorecardTile,
} from '@/data/enterprise/scorecard';
import { getPackDB, getSeedDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS } from '@/data/selectors/campaignSelectors';
import type { DemoPackId } from '@/lib/demoPack';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ScorecardPage from '@/pages/ScorecardPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

/* The full scorecard is a large DOM, and role queries walk all of it. */
vi.setConfig({ testTimeout: 30_000 });

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const DIMENSION_IDS: ScorecardDimension[] = ['stage', 'channel', 'brand'];
const ENTERPRISE: ScorecardAccess = { kind: 'enterprise', brandIds: null, campaignIds: null, label: 'Enterprise view' };

function contextFor(pack: DemoPackId, access: ScorecardAccess = ENTERPRISE, scope = {}): ScorecardContext {
  const seed = getScorecardSeed(pack);
  return {
    facts: factsInView([...seed.facts, ...seed.judgements], access, scope),
    dictionary: seed.dictionary,
    tests: getLoopSeed(pack).tests,
    refreshLog: seed.refreshLog,
    edb: getEnterpriseDB(pack),
    access,
  };
}

const tileOf = (patch: Partial<ScorecardTile> = {}): ScorecardTile => ({
  id: 'SCT-T',
  title: 'A tile',
  kpiId: 'KPD-010',
  unit: 'individual',
  figureKind: 'computed',
  manualValue: null,
  manualLabel: null,
  manualRationale: '',
  status: 'Draft',
  ...patch,
});

describe.each(PACKS)('M8.3 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getScorecardSeed(pack);
  const ctx = contextFor(pack);

  it('is memoised and rebuilds identically from scratch', async () => {
    expect(getScorecardSeed(pack)).toBe(seed);
    vi.resetModules();
    const fresh = await import('@/data/enterprise/scorecard');
    expect(fresh.getScorecardSeed(pack)).not.toBe(seed);
    expect(JSON.stringify(fresh.getScorecardSeed(pack))).toBe(JSON.stringify(seed));
  });

  it('FR-8.3.01: seeds every dictionary KPI, with all its fields and all its versions', () => {
    for (const kpi of edb.kpiDefinitions) {
      const current = currentKpi(seed.dictionary, kpi.id);
      expect(current?.version, kpi.name).toBe(kpi.version);
      for (const field of ['name', 'definition', 'formula', 'source', 'refresh'] as const) {
        expect(current?.[field], `${kpi.name} ${field}`).toBeTruthy();
      }
      expect(db.stakeholders.some((s) => s.id === current?.ownerStakeholderId), `${kpi.name} owner`).toBe(true);
      const versions = seed.dictionary.filter((r) => r.kpiId === kpi.id).map((r) => r.version).sort((a, b) => a - b);
      expect(versions).toEqual(Array.from({ length: kpi.version }, (_, i) => i + 1));
    }
    expect(new Set(seed.dictionary.map((r) => r.id)).size).toBe(seed.dictionary.length);
  });

  it('seeds a leaf for each brand, channel, stage, KPI and period, with sound links', () => {
    const ids = {
      brands: new Set(db.brands.map((b) => b.id)),
      units: new Set(db.businessUnits.map((u) => u.id)),
      regions: new Set(db.regions.map((r) => r.id)),
      campaigns: new Set(db.campaigns.map((c) => c.id)),
      products: new Set(edb.products.map((p) => p.id)),
      personas: new Set(db.customerPersonas.map((p) => p.id)),
    };
    expect(new Set(seed.facts.map((f) => f.id)).size).toBe(seed.facts.length);
    for (const fact of seed.facts) {
      expect(ids.brands.has(fact.brandId)).toBe(true);
      expect(ids.units.has(fact.businessUnitId)).toBe(true);
      expect(ids.regions.has(fact.regionId)).toBe(true);
      if (fact.campaignId) expect(ids.campaigns.has(fact.campaignId)).toBe(true);
      if (fact.productId) expect(ids.products.has(fact.productId)).toBe(true);
      if (fact.personaId) expect(ids.personas.has(fact.personaId)).toBe(true);
    }
    for (const brand of db.brands) {
      const channels = channelsForBrand(brand.id, edb).filter((c) => c.channelId && c.kind !== 'intranet');
      for (const kpi of kpisForBrand(brand.id, edb)) {
        for (const stage of measureOf(kpi.id).stages) {
          for (const channel of channels) {
            for (const period of SCORECARD_PERIODS) {
              const leaf = seed.facts.find(
                (f) => f.brandId === brand.id && f.kpiId === kpi.id && f.stage === stage && f.channelId === channel.channelId && f.periodId === period.id,
              );
              expect(leaf, `${brand.name} ${kpi.name} ${stage} ${channel.name} ${period.id}`).toBeDefined();
            }
          }
        }
      }
    }
  });

  it('keeps a numerator and denominator on rate leaves, and none on additive ones', () => {
    for (const fact of seed.facts) {
      const measure = measureOf(fact.kpiId);
      if (measure.kind === 'sum') {
        expect(fact.denominator).toBeNull();
      } else {
        expect(fact.denominator).toBeGreaterThan(0);
        if (measure.scale === 100) expect(fact.numerator).toBeLessThanOrEqual(fact.denominator ?? 0);
      }
    }
  });

  it('a campaign leaf only exists for work that ran, on a channel it used, in its window', () => {
    for (const fact of seed.facts.filter((f) => f.campaignId)) {
      const campaign = db.campaigns.find((c) => c.id === fact.campaignId);
      const period = SCORECARD_PERIODS.find((p) => p.id === fact.periodId);
      expect(['Live', 'Paused', 'Completed', 'Archived']).toContain(campaign?.status);
      expect(campaign?.brandId).toBe(fact.brandId);
      expect(campaign?.regionIds).toContain(fact.regionId);
      expect(campaign && period && campaign.startDate <= period.end && campaign.endDate >= period.start).toBe(true);
      expect(db.campaignActivities.some((a) => a.campaignId === fact.campaignId && a.channelId === fact.channelId)).toBe(true);
    }
  });

  it('FR-8.3.02: every value cell has a value, a label and a status, and a trend where a prior window exists', () => {
    for (const dimension of DIMENSION_IDS) {
      const matrix = buildMatrix(ctx, db, dimension, CURRENT_PERIOD_ID);
      expect(matrix.rows.length).toBeGreaterThan(0);
      for (const row of matrix.rows) {
        for (const kpi of matrix.columns) {
          const cell = row.cells[kpi.kpiId];
          if (cell.state !== 'value') continue;
          expect(cell.value).not.toBeNull();
          expect(cell.confidence).not.toBeNull();
          expect(cell.trend).not.toBeNull();
          expect(['On track', 'At risk', 'Off track', 'No target']).toContain(cell.status);
        }
      }
    }
  });

  it('FR-8.3.02: seeds a cell with no target, and it is neutral', () => {
    const cell = cellFor(ctx, { kpiId: NO_TARGET_KPI_ID, dimension: 'brand', rowKey: noTargetBrandId(db), periodId: CURRENT_PERIOD_ID });
    expect(cell.state).toBe('value');
    expect(cell.value).not.toBeNull();
    expect(cell.target).toBeNull();
    expect(cell.status).toBe('No target');
  });

  it('shows the status colours: at least one cell on track and one that is not', () => {
    const statuses = new Set(
      DIMENSION_IDS.flatMap((d) => buildMatrix(ctx, db, d, CURRENT_PERIOD_ID).rows.flatMap((r) => Object.values(r.cells).map((c) => c.status))),
    );
    expect(statuses.has('On track')).toBe(true);
    expect(statuses.has('At risk') || statuses.has('Off track')).toBe(true);
  });

  it('FR-8.3.03: on every cell in every layout and period, the drill-down total equals the cell', () => {
    for (const dimension of DIMENSION_IDS) {
      for (const period of SCORECARD_PERIODS) {
        const matrix = buildMatrix(ctx, db, dimension, period.id);
        for (const row of matrix.rows) {
          for (const kpi of matrix.columns) {
            const cell = row.cells[kpi.kpiId];
            if (cell.state !== 'value') continue;
            const drill = drillDownFor(ctx, cell.ref);
            expect(drill.total.value).toBe(cell.value);
            expect(drill.leaves).toHaveLength(cell.leafCount);
            /* Worked out by hand here, so a bug shared by both cannot hide. */
            const numerator = drill.leaves.reduce((sum, l) => sum + l.numerator, 0);
            const denominator = drill.leaves.reduce((sum, l) => sum + (l.denominator ?? 0), 0);
            const measure = measureOf(kpi.kpiId);
            const expected = measure.kind === 'sum' ? numerator : (numerator / denominator) * measure.scale;
            expect(cell.value).toBeCloseTo(expected, 6);
          }
        }
      }
    }
  });

  it('SC-11: a sum KPI rolls up, so the brand cells add to the enterprise figure', () => {
    const brands = rowsFor('brand', ctx.facts, db);
    const whole = cellFor(ctx, { kpiId: 'KPD-010', dimension: 'all', rowKey: 'all', periodId: CURRENT_PERIOD_ID }).value;
    const parts = brands.map((b) => cellFor(ctx, { kpiId: 'KPD-010', dimension: 'brand', rowKey: b.key, periodId: CURRENT_PERIOD_ID }).value ?? 0);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(whole);
  });

  it('SC-10: a B2C brand never shows win rate and a B2B brand never shows basket value', () => {
    for (const brand of db.brands) {
      const model = businessModelOf(brand.id, edb);
      const facts = seed.facts.filter((f) => f.brandId === brand.id);
      const scoped = contextFor(pack, ENTERPRISE, { brandId: brand.id });
      const columns = columnsFor(scoped).map((k) => k.kpiId);
      if (model === 'B2C') {
        expect(facts.some((f) => f.kpiId === 'KPD-003')).toBe(false);
        expect(columns).not.toContain('KPD-003');
        expect(cellFor(ctx, { kpiId: 'KPD-003', dimension: 'brand', rowKey: brand.id, periodId: CURRENT_PERIOD_ID }).state).toBe('not-applicable');
      }
      if (model === 'B2B') {
        expect(facts.some((f) => f.kpiId === 'KPD-008')).toBe(false);
        expect(columns).not.toContain('KPD-008');
        expect(cellFor(ctx, { kpiId: 'KPD-008', dimension: 'brand', rowKey: brand.id, periodId: CURRENT_PERIOD_ID }).state).toBe('not-applicable');
      }
    }
  });

  it('SC-13: a seeded version mix is refused, and every brand shown shares one version', () => {
    const lagging = laggingBrandId(db);
    const comparison = brandComparison(ctx, LAGGING_KPI_ID, CURRENT_PERIOD_ID, db.brands.map((b) => b.id));
    expect(comparison.mixed).toBe(true);
    expect(comparison.versionsFound.length).toBeGreaterThan(1);
    expect(usesOneVersion(comparison)).toBe(true);
    expect(comparison.shown.map((c) => c.ref.rowKey)).not.toContain(lagging);
    expect(comparison.excluded.map((e) => e.brandId)).toEqual([lagging]);
    for (const kpi of comparableKpis(ctx, CURRENT_PERIOD_ID)) {
      for (const version of [undefined, 1, 2, 3]) {
        expect(usesOneVersion(brandComparison(ctx, kpi.kpiId, CURRENT_PERIOD_ID, db.brands.map((b) => b.id), version))).toBe(true);
      }
    }
  });

  it('SC-13: the side-by-side layout flags the mixed column too', () => {
    const matrix = buildMatrix(ctx, db, 'brand', CURRENT_PERIOD_ID);
    expect(columnVersions(matrix, LAGGING_KPI_ID).length).toBeGreaterThan(1);
  });

  it('FR-8.1.06: seeds all three labels on brand cells', () => {
    const labels = new Set(buildMatrix(ctx, db, 'brand', CURRENT_PERIOD_ID).rows.flatMap((r) => Object.values(r.cells).map((c) => c.confidence)));
    expect(labels).toEqual(new Set(['Tested', 'Modelled', 'Judgement', null]));
  });

  it('FR-8.1.06: Tested comes from the live tests, through confidenceFor', () => {
    const loop = getLoopSeed(pack);
    const proven = loop.tests.find((t) => t.status === 'Complete' && t.treatment.conversions > t.control.conversions * 1.1);
    expect(proven).toBeDefined();
    if (!proven) return;
    const ref: CellRef = { kpiId: proven.primaryKpiId, dimension: 'brand', rowKey: proven.brandId, periodId: CURRENT_PERIOD_ID };
    const withoutTests: ScorecardContext = { ...ctx, facts: ctx.facts.filter((f) => f.origin === 'system'), tests: [] };
    expect(cellFor(withoutTests, ref).confidence).toBe('Modelled');
    expect(cellFor({ ...withoutTests, tests: loop.tests }, ref).confidence).toBe('Tested');
    expect(drillDownFor(ctx, ref).tests.map((t) => t.id)).toContain(proven.id);
  });

  it('FR-8.3.04: an agency user reads only leaves from assigned campaigns', () => {
    const access = scorecardAccess('Agency User', db);
    const agencyCtx = contextFor(pack, access);
    expect(access.kind).toBe('agency');
    for (const fact of agencyCtx.facts) {
      expect(fact.campaignId).toBeDefined();
      expect(access.campaignIds?.has(fact.campaignId ?? '')).toBe(true);
    }
    for (const dimension of DIMENSION_IDS) {
      const matrix = buildMatrix(agencyCtx, db, dimension, CURRENT_PERIOD_ID);
      for (const row of matrix.rows) {
        for (const kpi of matrix.columns) {
          for (const leaf of leavesForCell(agencyCtx, row.cells[kpi.kpiId].ref)) {
            expect(access.campaignIds?.has(leaf.campaignId ?? '')).toBe(true);
          }
        }
      }
    }
    const outside = db.campaigns.find((c) => !access.campaignIds?.has(c.id));
    expect(outside).toBeDefined();
    expect(agencyCtx.facts.some((f) => f.campaignId === outside?.id)).toBe(false);
  });

  it('FR-8.3.04: an agency user sees budget only on assigned campaigns', () => {
    const access = scorecardAccess('Agency User', db);
    const expected = db.campaignActivities
      .filter((a) => access.campaignIds?.has(a.campaignId))
      .reduce((sum, a) => sum + a.spendAllocated, 0);
    const shown = db.brands.reduce((sum, b) => sum + (budgetForRow(db, 'brand', b.id, access, {}) ?? 0), 0);
    const everything = db.brands.reduce((sum, b) => sum + (budgetForRow(db, 'brand', b.id, ENTERPRISE, {}) ?? 0), 0);
    expect(shown).toBe(expected);
    expect(shown).toBeLessThan(everything);
  });

  it('FR-8.3.04: a brand-assigned role is held to its brands', () => {
    const person = db.stakeholders.find((s) => s.role === 'Internal Comms Manager');
    const access = scorecardAccess('Internal Comms Manager', db);
    expect(new Set(factsInView(seed.facts, access, {}).map((f) => f.brandId))).toEqual(new Set(person?.brandIds));
    expect(scorecardAccess('Executive', db).kind).toBe('enterprise');
  });

  it('FR-8.3.05: refreshes daily for operational, weekly for pipeline, quarterly for brand health', () => {
    const feeds = refreshFeeds(seed.dictionary);
    expect(feeds.find((f) => f.source.startsWith('CRM'))?.cadence).toBe('weekly');
    expect(feeds.find((f) => f.source.startsWith('CRM'))?.kind).toBe('Pipeline');
    expect(feeds.find((f) => f.source.startsWith('Brand tracker'))?.cadence).toBe('quarterly');
    expect(feeds.find((f) => f.source.startsWith('Brand tracker'))?.kind).toBe('Brand health');
    for (const feed of feeds.filter((f) => /Commerce|billing|delivery/.test(f.source))) {
      expect(feed.cadence, feed.source).toBe('daily');
    }
    for (const feed of feeds) expect(seed.refreshLog.some((r) => r.feedId === feed.id), feed.source).toBe(true);
  });

  it('FR-8.3.05: seeds one missed refresh, and it warns on the affected tiles only', () => {
    const missed = seed.refreshLog.filter((r) => r.status === 'Missed');
    expect(missed).toHaveLength(1);
    expect(missed[0].scheduledFor.slice(0, 10)).toBe(MISSED_RUN_DATE);
    const affected = new Set(staleFeedsFor(currentKpis(seed.dictionary), seed.dictionary, seed.refreshLog).flatMap((f) => f.kpis.map((k) => k.kpiId)));
    expect(affected).toEqual(new Set(['KPD-001', 'KPD-002', 'KPD-003', 'KPD-004']));
    for (const tile of seed.tiles.filter((t) => t.status === 'Published' && t.figureKind === 'computed')) {
      const view = governedTileView(tile, ctx);
      expect(view.stale, tile.title).toBe(affected.has(tile.kpiId));
      if (view.stale) expect(view.staleText).toMatch(/was missed/);
    }
  });

  it('FR-8.3.05: the last refresh time is the newest success', () => {
    expect(lastRefreshOverall(seed.refreshLog)?.slice(0, 10)).toBe('2026-08-13');
  });

  it('seeds published tiles that pass the gate and drafts that the gate refuses', () => {
    const published = seed.tiles.filter((t) => t.status === 'Published');
    expect(published.length).toBeGreaterThanOrEqual(4);
    for (const tile of published) {
      expect(tilePublishBlockers(tile, ctx), tile.title).toEqual([]);
      expect(tile.publishedLabel, tile.title).toBeTruthy();
    }
    const fields = seed.tiles.filter((t) => t.status === 'Draft').flatMap((t) => tilePublishBlockers(t, ctx).map((b) => b.field));
    expect(fields).toEqual(expect.arrayContaining(['kpiId', 'unit', 'confidence']));
    expect(seed.tiles.some((t) => t.status === 'Draft' && tilePublishBlockers(t, ctx).length === 0)).toBe(true);
  });

  it('reads in the pack language: tile titles name its brands', () => {
    const names = db.brands.map((b) => b.name);
    for (const tile of seed.tiles.filter((t) => t.brandId)) {
      expect(names.some((name) => tile.title.includes(name)), tile.title).toBe(true);
    }
  });
});

describe('M8.3 rules', () => {
  const pack = 'default';
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getScorecardSeed(pack);
  const ctx = contextFor(pack);
  const ratio = { kind: 'ratio', scale: 100 } as const;
  const sum = { kind: 'sum', scale: 1 } as const;

  describe('roll-up', () => {
    it('a rate is the ratio of sums, not a mean of rates', () => {
      const leaves = [
        { numerator: 1, denominator: 2 },
        { numerator: 30, denominator: 100 },
      ];
      const { value } = aggregateFacts(ratio, leaves);
      expect(value).toBeCloseTo((31 / 102) * 100, 10);
      expect(value).not.toBeCloseTo(((1 / 2 + 30 / 100) / 2) * 100, 1);
    });

    it('an additive KPI sums its leaves', () => {
      expect(aggregateFacts(sum, [{ numerator: 5, denominator: null }, { numerator: 7, denominator: null }]).value).toBe(12);
    });

    it('nothing to add up is no value, not zero', () => {
      expect(aggregateFacts(sum, []).value).toBeNull();
      expect(aggregateFacts(ratio, []).value).toBeNull();
      expect(aggregateFacts(ratio, [{ numerator: 3, denominator: 0 }]).value).toBeNull();
    });

    it('a target needs every measured leaf, and a judgement leaf does not count', () => {
      const leaf = (targetNumerator: number | null, origin: 'system' | 'judgement' = 'system') =>
        ({ denominator: 100, targetNumerator, origin });
      expect(targetFor(ratio, [leaf(10), leaf(20)])).toBeCloseTo(15, 10);
      expect(targetFor(ratio, [leaf(10), leaf(null)])).toBeNull();
      expect(targetFor(ratio, [leaf(10), leaf(null, 'judgement')])).toBeCloseTo(10, 10);
      expect(targetFor(sum, [leaf(10), leaf(20)])).toBe(30);
      expect(targetFor(sum, [leaf(null, 'judgement')])).toBeNull();
    });
  });

  describe('status and trend', () => {
    it('FR-8.3.02: a cell with no target is never green, however good the value', () => {
      expect(statusFor({ direction: 'up' }, 1_000_000, null)).toBe('No target');
      expect(statusFor({ direction: 'down' }, 0, null)).toBe('No target');
      expect(statusFor({ direction: 'up' }, 5, 0)).toBe('No target');
      expect(statusFor({ direction: 'up' }, null, 10)).toBe('No data yet');
    });

    it('FR-8.3.02: No target wears the neutral tone, not a status colour', () => {
      expect(statusTone('No target')).toBe('muted');
      expect(statusTone('No data yet')).toBe('muted');
      expect(statusTone('On track')).toBe('success');
      expect(statusTone('At risk')).toBe('warning');
      expect(statusTone('Off track')).toBe('destructive');
    });

    it('reads a target against the KPI direction', () => {
      expect(statusFor({ direction: 'up' }, 100, 100)).toBe('On track');
      expect(statusFor({ direction: 'up' }, 92, 100)).toBe('At risk');
      expect(statusFor({ direction: 'up' }, 80, 100)).toBe('Off track');
      expect(statusFor({ direction: 'down' }, 90, 100)).toBe('On track');
      expect(statusFor({ direction: 'down' }, 105, 100)).toBe('At risk');
      expect(statusFor({ direction: 'down' }, 130, 100)).toBe('Off track');
    });

    it('calls a falling churn an improvement', () => {
      expect(trendFor({ direction: 'down' }, 2, 3)).toMatchObject({ movement: 'down', improving: true });
      expect(trendFor({ direction: 'up' }, 2, 3)).toMatchObject({ movement: 'down', improving: false });
      expect(trendFor({ direction: 'up' }, 3, 3)).toMatchObject({ movement: 'flat', improving: null });
      expect(trendFor({ direction: 'up' }, 3, null)).toBeNull();
    });

    it('steps back a window, and stops at the oldest', () => {
      expect(previousPeriodId(CURRENT_PERIOD_ID)).toBe(SCORECARD_PERIODS[1].id);
      expect(previousPeriodId(SCORECARD_PERIODS[3].id)).toBeNull();
      const days = SCORECARD_PERIODS.map((p) => (Date.parse(p.end) - Date.parse(p.start)) / 86_400_000 + 1);
      expect(new Set(days)).toEqual(new Set([91]));
    });
  });

  describe('SC-10 inside the arithmetic', () => {
    it('a mis-tagged leaf cannot reach a cell', () => {
      const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
      expect(b2c).toBeDefined();
      const rogue: ScorecardFact = { ...ctx.facts[0], id: 'ROGUE', kpiId: 'KPD-003', brandId: b2c?.id ?? '', channelId: 'CHN-001', stage: 'conversion', periodId: CURRENT_PERIOD_ID, numerator: 999, denominator: 1000 };
      const polluted: ScorecardContext = { ...ctx, facts: [...ctx.facts, rogue] };
      const ref: CellRef = { kpiId: 'KPD-003', dimension: 'brand', rowKey: b2c?.id ?? '', periodId: CURRENT_PERIOD_ID };
      expect(cellFor(polluted, ref).state).toBe('not-applicable');
      expect(leavesForCell(polluted, ref)).toEqual([]);
      const channel = { kpiId: 'KPD-003', dimension: 'channel' as const, rowKey: 'CHN-001', periodId: CURRENT_PERIOD_ID };
      expect(leavesForCell(polluted, channel).map((l) => l.id)).not.toContain('ROGUE');
    });

    it('marks a KPI outside its stages as not measured', () => {
      const cell = cellFor(ctx, { kpiId: 'KPD-007', dimension: 'stage', rowKey: 'awareness', periodId: CURRENT_PERIOD_ID });
      expect(cell.state).toBe('not-measured');
      expect(cell.value).toBeNull();
    });

    it('hides the other model from the dictionary on a brand scope', () => {
      const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
      const names = dictionaryInScope(currentKpis(seed.dictionary), b2c?.id, edb).map((k) => k.name);
      expect(names).not.toContain('Win rate');
      expect(names).toContain('Repeat purchase rate');
      expect(dictionaryInScope(currentKpis(seed.dictionary), undefined, edb)).toHaveLength(edb.kpiDefinitions.length);
    });
  });

  describe('FR-8.3.01 dictionary', () => {
    const current = currentKpi(seed.dictionary, 'KPD-003') as GovernedKpi;

    it('an edit adds a version and keeps the old one', () => {
      const draft = { ...kpiDraftFrom(current), definition: 'Share of decided opportunities that were won.', changeNote: 'Clearer wording.' };
      const { next, supersede } = reviseKpi(current, draft, seed.dictionary, db, 'A Person');
      expect(next.version).toBe(current.version + 1);
      expect(next.id).toBe(`KPD-003@v${current.version + 1}`);
      expect(next.kpiId).toBe('KPD-003');
      expect(next.status).toBe('Current');
      expect(next.definition).toBe(draft.definition);
      expect(next.changedBy).toBe('A Person');
      expect(supersede).toEqual({ status: 'Superseded' });
      expect(current.definition).not.toBe(draft.definition);
    });

    it('needs a reason and a real change before it versions', () => {
      expect(validateKpiDraft(kpiDraftFrom(current), seed.dictionary, current).form).toMatch(/Nothing has changed/);
      expect(validateKpiDraft({ ...kpiDraftFrom(current), definition: 'New' }, seed.dictionary, current).changeNote).toBeTruthy();
      expect(validateKpiDraft({ ...kpiDraftFrom(current), definition: 'New', changeNote: 'Why' }, seed.dictionary, current)).toEqual({});
    });

    it('requires every dictionary field on a new KPI, and refuses a duplicate name', () => {
      expect(Object.keys(validateKpiDraft(emptyKpiDraft(), seed.dictionary)).sort()).toEqual(
        ['definition', 'formula', 'name', 'ownerStakeholderId', 'source', 'units'].sort(),
      );
      const draft = { ...emptyKpiDraft(), name: 'win RATE', definition: 'd', formula: 'f', ownerStakeholderId: 'x', source: current.source, units: ['account' as const] };
      expect(validateKpiDraft(draft, seed.dictionary).name).toMatch(/already/);
    });

    it('a new KPI gets the next id, version 1 and the feed schedule', () => {
      const draft = { ...emptyKpiDraft(), name: 'Share of voice', definition: 'd', formula: 'f', ownerStakeholderId: db.stakeholders[0].id, source: current.source, units: ['account' as const] };
      const created = createKpi(draft, seed.dictionary, db, 'A Person');
      expect(created.kpiId).toBe('KPD-011');
      expect(created.version).toBe(1);
      expect(created.refresh).toBe('weekly');
    });
  });

  describe('publish gate', () => {
    it('FR-8.3.01: refuses a KPI not in the dictionary', () => {
      const tile = tileOf({ kpiId: 'KPD-099', kpiName: 'Share of voice' });
      const result = publishTile(tile, ctx, 'A Person');
      expect(result.ok).toBe(false);
      if (result.ok === false) expect(result.blockers.map((b) => b.field)).toContain('kpiId');
    });

    it('SC-07: refuses a tile with no unit, and a unit the KPI is not counted in', () => {
      expect(tilePublishBlockers(tileOf({ unit: '' }), ctx).map((b) => b.field)).toEqual(['unit']);
      expect(tilePublishBlockers(tileOf({ unit: 'household' }), ctx).map((b) => b.field)).toEqual(['unit']);
    });

    it('FR-8.1.06: refuses a number with no label, and a manual figure claiming more than judgement', () => {
      const manual = { figureKind: 'manual' as const, manualValue: 10, manualRationale: 'Because' };
      expect(tilePublishBlockers(tileOf(manual), ctx).map((b) => b.field)).toEqual(['confidence']);
      expect(tilePublishBlockers(tileOf({ ...manual, manualLabel: 'Tested' }), ctx).map((b) => b.field)).toEqual(['confidence']);
      expect(tilePublishBlockers(tileOf({ ...manual, manualLabel: 'Judgement' }), ctx)).toEqual([]);
    });

    it('a manual figure needs a value and a rationale', () => {
      const fields = tilePublishBlockers(tileOf({ figureKind: 'manual', manualLabel: 'Judgement' }), ctx).map((b) => b.field);
      expect(fields).toEqual(expect.arrayContaining(['figure', 'manualRationale']));
    });

    it('SC-10: refuses a KPI the brand does not use', () => {
      const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
      const tile = tileOf({ kpiId: 'KPD-003', brandId: b2c?.id, unit: 'account' });
      expect(tilePublishBlockers(tile, ctx).map((b) => b.field)).toContain('kpiId');
    });

    it('a tile that passes publishes with its label, version, author and time', () => {
      const result = publishTile(tileOf(), ctx, 'A Person', DEMO_NOW_ISO);
      expect(result).toEqual({
        ok: true,
        patch: { status: 'Published', publishedAt: DEMO_NOW_ISO, publishedBy: 'A Person', publishedLabel: 'Modelled', publishedKpiVersion: 2 },
      });
    });

    it('a computed figure always has a label, and a manual one has the one given', () => {
      expect(tileConfidence(tileOf(), ctx)).toBe('Modelled');
      expect(tileConfidence(tileOf({ figureKind: 'manual', manualValue: 1 }), ctx)).toBeNull();
    });

    it('saving a draft asks only for a title, a KPI and a sound number', () => {
      const draft = { title: '', kpiId: '', brandId: '', unit: '' as const, figureKind: 'manual' as const, manualValue: 'abc', manualLabel: '' as const, manualRationale: '' };
      expect(Object.keys(validateTileDraft(draft)).sort()).toEqual(['kpiId', 'manualValue', 'title']);
    });
  });

  describe('confidence', () => {
    const tests = getLoopSeed(pack).tests;
    const proven = tests.find((t) => t.id === 'EXP-001') as LoopTest;
    const leaf = (brandId: string, origin: 'system' | 'judgement' = 'system') => ({ brandId, origin });
    const other = db.brands.find((b) => b.id !== proven.brandId)?.id ?? '';

    it('any manual leaf makes the roll-up a judgement', () => {
      expect(cellConfidence(proven.primaryKpiId, [leaf(proven.brandId), leaf(proven.brandId, 'judgement')], tests)).toBe('Judgement');
    });

    it('Tested needs a test behind every brand in the cell', () => {
      expect(cellConfidence(proven.primaryKpiId, [leaf(proven.brandId)], tests)).toBe('Tested');
      expect(cellConfidence(proven.primaryKpiId, [leaf(proven.brandId), leaf(other)], tests)).toBe('Modelled');
    });

    it('has no label to give when there is no number', () => {
      expect(cellConfidence(proven.primaryKpiId, [], tests)).toBeNull();
    });
  });

  describe('judgement figures', () => {
    const draft: JudgementDraft = { brandId: 'BRD-001', channelId: 'CHN-001', stage: 'conversion', figure: '30', base: '200', rationale: 'Field estimate' };

    it('a rate is entered as the rate and its base, and stored as numerator and denominator', () => {
      const leaf = judgementFromDraft(draft, { kpiId: 'KPD-003', version: 2 }, CURRENT_PERIOD_ID, db, 'A Person');
      expect(leaf).toMatchObject({ numerator: 60, denominator: 200, targetNumerator: null, origin: 'judgement', kpiVersion: 2, enteredBy: 'A Person' });
      expect(aggregateFacts(measureOf('KPD-003'), [leaf]).value).toBe(30);
    });

    it('an additive figure is stored as it stands', () => {
      const leaf = judgementFromDraft({ ...draft, stage: 'consideration' }, { kpiId: 'KPD-001', version: 3 }, CURRENT_PERIOD_ID, db, 'A Person');
      expect(leaf).toMatchObject({ numerator: 30, denominator: null });
    });

    it('needs a figure, a base for a rate, a measured stage and a rationale', () => {
      expect(validateJudgementDraft(draft, 'KPD-003', edb)).toEqual({});
      const errors = validateJudgementDraft({ ...draft, figure: '', base: '0', stage: 'awareness', rationale: ' ' }, 'KPD-003', edb);
      expect(Object.keys(errors).sort()).toEqual(['base', 'figure', 'rationale', 'stage']);
    });

    it('SC-10: refuses a KPI the brand does not use', () => {
      const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
      expect(validateJudgementDraft({ ...draft, brandId: b2c?.id ?? '' }, 'KPD-003', edb).brandId).toBeTruthy();
    });

    it('an agency cannot read a manual figure, since it belongs to no campaign', () => {
      const access = scorecardAccess('Agency User', db);
      expect(seed.judgements.length).toBe(1);
      expect(factInAccess(seed.judgements[0], access)).toBe(false);
    });

    it('joins the leaves, so the cell and its drill-down move together and the label changes', () => {
      const [figure] = seed.judgements;
      const ref: CellRef = { kpiId: figure.kpiId, dimension: 'brand', rowKey: figure.brandId, periodId: figure.periodId };
      const without: ScorecardContext = { ...ctx, facts: ctx.facts.filter((f) => f.origin === 'system') };
      const before = cellFor(without, ref);
      const after = cellFor(ctx, ref);
      expect(after.value).toBe((before.value ?? 0) + figure.numerator);
      expect(after.target).toBe(before.target);
      expect(after.confidence).toBe('Judgement');
      expect(drillDownFor(ctx, ref).total.value).toBe(after.value);
    });
  });

  describe('FR-8.3.05 refresh', () => {
    const kpi = { source: 'Feed', refresh: 'weekly' as const };
    const run = (scheduledFor: string, status: RefreshRun['status']): RefreshRun => ({
      id: scheduledFor,
      feedId: 'feed',
      source: 'Feed',
      cadence: 'weekly',
      scheduledFor,
      ranAt: status === 'Succeeded' ? scheduledFor : null,
      status,
      recordsLoaded: 1,
      note: '',
    });

    it('a missed run is stale until a success follows it', () => {
      const log = [run('2026-08-03T02:00:00Z', 'Succeeded'), run('2026-08-10T02:00:00Z', 'Missed')];
      const state = refreshStateFor(kpi, log, Date.parse('2026-08-10T12:00:00Z'));
      expect(state.stale).toBe(true);
      expect(state.missedRun?.scheduledFor).toBe('2026-08-10T02:00:00Z');
      expect(state.lastRefreshAt).toBe('2026-08-03T02:00:00Z');
      const fixed = refreshStateFor(kpi, [...log, run('2026-08-10T14:00:00Z', 'Succeeded')], Date.parse('2026-08-10T15:00:00Z'));
      expect(fixed.stale).toBe(false);
      expect(fixed.missedRun).toBeUndefined();
    });

    it('a run nobody logged still goes stale once the cadence has passed', () => {
      const log = [run('2026-08-03T02:00:00Z', 'Succeeded')];
      expect(refreshStateFor(kpi, log, Date.parse('2026-08-09T02:00:00Z')).stale).toBe(false);
      expect(refreshStateFor(kpi, log, Date.parse('2026-08-13T02:00:00Z')).stale).toBe(true);
    });

    it('a KPI with no runs is not stale, and says it has never refreshed', () => {
      expect(refreshStateFor(kpi, [])).toMatchObject({ stale: false, lastRefreshAt: null, nextDueAt: null });
    });

    it('a retry writes a simulated run that clears the feed', () => {
      const feed = refreshFeeds(seed.dictionary).find((f) => f.cadence === 'weekly');
      expect(feed).toBeDefined();
      if (!feed) return;
      const crm = currentKpi(seed.dictionary, 'KPD-001') as GovernedKpi;
      expect(refreshStateFor(crm, seed.refreshLog, DEMO_NOW_MS).stale).toBe(true);
      const retry = retryRun(feed, 'A Person');
      expect(retry.note).toMatch(/simulated/);
      expect(refreshStateFor(crm, [...seed.refreshLog, { ...retry, id: 'R' }], DEMO_NOW_MS).stale).toBe(false);
    });
  });

  describe('role mapping', () => {
    it('names the spec roles that have no role of their own', () => {
      expect(ANALYTICS_DIRECTOR_ROLES).toContain('CMO');
      expect(DATA_ENGINEER_ROLES).toEqual(['Platform Admin']);
      expect(canEditDictionary('CMO')).toBe(true);
      expect(canEditDictionary('Campaign Manager')).toBe(false);
      expect(canRetryRefresh('CMO')).toBe(false);
      expect(canAuthorTiles('Agency User')).toBe(false);
    });

    it('masks budget for a role outside the budget module, and for an agency (SCORE-003)', () => {
      expect(canSeeBudget('CMO')).toBe(true);
      expect(canSeeBudget('Content Manager')).toBe(false);
      expect(canSeeBudget('Agency User')).toBe(false);
    });

    it('fails closed for an agency with nothing assigned', () => {
      const none: ScorecardAccess = { kind: 'agency', brandIds: null, campaignIds: new Set(), label: '' };
      expect(factsInView(seed.facts, none, {})).toEqual([]);
    });

    it('a brand tile leaves the list when a unit or region scope has nothing for that brand', () => {
      const tile = { brandId: 'BRD-001', figureKind: 'computed' as const };
      expect(tileVisible(tile, ENTERPRISE, { regionId: 'REG-EMEA' }, [{ brandId: 'BRD-001' }])).toBe(true);
      expect(tileVisible(tile, ENTERPRISE, { regionId: 'REG-EMEA' }, [{ brandId: 'BRD-002' }])).toBe(false);
      expect(tileVisible(tile, ENTERPRISE, { brandId: 'BRD-002' }, [{ brandId: 'BRD-002' }])).toBe(false);
    });

    it('an agency sees no enterprise or manual tile', () => {
      const access = scorecardAccess('Agency User', db);
      const facts = factsInView(seed.facts, access, {});
      const brandId = facts[0].brandId;
      expect(tileVisible({ figureKind: 'computed' }, access, {}, facts)).toBe(false);
      expect(tileVisible({ figureKind: 'manual', brandId }, access, {}, facts)).toBe(false);
      expect(tileVisible({ figureKind: 'computed', brandId }, access, {}, facts)).toBe(true);
    });
  });

  describe('scope', () => {
    it('filters by brand, unit and region, then product and persona', () => {
      const brandId = db.brands[0].id;
      const regionId = 'REG-EMEA';
      const facts = factsInView(seed.facts, ENTERPRISE, { brandId, regionId });
      expect(facts.length).toBeGreaterThan(0);
      expect(facts.every((f) => f.brandId === brandId && f.regionId === regionId)).toBe(true);
      const unit = seed.facts[0].businessUnitId;
      expect(factsInView(seed.facts, ENTERPRISE, { businessUnitId: unit }).every((f) => f.businessUnitId === unit)).toBe(true);
      const productId = seed.facts.find((f) => f.productId)?.productId;
      expect(factsInView(seed.facts, ENTERPRISE, {}, { productId }).every((f) => f.productId === productId)).toBe(true);
      const personaId = seed.facts[0].personaId;
      expect(factsInView(seed.facts, ENTERPRISE, {}, { personaId }).every((f) => f.personaId === personaId)).toBe(true);
    });

    it('SC-10 holds on a product view: the columns follow the product\'s brand', () => {
      const fact = seed.facts.find((f) => f.productId && businessModelOf(f.brandId, edb) === 'B2C');
      expect(fact).toBeDefined();
      const cut: ScorecardContext = { ...ctx, facts: factsInView(ctx.facts, ENTERPRISE, {}, { productId: fact?.productId }) };
      expect(columnsFor(cut).map((k) => k.kpiId)).not.toContain('KPD-003');
    });
  });

  describe('formatting and export', () => {
    it('shows percentages to one decimal place', () => {
      expect(fmtKpiValue({ format: 'percent' }, 12.345)).toBe('12.3%');
      expect(fmtKpiValue({ format: 'days' }, 118.44)).toBe('118.4 days');
      expect(fmtKpiValue({ format: 'count' }, 1234567.4)).toBe('1,234,567');
      expect(fmtKpiValue({ format: 'currency' }, 1234567)).toBe('$1,234,567');
      expect(fmtKpiValue({ format: 'count' }, null)).toBe('No data');
    });

    it('shows a brand reporting in euros in euros, with the dollar value on hover', () => {
      /* XC-006: the company's configured rate. */
      expect(fmtKpiValue({ format: 'currency' }, 2000 * usdPerUnit('EUR'), 'EUR')).toBe('€2,000');
      expect(convertedHint({ format: 'currency' }, 2000 * usdPerUnit('EUR'), 'EUR')).toContain(`at an illustrative ${usdPerUnit('EUR')} USD per EUR`);
      expect(convertedHint({ format: 'currency' }, 1071, 'USD')).toBeNull();
      expect(convertedHint({ format: 'percent' }, 10, 'EUR')).toBeNull();
    });

    it('exports the scope on screen and keeps the mask', () => {
      const matrix = buildMatrix(ctx, db, 'brand', CURRENT_PERIOD_ID);
      /* SCORE-002: the money columns export under the grid's headings, not "Budget". */
      const rows = matrixCsvRows(matrix, 'brand', () => ({ 'Committed (€)': MASKED_TEXT, 'Allocated (€)': MASKED_TEXT }));
      expect(rows).toHaveLength(matrix.rows.length);
      expect(rows[0].Brands).toBe(matrix.rows[0].label);
      expect(rows.every((r) => r['Committed (€)'] === MASKED_TEXT && r['Allocated (€)'] === MASKED_TEXT)).toBe(true);
      expect(rows.every((r) => !('Budget' in r))).toBe(true);
      expect(rows[0]['Engaged reach status']).toBeTruthy();
    });

    it('sorts by a KPI with empty cells last, and keeps natural order with none chosen', () => {
      const { rows } = buildMatrix(ctx, db, 'brand', CURRENT_PERIOD_ID);
      const sorted = sortMatrixRows(rows, 'KPD-003', 'desc');
      const values = sorted.map((r) => r.cells['KPD-003'].value);
      const firstEmpty = values.indexOf(null);
      expect(firstEmpty).toBeGreaterThan(0);
      expect(values.slice(firstEmpty).every((v) => v === null)).toBe(true);
      expect(sortMatrixRows(rows, null, 'desc').map((r) => r.key)).toEqual(rows.map((r) => r.key));
      expect(FUNNEL_STAGES.map((s) => s.id)).toEqual(buildMatrix(ctx, db, 'stage', CURRENT_PERIOD_ID).rows.map((r) => r.key));
    });
  });
});

/* ------------------------------------------------------------------ */
/* The mounted page                                                    */
/* ------------------------------------------------------------------ */

interface StoreView {
  dictionary: GovernedKpi[];
  tiles: ScorecardTile[];
  refreshLog: RefreshRun[];
  judgements: JudgementFigure[];
}

describe('M8.3 page', () => {
  const db = getSeedDB();
  const seed = getScorecardSeed();
  const edb = getEnterpriseDB();
  let view: StoreView;
  let setScope: ReturnType<typeof useScope>['setScope'];

  function Probe() {
    setScope = useScope().setScope;
    view = {
      dictionary: useCollection<GovernedKpi>(SCORECARD_COLLECTIONS.dictionary, seed.dictionary).records,
      tiles: useCollection<ScorecardTile>(SCORECARD_COLLECTIONS.tiles, seed.tiles).records,
      refreshLog: useCollection<RefreshRun>(SCORECARD_COLLECTIONS.refreshLog, seed.refreshLog).records,
      judgements: useCollection<JudgementFigure>(SCORECARD_COLLECTIONS.judgements, seed.judgements).records,
    };
    return null;
  }

  const tree = (path: string): ReactNode =>
    h(
      MemoryRouter,
      { initialEntries: [path] },
      h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(ScorecardPage), h(Probe)))),
    );

  const mount = (path = '/scorecard', role: AppRole = 'CMO') => {
    localStorage.setItem('marcomm-role', role);
    return render(tree(path) as never);
  };

  /* Text queries, since role queries walk the whole large table. */
  const rowHeader = (name: string) => screen.queryByText(name, { selector: 'td' });
  const kpiHeader = (name: string) => screen.queryByText(name, { selector: 'th span' });
  const tileById = (id: string) => view.tiles.find((t) => t.id === id) as ScorecardTile;
  const draftByField = (field: string) => {
    const ctx = contextFor('default');
    return seed.tiles.find((t) => t.status === 'Draft' && tilePublishBlockers(t, ctx).some((b) => b.field === field)) as ScorecardTile;
  };

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.scrollIntoView = () => {};
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens for every role and shows the scope and last refresh in the header', () => {
    mount();
    expect(screen.getByText(/Scope: All brands · All business units · All regions/)).toBeInTheDocument();
    expect(screen.getByTestId('last-refresh')).toHaveTextContent('Aug 13, 2026');
    expect(screen.getByTestId('role-view')).toHaveTextContent('Enterprise view');
    expect(screen.getAllByText('Simulated').length).toBeGreaterThan(0);
  });

  it('switches rows between stages, channels and brands', () => {
    mount();
    expect(rowHeader(db.brands[0].name)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Stages' }));
    expect(rowHeader('Awareness')).toBeInTheDocument();
    expect(rowHeader(db.brands[0].name)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Channels' }));
    expect(rowHeader(db.channels[0].name)).toBeInTheDocument();
    expect(rowHeader('Awareness')).not.toBeInTheDocument();
  });

  it('FR-8.3.02: each cell shows value, target, trend and label; a cell with no target is neutral', () => {
    mount();
    const neutral = screen.getByTestId(`cell-${noTargetBrandId(db)}-${NO_TARGET_KPI_ID}`);
    expect(neutral).toHaveAttribute('data-status', 'No target');
    expect(neutral).toHaveTextContent('No target');
    expect(neutral.className).not.toMatch(/success/);
    expect(neutral.innerHTML).not.toMatch(/text-success border|bg-success/);

    const colored = screen.getByTestId('cell-BRD-001-KPD-010');
    expect(colored.textContent).toMatch(/Target/);
    expect(colored.textContent).toMatch(/[+-]\d+\.\d%/);
    expect(colored.textContent).toMatch(/Modelled|Tested|Judgement/);
    expect(colored.getAttribute('data-status')).not.toBe('No target');
  });

  it('FR-8.3.03: clicking a cell opens its leaves, and the total matches the cell on screen', () => {
    mount();
    const button = screen.getByTestId('cell-BRD-001-KPD-003');
    const shown = button.querySelector('div')?.textContent ?? '';
    fireEvent.click(button);
    expect(screen.getByTestId('drill-cell-value')).toHaveTextContent(shown);
    expect(screen.getByTestId('drill-total')).toHaveTextContent(shown);
    const ctx = contextFor('default');
    const ref: CellRef = { kpiId: 'KPD-003', dimension: 'brand', rowKey: 'BRD-001', periodId: CURRENT_PERIOD_ID };
    expect(screen.getByTestId('drill-count')).toHaveTextContent(String(leavesForCell(ctx, ref).length));
    expect(screen.getByText(/The ratio of the sums/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Performance page/ })).toHaveAttribute('href', '/performance');
  });

  it('FR-8.3.03: a cell with a test behind it links to that test', () => {
    const proven = getLoopSeed().tests.find((t) => t.id === 'EXP-001') as LoopTest;
    mount();
    fireEvent.click(screen.getByTestId(`cell-${proven.brandId}-${proven.primaryKpiId}`));
    const link = within(screen.getByTestId('drill-tests')).getByRole('link', { name: proven.name });
    expect(link).toHaveAttribute('href', `/experiments?test=${proven.id}`);
  });

  it('FR-8.1.06: a manual figure added from the drill-down joins the cell and relabels it', async () => {
    mount();
    const cell = screen.getByTestId('cell-BRD-001-KPD-010');
    expect(cell).toHaveTextContent('Modelled');
    fireEvent.click(cell);
    fireEvent.click(screen.getByRole('button', { name: 'Add judgement figure' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add figure' }));
    expect(within(screen.getByTestId('judgement-form')).getByRole('alert')).toHaveTextContent('2 items to fix');
    expect(view.judgements).toHaveLength(seed.judgements.length);

    fireEvent.change(screen.getByLabelText(/Engaged customers/), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('What the judgement rests on'), { target: { value: 'Field estimate' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add figure' }));
    expect(view.judgements).toHaveLength(seed.judgements.length + 1);
    expect(view.judgements[0]).toMatchObject({ origin: 'judgement', numerator: 5000, rationale: 'Field estimate' });
    expect(screen.getByTestId('drill-total').textContent).toBe(screen.getByTestId('drill-cell-value').textContent);
    await waitFor(() => expect(screen.getByText(/Manual figure by/)).toBeInTheDocument());
    expect(screen.getByTestId('cell-BRD-001-KPD-010')).toHaveTextContent('Judgement');
  });

  it('SC-10: a B2C brand scope has no win rate column and a B2B scope no basket value', () => {
    const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
    const b2b = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B');
    mount();
    expect(kpiHeader('Win rate')).toBeInTheDocument();
    act(() => setScope({ brandId: b2c?.id }));
    expect(kpiHeader('Win rate')).not.toBeInTheDocument();
    expect(kpiHeader('Basket value')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Scope: ${b2c?.name}`))).toBeInTheDocument();
    act(() => setScope({ brandId: b2b?.id }));
    expect(kpiHeader('Basket value')).not.toBeInTheDocument();
    expect(kpiHeader('Win rate')).toBeInTheDocument();
  });

  it('SC-10: with every brand in view, a B2C row reads not applicable under win rate', () => {
    const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
    mount();
    expect(screen.queryByTestId(`cell-${b2c?.id}-KPD-003`)).not.toBeInTheDocument();
    const row = rowHeader(b2c?.name ?? '')?.closest('tr') as HTMLElement;
    expect(within(row).getAllByText('Not applicable').length).toBeGreaterThan(0);
  });

  describe('FR-8.3.04 role views', () => {
    const access = scorecardAccess('Agency User', db);
    const facts = factsInView(seed.facts, access, {});
    const assignedBrands = new Set(facts.map((f) => f.brandId));
    const otherBrand = db.brands.find((b) => !assignedBrands.has(b.id));

    it('an agency user sees no cell or budget outside assigned campaigns', () => {
      mount('/scorecard', 'Agency User');
      expect(screen.getByTestId('role-view')).toHaveTextContent('assigned campaigns only');
      expect(otherBrand).toBeDefined();
      expect(rowHeader(otherBrand?.name ?? '')).not.toBeInTheDocument();
      /* SCORE-003: the client's budget and KPI results are not shown to an agency at all.
         SCORE-002: the "Budget" cell is now "Committed" (and "Allocated"), so the id follows. */
      for (const brandId of assignedBrands) {
        expect(screen.getByTestId(`committed-${brandId}`)).toHaveTextContent('Restricted for agencies');
        expect(screen.getByTestId(`allocated-${brandId}`)).toHaveTextContent('Restricted for agencies');
      }
      const ref: CellRef = { kpiId: 'KPD-010', dimension: 'brand', rowKey: [...assignedBrands][0], periodId: CURRENT_PERIOD_ID };
      expect(screen.queryByTestId(`cell-${ref.rowKey}-KPD-010`)).toBeNull();
      const cell = cellFor(contextFor('default', access), ref);
      const row = screen.getByTestId(`committed-${ref.rowKey}`).closest('tr') as HTMLElement;
      expect(row.textContent).not.toContain(fmtKpiValue({ format: 'count' }, cell.value));
      expect(row.textContent).toContain('Restricted for agencies');
    });

    it('an agency user cannot open a brand comparison, and has no publish or campaign detail link', () => {
      mount('/scorecard?tab=compare', 'Agency User');
      /* SCORE-004: the tab is not offered at all, and the link lands on the scorecard. */
      expect(screen.queryByRole('tab', { name: 'Brand comparison' })).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Scorecard' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByTestId('comparison-table')).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Campaign detail' })).not.toBeInTheDocument();
    });

    it('an agency user sees no enterprise or manual tile, and cannot publish', () => {
      mount('/scorecard?tab=tiles', 'Agency User');
      expect(screen.queryByText('Enterprise engaged reach')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Publish / })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New tile' })).not.toBeInTheDocument();
    });

    it('a brand-assigned role sees its own brands only', () => {
      const person = db.stakeholders.find((s) => s.role === 'Brand Manager');
      mount('/scorecard', 'Brand Manager');
      for (const brand of db.brands) {
        const row = rowHeader(brand.name);
        if (person?.brandIds.includes(brand.id)) expect(row).toBeInTheDocument();
        else expect(row).not.toBeInTheDocument();
      }
    });

    it('a filtered list with no match offers a way back', () => {
      mount('/scorecard?tab=dictionary');
      fireEvent.change(screen.getByLabelText('Filter this list'), { target: { value: 'zzzz' } });
      fireEvent.click(screen.getByRole('button', { name: 'Clear the filter' }));
      expect(screen.getByText('Win rate', { selector: 'td span' })).toBeInTheDocument();
    });

    it('masks budget for a role outside the budget module', () => {
      mount('/scorecard', 'Content Manager');
      const brandId = db.stakeholders.find((s) => s.role === 'Content Manager')?.brandIds[0];
      expect(screen.getByTestId(`committed-${brandId}`)).toHaveTextContent(MASKED_TEXT);
      expect(screen.getByTestId(`committed-${brandId}`).textContent).not.toMatch(/\$/);
    });
  });

  describe('publish gate on the page', () => {
    const clickPublish = (tile: ScorecardTile) => fireEvent.click(screen.getByRole('button', { name: `Publish ${tile.title}` }));

    it('FR-8.3.01: a tile on a KPI not in the dictionary stays a draft', () => {
      const tile = draftByField('kpiId');
      mount('/scorecard?tab=tiles');
      expect(within(screen.getByTestId(`draft-${tile.id}`)).getByTestId('publish-blockers')).toHaveTextContent('not in the KPI dictionary');
      clickPublish(tile);
      expect(tileById(tile.id).status).toBe('Draft');
      expect(tileById(tile.id).publishedAt).toBeUndefined();
    });

    it('SC-07: a tile with no unit stays a draft', () => {
      const tile = draftByField('unit');
      mount('/scorecard?tab=tiles');
      expect(within(screen.getByTestId(`draft-${tile.id}`)).getByTestId('publish-blockers')).toHaveTextContent('no unit label');
      clickPublish(tile);
      expect(tileById(tile.id).status).toBe('Draft');
    });

    it('FR-8.1.06: a number with no label stays a draft', () => {
      const tile = draftByField('confidence');
      mount('/scorecard?tab=tiles');
      expect(within(screen.getByTestId(`draft-${tile.id}`)).getByTestId('publish-blockers')).toHaveTextContent('no confidence label');
      clickPublish(tile);
      expect(tileById(tile.id).status).toBe('Draft');
    });

    it('a clean draft publishes, with its label and author recorded', () => {
      const ctx = contextFor('default');
      const tile = seed.tiles.find((t) => t.status === 'Draft' && tilePublishBlockers(t, ctx).length === 0) as ScorecardTile;
      mount('/scorecard?tab=tiles');
      clickPublish(tile);
      expect(tileById(tile.id)).toMatchObject({ status: 'Published', publishedLabel: tileConfidence(tile, ctx) });
      expect(tileById(tile.id).publishedBy).toBeTruthy();
      expect(screen.queryByRole('button', { name: `Publish ${tile.title}` })).not.toBeInTheDocument();
    });

    it('fixing the unit in the dialog clears the block, and the tile then publishes', () => {
      const tile = draftByField('unit');
      mount('/scorecard?tab=tiles');
      fireEvent.click(screen.getByRole('button', { name: `Edit ${tile.title}` }));
      fireEvent.click(screen.getByRole('combobox', { name: 'Unit' }));
      fireEvent.click(screen.getByRole('option', { name: 'Per individual' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(tileById(tile.id).unit).toBe('individual');
      clickPublish(tile);
      expect(tileById(tile.id).status).toBe('Published');
    });

    it('a new tile needs a title and a KPI before it saves, and keeps what was typed', () => {
      mount('/scorecard?tab=tiles');
      const before = view.tiles.length;
      fireEvent.click(screen.getByRole('button', { name: 'New tile' }));
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Half filled' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      expect(screen.getByRole('alert')).toHaveTextContent('1 item to fix');
      expect(screen.getByText('Choose a KPI from the dictionary.')).toBeInTheDocument();
      expect(screen.getByLabelText('Title')).toHaveValue('Half filled');
      expect(view.tiles).toHaveLength(before);
    });

    it('a judgement tile shows what it rests on, and dates from when it was published', () => {
      const tile = seed.tiles.find((t) => t.status === 'Published' && t.figureKind === 'manual') as ScorecardTile;
      mount('/scorecard?tab=tiles');
      const card = screen.getAllByTestId('governed-tile').find((t) => within(t).queryByText(tile.title)) as HTMLElement;
      expect(card).toHaveTextContent(tile.manualRationale);
      expect(card).toHaveTextContent('Judgement');
      expect(within(card).getByText(/Source:/).parentElement).toHaveTextContent('Manual entry');
      expect(within(card).getByText(/^Last refresh/).parentElement).toHaveTextContent('Aug 3, 2026');
    });

    it('shows the tile with its definition, period, last refresh, source and label', async () => {
      mount('/scorecard?tab=tiles');
      const tile = screen.getAllByTestId('governed-tile').find((t) => within(t).queryByText('Enterprise engaged reach')) as HTMLElement;
      const kpi = currentKpi(seed.dictionary, 'KPD-010') as GovernedKpi;
      expect(within(tile).getByText(/^Period/).parentElement).toHaveTextContent(SCORECARD_PERIODS[0].label);
      expect(within(tile).getByText(/^Last refresh/).parentElement).toHaveTextContent('2026');
      expect(within(tile).getByText(/Source:/).parentElement).toHaveTextContent('(simulated)');
      expect(tile).toHaveTextContent('per individual');
      expect(tile).toHaveTextContent('Modelled');
      fireEvent.focus(within(tile).getByRole('button', { name: new RegExp(kpi.name) }));
      expect(await screen.findByTestId('kpi-definition')).toHaveTextContent(kpi.definition);
      expect(screen.getByTestId('kpi-definition')).toHaveTextContent(kpi.formula);
    });
  });

  describe('FR-8.3.01 dictionary on the page', () => {
    it('shows each governed field, and the CMO can open an edit', () => {
      mount('/scorecard?tab=dictionary');
      const row = screen.getByText('Win rate', { selector: 'td span' }).closest('tr') as HTMLElement;
      const kpi = currentKpi(seed.dictionary, 'KPD-003') as GovernedKpi;
      expect(row).toHaveTextContent(kpi.definition);
      expect(row).toHaveTextContent(kpi.formula);
      expect(row).toHaveTextContent(kpi.source);
      expect(row).toHaveTextContent('weekly');
      expect(row).toHaveTextContent(`v${kpi.version}`);
      expect(row).toHaveTextContent(db.stakeholders.find((s) => s.id === kpi.ownerStakeholderId)?.name ?? 'missing');
    });

    it('editing a definition creates a new version and keeps the old one', () => {
      mount('/scorecard?tab=dictionary');
      const old = currentKpi(seed.dictionary, 'KPD-003') as GovernedKpi;
      fireEvent.click(screen.getByRole('button', { name: 'Edit Win rate' }));
      fireEvent.change(screen.getByLabelText('Definition'), { target: { value: 'Share of decided opportunities that were won.' } });
      fireEvent.change(screen.getByLabelText('Why it changed'), { target: { value: 'Clearer wording.' } });
      fireEvent.click(screen.getByRole('button', { name: `Save as v${old.version + 1}` }));

      const rows = view.dictionary.filter((r) => r.kpiId === 'KPD-003');
      expect(rows).toHaveLength(old.version + 1);
      expect(rows.find((r) => r.id === old.id)).toMatchObject({ status: 'Superseded', definition: old.definition });
      expect(currentKpi(view.dictionary, 'KPD-003')).toMatchObject({ version: old.version + 1, definition: 'Share of decided opportunities that were won.' });

      fireEvent.click(screen.getByRole('button', { name: 'History of Win rate' }));
      const versions = screen.getAllByTestId('kpi-version');
      expect(versions).toHaveLength(old.version + 1);
      expect(versions[0]).toHaveTextContent('Current');
      expect(versions[1]).toHaveTextContent(old.definition);
      expect(versions[1]).toHaveTextContent('Superseded');
    });

    it('a failed save keeps what was typed and writes nothing', () => {
      mount('/scorecard?tab=dictionary');
      const before = view.dictionary.length;
      fireEvent.click(screen.getByRole('button', { name: 'Edit Win rate' }));
      fireEvent.change(screen.getByLabelText('Definition'), { target: { value: 'Changed' } });
      fireEvent.click(screen.getByRole('button', { name: /Save as v/ }));
      expect(screen.getByText('Say why the definition changed.')).toBeInTheDocument();
      expect(screen.getByLabelText('Definition')).toHaveValue('Changed');
      expect(view.dictionary).toHaveLength(before);
    });

    it('a view-only role cannot edit, but can read the history', () => {
      mount('/scorecard?tab=dictionary', 'Campaign Manager');
      expect(screen.queryByRole('button', { name: 'Edit Win rate' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New KPI' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'History of Win rate' })).toBeInTheDocument();
    });
  });

  describe('SC-13 on the page', () => {
    it('leaves out the brand on another version and says so', () => {
      mount('/scorecard?tab=compare');
      const lagging = db.brands.find((b) => b.id === laggingBrandId(db));
      expect(screen.getByTestId('version-flag')).toHaveTextContent(`${lagging?.name} is on v1`);
      const table = screen.getByTestId('comparison-table');
      expect(table).toHaveAttribute('data-one-version', 'true');
      expect(within(table).queryByText(lagging?.name ?? '')).not.toBeInTheDocument();
      const versions = within(table).getAllByRole('row').slice(1).map((r) => r.lastElementChild?.textContent);
      expect(new Set(versions)).toEqual(new Set(['v2']));
    });

    it('flags the mixed column on the side-by-side scorecard', () => {
      mount();
      expect(screen.getByTestId(`mixed-${LAGGING_KPI_ID}`)).toHaveTextContent('Mixed v1, v2');
    });
  });

  describe('FR-8.3.05 on the page', () => {
    const crm = refreshFeeds(seed.dictionary).find((f) => f.cadence === 'weekly');

    it('warns on the page and on the affected tiles only', () => {
      mount('/scorecard?tab=tiles');
      expect(screen.getByTestId('stale-banner')).toHaveTextContent('Aug 10, 2026 was missed');
      expect(screen.getByTestId('stale-banner')).toHaveTextContent('Last successful refresh Aug 3, 2026');
      const tiles = screen.getAllByTestId('governed-tile');
      const stale = (title: RegExp) => within(tiles.find((t) => within(t).queryByText(title)) as HTMLElement).queryByTestId('stale-warning');
      expect(stale(/pipeline created$/)).toBeInTheDocument();
      expect(stale(/win rate$/)).toBeInTheDocument();
      expect(stale(/^Enterprise engaged reach$/)).not.toBeInTheDocument();
    });

    it('a B2C brand scope has no pipeline KPI, so no stale warning', () => {
      const b2c = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2C');
      mount();
      expect(screen.getByTestId('stale-banner')).toBeInTheDocument();
      act(() => setScope({ brandId: b2c?.id }));
      expect(screen.queryByTestId('stale-banner')).not.toBeInTheDocument();
    });

    it('only the data engineer role may retry, and a retry logs a run and clears the warning', () => {
      mount('/scorecard?tab=refresh', 'Platform Admin');
      const before = view.refreshLog.length;
      fireEvent.click(screen.getByRole('button', { name: `Retry ${crm?.source}` }));
      expect(view.refreshLog).toHaveLength(before + 1);
      expect(view.refreshLog[0]).toMatchObject({ status: 'Succeeded', source: crm?.source });
      expect(view.refreshLog[0].note).toMatch(/simulated/);
      expect(screen.queryByTestId('stale-banner')).not.toBeInTheDocument();
      expect(screen.getByTestId(`feed-${crm?.id}`)).toHaveTextContent('Current');
    });

    it('anyone else sees the warning and last good sync, with no retry button', () => {
      mount('/scorecard?tab=refresh', 'CMO');
      expect(screen.getByTestId('stale-banner')).toHaveTextContent('A platform admin can retry this');
      expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    });

    it('logs each run, including the missed one', () => {
      mount('/scorecard?tab=refresh');
      expect(screen.getAllByText('Did not run').length).toBeGreaterThan(0);
      expect(screen.getByTestId(`feed-${crm?.id}`)).toHaveTextContent('Stale');
      expect(screen.getByText(`Showing 20 of ${seed.refreshLog.length}. Totals and the CSV cover all of them.`)).toBeInTheDocument();
    });
  });

  it('links to the Performance page for campaign detail', () => {
    mount();
    expect(screen.getByRole('link', { name: 'Campaign detail' })).toHaveAttribute('href', '/performance');
  });

  it('reads the live tests collection, so a sibling record changes the label', () => {
    const proven = getLoopSeed().tests.find((t) => t.id === 'EXP-001') as LoopTest;
    let update: (id: string, patch: Partial<LoopTest>) => void = () => {};
    function TestProbe() {
      update = useCollection<LoopTest>(LOOP_COLLECTIONS.tests, getLoopSeed().tests).updateIn;
      return null;
    }
    localStorage.setItem('marcomm-role', 'CMO');
    render(h(MemoryRouter, null, h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(ScorecardPage), h(TestProbe))))) as never);
    const cell = screen.getByTestId(`cell-${proven.brandId}-${proven.primaryKpiId}`);
    expect(cell).toHaveTextContent('Tested');
    act(() => update(proven.id, { status: 'Stopped' }));
    expect(screen.getByTestId(`cell-${proven.brandId}-${proven.primaryKpiId}`)).toHaveTextContent('Modelled');
  });
});
