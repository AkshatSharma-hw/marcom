/**
 * M8.2 Incrementality and Experimentation: each FR's acceptance check, proved on
 * every pack, then proved again through the mounted page where the check is a
 * block or a hiding rule (a refused launch, an estimate absent from the DOM and
 * from the exported rows).
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB, kpisForBrand } from '@/data/enterprise';
import {
  DEFAULT_REGISTRY_VIEW,
  DEFAULT_RESULTS_VIEW,
  DESIGN_OPTIONS,
  GOVERNANCE_COLLECTION,
  addDays,
  belowMinimum,
  calculatedMinimum,
  canApprove,
  canApproveEarlyStop,
  canClose,
  canRunTest,
  canSeeTest,
  daysBetween,
  decisionHref,
  designAllowed,
  designOptionsFor,
  draftBelowMinimum,
  draftFromTest,
  emptyDraft,
  experimentTiles,
  fieldsFromDraft,
  fmtRate,
  fmtSignedPct,
  getExperimentsSeed,
  governanceFor,
  hitRate,
  isCrossBrand,
  isMaterialEdit,
  kpisForBrands,
  launchBlockers,
  launchPatch,
  launchState,
  linkedDecision,
  minimumSamplePerArm,
  missingApprovals,
  monitorCsvRows,
  monitorSeries,
  monitorTests,
  monitorView,
  needsDecision,
  newTestFromDraft,
  plainLanguageResult,
  plannedArms,
  pooledRatePct,
  queryRegistry,
  queryResults,
  reconcileDraft,
  registryCsvRows,
  registryRow,
  requiredApprovals,
  resultCsvRows,
  resultTests,
  resultVerdict,
  reviewAgenda,
  scopeText,
  segmentCsvRows,
  segmentCut,
  segmentsForTest,
  stopPatch,
  testBrandIds,
  testInScope,
  validateDraft,
  validateStopReason,
  visibleResult,
  type DraftContext,
  type RegistryContext,
  type TestDraft,
  type TestGovernance,
} from '@/data/enterprise/experiments';
import {
  LOOP_COLLECTIONS,
  effectVisible,
  getLoopSeed,
  requiredSamplePerArm,
  testResult,
  type LoopTest,
  type ProgramDecision,
  type TestResult,
} from '@/data/enterprise/loop';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { Stakeholder } from '@/data/types';
import { exportCsv } from '@/lib/csv';
import { fmtDate } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ExperimentsPage from '@/pages/ExperimentsPage';
import { useCollection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

/* jsdom has no layout, so ResponsiveContainer would measure zero and draw nothing. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

/* The rows handed to the download are the export. */
vi.mock('@/lib/csv', () => ({ exportCsv: vi.fn() }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const contextFor = (
  pack: (typeof PACKS)[number],
  tests: { governance?: TestGovernance[]; decisions?: ProgramDecision[] } = {},
): RegistryContext => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  return {
    brandName: (id) => db.brands.find((b) => b.id === id)?.name ?? id,
    personName: (id) => db.stakeholders.find((s) => s.id === id)?.name ?? id,
    campaignName: (id) => db.campaigns.find((c) => c.id === id)?.name ?? id,
    kpiOf: (id) => edb.kpiDefinitions.find((k) => k.id === id),
    governance: tests.governance ?? getExperimentsSeed(pack).governance,
    decisions: tests.decisions ?? getLoopSeed(pack).decisions,
  };
};

const running = (pack: (typeof PACKS)[number] = 'default'): LoopTest =>
  getLoopSeed(pack).tests.find((t) => t.status === 'Running') as LoopTest;

const draftContext = (pack: (typeof PACKS)[number]): DraftContext => ({
  edb: getEnterpriseDB(pack),
  programs: getLoopSeed(pack).programs,
  stakeholders: getPackDB(pack).stakeholders,
});

/** A valid draft for the first brand with an open programme. */
function validDraft(pack: (typeof PACKS)[number]): TestDraft {
  const ctx = draftContext(pack);
  const brandId = ctx.programs.find((p) => p.status === 'Active')?.brandId as string;
  return reconcileDraft({ ...emptyDraft(brandId), name: 'A test', hypothesis: 'It lifts the measure.' }, ctx);
}

const result = (patch: Partial<TestResult>): TestResult => ({
  controlRatePct: 4,
  treatmentRatePct: 4.6,
  liftPct: 15,
  ciLowPct: 8,
  ciHighPct: 22,
  pValue: 0.001,
  significant: true,
  ...patch,
});

/* ------------------------------------------------------------------ */
/* Seed, on every pack                                                 */
/* ------------------------------------------------------------------ */

describe.each(PACKS)('M8.2 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const loop = getLoopSeed(pack);
  const seed = getExperimentsSeed(pack);
  const ctx = contextFor(pack);
  const direction = (id: string) => edb.kpiDefinitions.find((k) => k.id === id)?.direction ?? 'up';

  it('is memoised and rebuilds identically from scratch', async () => {
    expect(getExperimentsSeed(pack)).toBe(seed);
    vi.resetModules();
    const fresh = await import('@/data/enterprise/experiments');
    expect(fresh.getExperimentsSeed(pack)).not.toBe(seed);
    expect(JSON.stringify(fresh.getExperimentsSeed(pack))).toBe(JSON.stringify(seed));
  });

  it('gives every test a governance record with real brands', () => {
    expect(seed.governance.map((g) => g.id)).toEqual(loop.tests.map((t) => t.id));
    const brandIds = new Set(db.brands.map((b) => b.id));
    for (const record of seed.governance) {
      expect(record.additionalBrandIds.every((id) => brandIds.has(id)), record.id).toBe(true);
    }
  });

  it('every seeded test fits its brand: design, unit and measure', () => {
    for (const test of loop.tests) {
      const model = businessModelOf(test.brandId, edb);
      expect(designAllowed(model, test.design, test.unit), test.id).toBe(true);
      expect(kpisForBrand(test.brandId, edb).some((k) => k.id === test.primaryKpiId), test.id).toBe(true);
      if (model === 'B2B') expect(test.unit, test.id).toBe('account');
      if (model === 'B2C') expect(test.unit, test.id).not.toBe('account');
    }
  });

  it('every test that ran holds the sign-offs it needed', () => {
    for (const test of loop.tests.filter((t) => t.status !== 'Planned')) {
      expect(missingApprovals(test, governanceFor(test.id, seed.governance)), test.id).toEqual([]);
    }
  });

  it('a cross-brand test ran with enterprise approval, on brands that fit it', () => {
    const cross = seed.governance.filter(isCrossBrand);
    const ran = cross.filter((g) => loop.tests.find((t) => t.id === g.id)?.status === 'Complete');
    expect(ran).toHaveLength(1);
    expect(ran[0].approvals.some((a) => a.kind === 'enterprise')).toBe(true);
    for (const record of cross) {
      const test = loop.tests.find((t) => t.id === record.id) as LoopTest;
      for (const id of record.additionalBrandIds) {
        expect(designAllowed(businessModelOf(id, edb), test.design, test.unit), id).toBe(true);
        expect(kpisForBrand(id, edb).some((k) => k.id === test.primaryKpiId), id).toBe(true);
      }
    }
  });

  it('a planned test, where the pack has one, waits on enterprise approval only', () => {
    const planned = loop.tests.find((t) => t.status === 'Planned');
    if (!planned) return;
    const governance = governanceFor(planned.id, seed.governance);
    expect(isCrossBrand(governance)).toBe(true);
    const models = testBrandIds(planned, governance).map((id) => businessModelOf(id, edb));
    const blockers = launchBlockers(planned, governance, models);
    expect(blockers.map((b) => b.code)).toEqual(['enterprise']);
    expect(launchState(blockers)).toBe('Awaiting approval');
    const ctx = { ...draftContext(pack), keepOwnerId: planned.ownerStakeholderId };
    expect(validateDraft(draftFromTest(planned, governance), ctx)).toEqual({});
  });

  it('FR-8.2.01: a draft built for this pack validates and becomes a planned test', () => {
    const draft = validDraft(pack);
    expect(validateDraft(draft, draftContext(pack))).toEqual({});
    const test = newTestFromDraft(draft);
    expect(test.status).toBe('Planned');
    expect(test.control).toEqual({ exposed: 0, conversions: 0 });
    expect(daysBetween(test.startDate, test.endDate)).toBe(Number(draft.durationDays));
    expect(testResult(test)).toBeNull();
  });

  it('FR-8.2.02: the stopped test keeps partial results and a reason', () => {
    const stopped = loop.tests.filter((t) => t.status === 'Stopped');
    expect(stopped.length).toBeGreaterThan(0);
    for (const test of stopped) {
      expect(test.stopReason?.trim(), test.id).toBeTruthy();
      expect(test.control.exposed, test.id).toBeGreaterThan(0);
      expect(test.control.exposed, test.id).toBeLessThan(test.sampleSizePerArm);
      const row = registryRow(test, ctx);
      expect(row.stopReason).toBe(test.stopReason);
      expect(row.exposed).toBeGreaterThan(0);
    }
  });

  it('FR-8.2.03: the running test exposes no estimate in any row or export', () => {
    const test = running(pack);
    const hidden = testResult(test) as TestResult;
    expect(effectVisible(test)).toBe(false);
    expect(visibleResult(test)).toBeNull();

    const row = registryRow(test, ctx);
    expect(row.liftPct).toBeNull();
    expect(row.verdict).toBeNull();
    expect(row.liftText).toBe(`Hidden until ${fmtDate(test.endDate)}`);

    const rows = [
      registryCsvRows([row], DEFAULT_REGISTRY_VIEW.columns),
      resultCsvRows([test], ctx),
      monitorCsvRows([test], (id) => id),
    ];
    for (const exported of rows) {
      const text = JSON.stringify(exported);
      expect(text).toContain('Hidden until');
      expect(text).not.toContain(hidden.liftPct.toFixed(1));
      expect(text).not.toContain(hidden.treatmentRatePct.toFixed(1));
      expect(text).not.toContain(String(test.treatment.conversions));
    }
  });

  it('FR-8.2.04: every completed test reads by the significance rule', () => {
    const complete = loop.tests.filter((t) => t.status === 'Complete');
    for (const test of complete) {
      const outcome = testResult(test) as TestResult;
      const verdict = resultVerdict(outcome, direction(test.primaryKpiId), test.status);
      expect(verdict, test.id).toBe(outcome.significant ? 'Winner' : 'Inconclusive');
    }
    expect(complete.some((t) => !testResult(t)?.significant)).toBe(true);
  });

  it('FR-8.2.05: exactly one complete test is on the review agenda, linked to Programs', () => {
    const agenda = reviewAgenda(loop.tests, loop.decisions);
    expect(agenda).toHaveLength(1);
    expect(registryRow(agenda[0], ctx).decisionText).toBe('Needs decision');
    expect(decisionHref(agenda[0].id)).toBe(`/programs?test=${agenda[0].id}`);
    for (const test of loop.tests.filter((t) => t.status === 'Complete' && t.decisionId)) {
      expect(linkedDecision(test, loop.decisions)?.id, test.id).toBe(test.decisionId);
    }
  });

  it('cuts each completed test by segment, reconciling to the arms by the same rule', () => {
    expect(seed.segmentPools.account.length).toBeGreaterThanOrEqual(2);
    expect(seed.segmentPools.individual.length).toBeGreaterThanOrEqual(2);
    const personaIds = new Set(db.customerPersonas.map((p) => p.id));
    for (const test of loop.tests.filter((t) => t.status === 'Complete')) {
      const segments = segmentsForTest(test, seed.segmentPools);
      const rows = segmentCut(test, segments, direction(test.primaryKpiId));
      expect(rows).toHaveLength(segments.length);
      expect(rows.every((r) => personaIds.has(r.segment.id))).toBe(true);
      const total = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((sum, r) => sum + pick(r), 0);
      expect(total((r) => r.control.exposed)).toBe(test.control.exposed);
      expect(total((r) => r.treatment.exposed)).toBe(test.treatment.exposed);
      expect(total((r) => r.control.conversions)).toBe(test.control.conversions);
      expect(total((r) => r.treatment.conversions)).toBe(test.treatment.conversions);
      for (const row of rows) {
        expect(row.result).toEqual(testResult(row));
        expect(row.control.conversions).toBeLessThanOrEqual(row.control.exposed);
        expect(row.treatment.conversions).toBeLessThanOrEqual(row.treatment.exposed);
        if (!row.result?.significant) expect(row.verdict, row.segment.name).toBe('Inconclusive');
      }
      expect(JSON.stringify(segmentCut(test, segments, direction(test.primaryKpiId)))).toBe(JSON.stringify(rows));
    }
  });

  it('a strong test has both a significant segment and an inconclusive reading to show', () => {
    const verdicts = loop.tests
      .filter((t) => t.status === 'Complete')
      .flatMap((t) => segmentCut(t, segmentsForTest(t, seed.segmentPools), direction(t.primaryKpiId)))
      .map((r) => r.verdict);
    expect(verdicts).toContain('Winner');
    expect(verdicts).toContain('Inconclusive');
  });

  it('keeps a running or stopped test out of the segment cut', () => {
    for (const test of loop.tests.filter((t) => t.status !== 'Complete')) {
      expect(segmentCut(test, segmentsForTest(test, seed.segmentPools), 'up'), test.id).toEqual([]);
    }
    const exported = segmentCsvRows(loop.tests, seed.segmentPools, direction);
    const ids = new Set(exported.map((row) => row['Test id']));
    expect([...ids].sort()).toEqual(loop.tests.filter((t) => t.status === 'Complete').map((t) => t.id).sort());
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.2.01 rules                                                     */
/* ------------------------------------------------------------------ */

describe('FR-8.2.01 sample size and launch', () => {
  const planned: LoopTest = {
    ...running(),
    status: 'Planned',
    startDate: '2026-09-07',
    endDate: '2026-10-05',
    control: { exposed: 0, conversions: 0 },
    treatment: { exposed: 0, conversions: 0 },
    overrideReason: undefined,
    sampleSizePerArm: requiredSamplePerArm(4, 10),
    treatmentSplitPct: 50,
    reserveAmount: 0,
  };
  const signed: TestGovernance = {
    id: planned.id,
    additionalBrandIds: [],
    approvals: [{ kind: 'design', approvedBy: 'Lead', role: 'CMO', approvedOn: TODAY }],
  };
  const models = ['B2C'] as const;
  const codes = (test: LoopTest, governance = signed) => launchBlockers(test, governance, models).map((b) => b.code);

  it('equals the shared calculation at an even split and rises off it', () => {
    expect(minimumSamplePerArm(4, 10, 50)).toBe(requiredSamplePerArm(4, 10));
    expect(minimumSamplePerArm(4, 10, 80)).toBe(Math.ceil(requiredSamplePerArm(4, 10) / 0.64));
    expect(minimumSamplePerArm(4, 10, 20)).toBe(minimumSamplePerArm(4, 10, 80));
    expect(minimumSamplePerArm(4, 10, 90)).toBeGreaterThan(minimumSamplePerArm(4, 10, 80));
  });

  it('never reads unsizable inputs as needing no sample', () => {
    expect(minimumSamplePerArm(0, 10, 50)).toBe(0);
    expect(minimumSamplePerArm(4, 0, 50)).toBe(0);
    expect(minimumSamplePerArm(90, 50, 50)).toBe(0);
    expect(minimumSamplePerArm(4, 10, 0)).toBe(0);
    expect(minimumSamplePerArm(4, 10, 100)).toBe(0);
    expect(minimumSamplePerArm(Number.NaN, 10, 50)).toBe(0);
    expect(codes({ ...planned, minimumDetectableEffectPct: 0 })).toContain('sizing');
  });

  it('splits the planned total between the arms', () => {
    expect(plannedArms({ sampleSizePerArm: 1000, treatmentSplitPct: 50 })).toEqual({ control: 1000, treatment: 1000 });
    expect(plannedArms({ sampleSizePerArm: 1000, treatmentSplitPct: 90 })).toEqual({ control: 200, treatment: 1800 });
  });

  it('launches at the minimum', () => {
    expect(belowMinimum(planned)).toBe(false);
    expect(codes(planned)).toEqual([]);
    expect(launchState([])).toBe('Ready');
  });

  it('blocks one below the minimum until a real reason is given', () => {
    const short = { ...planned, sampleSizePerArm: calculatedMinimum(planned) - 1 };
    expect(codes(short)).toEqual(['sample']);
    expect(codes({ ...short, overrideReason: '   ' })).toEqual(['sample']);
    expect(codes({ ...short, overrideReason: 'Only this many accounts exist.' })).toEqual([]);
    expect(launchState(launchBlockers(short, signed, models))).toBe('Blocked');
  });

  it('an uneven split blocks a sample that passes at 50/50', () => {
    expect(codes(planned)).toEqual([]);
    expect(codes({ ...planned, treatmentSplitPct: 90 })).toEqual(['sample']);
  });

  it('only a planned test launches', () => {
    expect(codes({ ...planned, status: 'Running' })).toContain('status');
  });

  it('a design that does not fit the business model cannot launch', () => {
    expect(launchBlockers({ ...planned, design: 'Geo', unit: 'individual' }, signed, ['B2B']).map((b) => b.code)).toContain('design');
  });

  it('launching starts today and keeps the planned length', () => {
    const patch = launchPatch(planned, '');
    expect(patch.status).toBe('Running');
    expect(patch.startDate).toBe(TODAY);
    expect(daysBetween(patch.startDate, patch.endDate)).toBe(daysBetween(planned.startDate, planned.endDate));
    expect(patch.overrideReason).toBeUndefined();
    const short = { ...planned, sampleSizePerArm: 10 };
    expect(launchPatch(short, '  Small market.  ').overrideReason).toBe('Small market.');
  });

  it('requires approval by kind, and only the mapped role gives it', () => {
    expect(requiredApprovals({ reserveAmount: 0 }, signed)).toEqual(['design']);
    expect(requiredApprovals({ reserveAmount: 5000 }, signed)).toEqual(['design', 'reserve']);
    expect(requiredApprovals({ reserveAmount: 0 }, { additionalBrandIds: ['BRD-002'] })).toEqual(['design', 'enterprise']);
    expect(canApprove('design', 'CMO')).toBe(true);
    expect(canApprove('reserve', 'Executive')).toBe(true);
    expect(canApprove('reserve', 'CMO')).toBe(false);
    expect(canApprove('enterprise', 'Brand Manager')).toBe(false);
  });

  it('a cross-brand test cannot launch without enterprise approval', () => {
    const cross = { ...signed, additionalBrandIds: ['BRD-001'] };
    expect(codes(planned, cross)).toEqual(['enterprise']);
    const approved = {
      ...cross,
      approvals: [...cross.approvals, { kind: 'enterprise' as const, approvedBy: 'Lead', role: 'CMO' as const, approvedOn: TODAY }],
    };
    expect(codes(planned, approved)).toEqual([]);
  });

  it('a material edit voids approvals; a rename does not', () => {
    const fields = (patch: Partial<LoopTest>) => ({ ...planned, ...patch });
    expect(isMaterialEdit(planned, ['A'], fields({ name: 'Renamed' }), ['A'])).toBe(false);
    expect(isMaterialEdit(planned, ['A'], fields({ sampleSizePerArm: 1 }), ['A'])).toBe(true);
    expect(isMaterialEdit(planned, ['A'], fields({ reserveAmount: 1 }), ['A'])).toBe(true);
    expect(isMaterialEdit(planned, ['A'], fields({}), ['A', 'B'])).toBe(true);
  });
});

describe('FR-8.2.01 the design list and measures follow the business model', () => {
  const edb = getEnterpriseDB('default');
  const brandOf = (model: string): string =>
    getPackDB('default').brands.find((b) => businessModelOf(b.id, edb) === model)?.id as string;

  it('B2B is per account with no geo; B2C is individual, household and geo', () => {
    const b2b = designOptionsFor(['B2B']);
    expect(b2b.map((o) => o.unit)).toEqual(['account', 'account']);
    expect(b2b.some((o) => o.design === 'Geo')).toBe(false);
    expect(b2b.some((o) => o.design === 'Holdout')).toBe(true);

    const b2c = designOptionsFor(['B2C']);
    expect(b2c.some((o) => o.unit === 'account')).toBe(false);
    expect(b2c.map((o) => o.id)).toEqual(expect.arrayContaining(['holdout-individual', 'geo-individual']));

    expect(designOptionsFor(['mixed'])).toHaveLength(DESIGN_OPTIONS.length);
  });

  it('offers only measures that apply, and only designs in the measure\'s unit', () => {
    const b2c = kpisForBrands([brandOf('B2C')], edb).map((k) => k.name);
    expect(b2c).toContain('Trial rate');
    expect(b2c).not.toContain('Win rate');
    const b2b = kpisForBrands([brandOf('B2B')], edb).map((k) => k.name);
    expect(b2b).toContain('Win rate');
    expect(b2b).not.toContain('Trial rate');

    const basket = edb.kpiDefinitions.find((k) => k.name === 'Basket value');
    expect(designOptionsFor(['B2C'], basket).map((o) => o.unit)).toEqual(['household']);
  });

  it('a cross-brand test offers what every brand can run, and refuses a pair with no overlap', () => {
    const pair = [brandOf('B2B'), brandOf('B2C')];
    expect(kpisForBrands(pair, edb).every((k) => k.applies === 'both')).toBe(true);
    expect(designOptionsFor(['B2B', 'B2C'])).toEqual([]);

    const ctx = draftContext('default');
    const draft = reconcileDraft(
      { ...validDraft('default'), brandId: pair[0], additionalBrandIds: [pair[1]] },
      ctx,
    );
    expect(validateDraft(draft, ctx).designOptionId).toMatch(/No design fits/);
  });

  it('a stale measure or design fails validation next to its field', () => {
    const ctx = draftContext('default');
    const b2c = reconcileDraft({ ...validDraft('default'), brandId: brandOf('B2C') }, ctx);
    const winRate = edb.kpiDefinitions.find((k) => k.name === 'Win rate')?.id as string;
    expect(validateDraft({ ...b2c, primaryKpiId: winRate }, ctx).primaryKpiId).toBeTruthy();
    expect(validateDraft({ ...b2c, designOptionId: 'holdout-account' }, ctx).designOptionId).toBeTruthy();
  });
});

describe('FR-8.2.01 validation', () => {
  const ctx = draftContext('default');
  const base = validDraft('default');

  it.each([
    ['name', { name: '  ' }],
    ['hypothesis', { hypothesis: '' }],
    ['programId', { programId: 'nope' }],
    ['primaryKpiId', { primaryKpiId: 'nope' }],
    ['designOptionId', { designOptionId: 'nope' }],
    ['baselineRatePct', { baselineRatePct: '0' }],
    ['baselineRatePct', { baselineRatePct: '100' }],
    ['minimumDetectableEffectPct', { minimumDetectableEffectPct: '0' }],
    ['minimumDetectableEffectPct', { baselineRatePct: '90', minimumDetectableEffectPct: '50' }],
    ['treatmentSplitPct', { treatmentSplitPct: '2' }],
    ['sampleSizePerArm', { sampleSizePerArm: '12.5' }],
    ['sampleSizePerArm', { sampleSizePerArm: '' }],
    ['startDate', { startDate: addDays(TODAY, -1) }],
    ['durationDays', { durationDays: '0' }],
    ['ownerStakeholderId', { ownerStakeholderId: 'nope' }],
    ['reserveAmount', { reserveAmount: '-1' }],
  ] as const)('flags %s for %j', (field, patch) => {
    expect(validateDraft({ ...base, ...patch }, ctx)[field]).toBeTruthy();
  });

  it('a campaign must belong to the chosen programme', () => {
    expect(validateDraft({ ...base, campaignId: 'CMP-NOPE' }, ctx).campaignId).toBeTruthy();
  });

  it('a closed programme cannot take a new test', () => {
    const closed = ctx.programs.find((p) => p.status === 'Closed');
    expect(validateDraft({ ...base, brandId: closed?.brandId as string, programId: closed?.id as string }, ctx).programId).toBeTruthy();
  });

  it('warns below the minimum but still saves, because the block is at launch', () => {
    const short = { ...base, sampleSizePerArm: '100' };
    expect(draftBelowMinimum(short)).toBe(true);
    expect(validateDraft(short, ctx)).toEqual({});
    expect(draftBelowMinimum(base)).toBe(false);
  });

  it('keeps the arms when the fields are applied to a saved test', () => {
    expect(Object.keys(fieldsFromDraft(base))).not.toContain('control');
    expect(Object.keys(fieldsFromDraft(base))).not.toContain('status');
  });
});

describe('SC-04 role and brand rights', () => {
  it('a channel owner runs only tests on brands they hold', () => {
    expect(canRunTest('Brand Manager', ['BRD-002'], ['BRD-002'])).toBe(true);
    expect(canRunTest('Brand Manager', ['BRD-002'], ['BRD-004'])).toBe(false);
    expect(canRunTest('Brand Manager', ['BRD-002'], ['BRD-002', 'BRD-004'])).toBe(false);
    expect(canRunTest('CMO', ['BRD-002', 'BRD-004'], ['BRD-002', 'BRD-004'])).toBe(true);
  });

  it('the Executive and Platform Admin read but do not run', () => {
    expect(canRunTest('Executive', ['BRD-002'], ['BRD-002'])).toBe(false);
    expect(canRunTest('Platform Admin', ['BRD-002'], ['BRD-002'])).toBe(false);
    expect(canSeeTest('Executive', [], ['BRD-002'])).toBe(true);
  });

  it('a brand role sees only a test touching its own brands', () => {
    expect(canSeeTest('Brand Manager', ['BRD-002'], ['BRD-004'])).toBe(false);
    expect(canSeeTest('Brand Manager', ['BRD-002'], ['BRD-004', 'BRD-002'])).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.2.02 and FR-8.2.03 rules                                       */
/* ------------------------------------------------------------------ */

describe('FR-8.2.02 stopping and the registry', () => {
  const ctx = contextFor('default');
  const rows = getLoopSeed('default').tests.map((t) => registryRow(t, ctx));

  it('a stop needs a reason and leaves the arms alone', () => {
    expect(validateStopReason('  ')).toBeTruthy();
    expect(validateStopReason('Creative withdrawn.')).toBeUndefined();
    const patch = stopPatch('  Creative withdrawn. ');
    expect(patch).toEqual({ status: 'Stopped', stopReason: 'Creative withdrawn.' });
    expect(Object.keys(patch)).not.toContain('control');
    expect(Object.keys(patch)).not.toContain('treatment');
  });

  it('lists status, owner, dates and campaign for every test', () => {
    for (const row of rows) {
      expect(row.ownerName, row.id).not.toMatch(/^STK-/);
      expect(row.startDate, row.id).toMatch(/^\d{4}-/);
      expect(row.endDate, row.id).toMatch(/^\d{4}-/);
      expect(row.campaignName, row.id).not.toMatch(/^CMP-/);
    }
  });

  it('filters by status, design, owner, search and needs-decision', () => {
    const query = (patch: Partial<typeof DEFAULT_REGISTRY_VIEW>) => queryRegistry(rows, { ...DEFAULT_REGISTRY_VIEW, ...patch });
    expect(query({ statuses: ['Stopped'] }).every((r) => r.status === 'Stopped')).toBe(true);
    expect(query({ designs: ['Geo'] }).every((r) => r.design === 'Geo')).toBe(true);
    expect(query({ ownerIds: [rows[0].ownerId] }).every((r) => r.ownerId === rows[0].ownerId)).toBe(true);
    expect(query({ search: rows[1].id }).map((r) => r.id)).toEqual([rows[1].id]);
    expect(query({ needsDecisionOnly: true })).toHaveLength(1);
  });

  it('sorts both ways, and a hidden lift stays last in both, so it cannot be ranked', () => {
    const sorted = (sortDir: 'asc' | 'desc') => queryRegistry(rows, { ...DEFAULT_REGISTRY_VIEW, sortKey: 'lift', sortDir });
    const hiddenIds = rows.filter((r) => r.liftPct === null).map((r) => r.id).sort();
    for (const dir of ['asc', 'desc'] as const) {
      const lifts = sorted(dir).map((r) => r.liftPct);
      const firstHidden = lifts.indexOf(null);
      expect(lifts.slice(firstHidden).every((l) => l === null)).toBe(true);
      expect(sorted(dir).slice(firstHidden).map((r) => r.id)).toEqual(hiddenIds);
    }
    const shown = sorted('asc').filter((r) => r.liftPct !== null).map((r) => r.liftPct as number);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
  });

  it('the CSV follows the column chooser', () => {
    const exported = registryCsvRows(rows, ['status', 'owner']);
    expect(Object.keys(exported[0])).toEqual(['Test id', 'Name', 'Status', 'Owner']);
    expect(Object.keys(registryCsvRows(rows, ['dates'])[0])).toEqual(['Test id', 'Name', 'Start', 'End']);
  });
});

describe('FR-8.2.03 hiding the estimate', () => {
  const test = running();

  it('hides until the end date, shows on it', () => {
    expect(visibleResult(test, addDays(test.endDate, -1))).toBeNull();
    expect(visibleResult(test, test.endDate)).toEqual(testResult(test));
  });

  it('a stop alone does not reveal it, an approval does', () => {
    const stopped = { ...test, ...stopPatch('Budget pulled.') };
    expect(visibleResult(stopped)).toBeNull();
    expect(visibleResult({ ...stopped, earlyStopApprovedBy: 'Lead' })).toEqual(testResult(test));
  });

  it('approval follows a stop, only the lead gives it, and it is given once', () => {
    const stopped = { ...test, ...stopPatch('Budget pulled.') };
    expect(canApproveEarlyStop(test, 'CMO')).toBe(false);
    expect(canApproveEarlyStop(stopped, 'Campaign Manager')).toBe(false);
    expect(canApproveEarlyStop(stopped, 'CMO')).toBe(true);
    expect(canApproveEarlyStop({ ...stopped, earlyStopApprovedBy: 'Lead' }, 'CMO')).toBe(false);
    expect(canApproveEarlyStop(stopped, 'CMO', stopped.endDate)).toBe(false);
  });

  it('the monitor view carries exposure and a pooled measure, never an arm rate', () => {
    const view = monitorView(test);
    expect(view.effect).toBeNull();
    expect(view.hiddenUntil).toBe(test.endDate);
    expect(view.controlExposed).toBe(test.control.exposed);
    expect(Object.keys(view).join(' ')).not.toMatch(/conversion/i);
    const pooled =
      ((test.control.conversions + test.treatment.conversions) / (test.control.exposed + test.treatment.exposed)) * 100;
    expect(view.keyMeasurePct).toBeCloseTo(pooled);
    const hidden = testResult(test) as TestResult;
    expect(JSON.stringify(view)).not.toContain(hidden.liftPct.toFixed(1));
  });

  it('shows the effect in the view once allowed', () => {
    expect(monitorView(test, test.endDate).effect).toEqual(testResult(test));
    expect(monitorView(test, test.endDate).hiddenUntil).toBeNull();
  });

  it('the series ends on the record and holds no per-arm figure', () => {
    const series = monitorSeries(test);
    const last = series[series.length - 1];
    expect(last.date).toBe(TODAY);
    expect(last.exposed).toBe(test.control.exposed + test.treatment.exposed);
    expect(last.keyMeasurePct).toBeCloseTo(pooledRatePct(test) as number, 2);
    expect(series.map((p) => p.exposed)).toEqual([...series.map((p) => p.exposed)].sort((a, b) => a - b));
    expect(monitorSeries({ ...test, control: { exposed: 0, conversions: 0 }, treatment: { exposed: 0, conversions: 0 } })).toEqual([]);
  });

  it('a stopped test with a hidden estimate stays on the monitor and off the results', () => {
    const stopped = { ...test, ...stopPatch('Budget pulled.') };
    expect(monitorTests([stopped])).toEqual([stopped]);
    expect(resultTests([stopped])).toEqual([]);
    expect(monitorTests([{ ...stopped, earlyStopApprovedBy: 'Lead' }])).toEqual([]);
  });

  it('a running test closes only once its end date has passed', () => {
    expect(canClose(test)).toBe(false);
    expect(canClose(test, test.endDate)).toBe(true);
    expect(canClose({ ...test, status: 'Stopped' }, test.endDate)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* FR-8.2.04 and FR-8.2.05 rules                                       */
/* ------------------------------------------------------------------ */

describe('FR-8.2.04 the verdict', () => {
  const up = { name: 'Trial rate', direction: 'up' as const };
  const down = { name: 'Subscription churn', direction: 'down' as const };
  const flat = result({ liftPct: 1.8, ciLowPct: -5, ciHighPct: 8.6, pValue: 0.6, significant: false });

  it('not significant is inconclusive, whichever way it points', () => {
    expect(resultVerdict(flat, 'up', 'Complete')).toBe('Inconclusive');
    expect(resultVerdict({ ...flat, liftPct: -1.8 }, 'down', 'Complete')).toBe('Inconclusive');
    expect(resultVerdict(null, 'up', 'Complete')).toBe('Inconclusive');
  });

  it('a significant result in the bad direction is not a winner', () => {
    expect(resultVerdict(result({}), 'up', 'Complete')).toBe('Winner');
    expect(resultVerdict(result({ liftPct: -15 }), 'up', 'Complete')).toBe('Worse than control');
  });

  it('on a measure where down is good, less is the win', () => {
    expect(resultVerdict(result({ liftPct: -15 }), 'down', 'Complete')).toBe('Winner');
    expect(resultVerdict(result({}), 'down', 'Complete')).toBe('Worse than control');
  });

  it('only a completed test can win, however strong the partial lift', () => {
    expect(resultVerdict(result({}), 'up', 'Stopped')).toBe('Inconclusive');
    expect(resultVerdict(result({ liftPct: -15 }), 'up', 'Stopped')).toBe('Worse than control');
  });

  it('the sentence agrees and never says winner when inconclusive', () => {
    expect(plainLanguageResult(result({}), up, 'Complete')).toMatch(/^Treatment beat control: trial rate rose 15\.0%/);
    expect(plainLanguageResult(result({ liftPct: -15 }), down, 'Complete')).toMatch(/^Treatment beat control: subscription churn fell 15\.0%/);
    expect(plainLanguageResult(result({ liftPct: -15 }), up, 'Complete')).toMatch(/^Treatment did worse/);
    const inconclusive = [plainLanguageResult(flat, up, 'Complete'), plainLanguageResult(result({}), up, 'Stopped')];
    for (const sentence of inconclusive) {
      expect(sentence).toMatch(/^Inconclusive/);
      expect(sentence).not.toMatch(/winner|beat/i);
    }
    expect(plainLanguageResult(null, up, 'Running')).toMatch(/no result yet/);
  });

  it('hit rate counts winners only', () => {
    const tests = getLoopSeed('default').tests;
    const complete = tests.filter((t) => t.status === 'Complete');
    const wins = complete.filter((t) => testResult(t)?.significant).length;
    expect(hitRate(tests, () => 'up')).toBeCloseTo((wins / complete.length) * 100);
    expect(hitRate([], () => 'up')).toBeNull();
    const tiles = experimentTiles(tests, getLoopSeed('default').decisions, () => 'up', String);
    expect(tiles.find((t) => t.label === 'Hit rate')?.value).toBe(fmtRate((wins / complete.length) * 100));
  });

  it('results filter by verdict, search and lift order', () => {
    const tests = getLoopSeed('default').tests;
    const inconclusive = queryResults(tests, { ...DEFAULT_RESULTS_VIEW, verdicts: ['Inconclusive'] }, () => 'up');
    expect(inconclusive.length).toBeGreaterThan(0);
    expect(inconclusive.every((t) => !testResult(t)?.significant || t.status !== 'Complete')).toBe(true);
    expect(inconclusive.map((t) => t.id)).not.toContain(running().id);
    const byLift = queryResults(tests, { ...DEFAULT_RESULTS_VIEW, sort: 'lift' }, () => 'up').map((t) => testResult(t)?.liftPct as number);
    expect(byLift).toEqual([...byLift].sort((a, b) => b - a));
  });
});

describe('FR-8.2.05 needs decision', () => {
  const loop = getLoopSeed('default');
  const open = reviewAgenda(loop.tests, loop.decisions)[0];

  it('only a complete test can need one', () => {
    expect(needsDecision(open, loop.decisions)).toBe(true);
    expect(needsDecision({ ...open, status: 'Running' }, loop.decisions)).toBe(false);
    expect(needsDecision({ ...open, status: 'Stopped' }, loop.decisions)).toBe(false);
  });

  it('M9.2 setting decisionId takes it off the agenda', () => {
    const decided = { ...open, decisionId: loop.decisions[0].id };
    expect(needsDecision(decided, loop.decisions)).toBe(false);
    expect(linkedDecision(decided, loop.decisions)).toBe(loop.decisions[0]);
  });

  it('a link to a decision that no longer exists does not count', () => {
    expect(needsDecision({ ...open, decisionId: 'DEC-GONE' }, loop.decisions)).toBe(true);
  });
});

describe('scope', () => {
  const pack = 'default';
  const db = getPackDB(pack);
  const loop = getLoopSeed(pack);
  const seed = getExperimentsSeed(pack);
  const links = { programs: loop.programs, campaigns: db.campaigns };
  const inScope = (test: LoopTest, scope: Parameters<typeof testInScope>[2]) =>
    testInScope(test, governanceFor(test.id, seed.governance), scope, links);

  it('a test shows on each of its brands', () => {
    const cross = seed.governance.find(isCrossBrand) as TestGovernance;
    const test = loop.tests.find((t) => t.id === cross.id) as LoopTest;
    expect(inScope(test, { brandId: test.brandId })).toBe(true);
    expect(inScope(test, { brandId: cross.additionalBrandIds[0] })).toBe(true);
    const other = db.brands.find((b) => !testBrandIds(test, cross).includes(b.id));
    expect(inScope(test, { brandId: other?.id })).toBe(false);
  });

  it('filters by the programme unit and the campaign regions', () => {
    const test = loop.tests[0];
    const program = loop.programs.find((p) => p.id === test.programId);
    const campaign = db.campaigns.find((c) => c.id === test.campaignId);
    expect(inScope(test, { businessUnitId: program?.businessUnitId })).toBe(true);
    expect(inScope(test, { businessUnitId: 'BU-NOPE' })).toBe(false);
    expect(inScope(test, { regionId: campaign?.regionIds[0] })).toBe(true);
    expect(inScope(test, { regionId: 'REG-NOPE' })).toBe(false);
  });

  it('names the active scope', () => {
    /* XC-003: one format on every page, brand · business unit · region. */
    expect(scopeText({}, db)).toBe('All brands · All business units · All regions');
    expect(scopeText({ brandId: db.brands[0].id }, db)).toBe(`${db.brands[0].name} · All business units · All regions`);
  });
});

/* ------------------------------------------------------------------ */
/* The mounted page                                                    */
/* ------------------------------------------------------------------ */

describe('M8.2 page', () => {
  const loop = getLoopSeed();
  const seed = getExperimentsSeed();
  const db = getPackDB('default');
  const edb = getEnterpriseDB('default');
  const live = running();
  const hidden = testResult(live) as TestResult;
  const planned = loop.tests.find((t) => t.status === 'Planned') as LoopTest;
  const open = reviewAgenda(loop.tests, loop.decisions)[0];
  const inconclusive = loop.tests.find((t) => t.status === 'Complete' && !testResult(t)?.significant) as LoopTest;
  const csv = vi.mocked(exportCsv);

  let tests: LoopTest[];
  let governance: TestGovernance[];

  function Probe() {
    tests = useCollection<LoopTest>(LOOP_COLLECTIONS.tests, loop.tests).records;
    governance = useCollection<TestGovernance>(GOVERNANCE_COLLECTION, seed.governance).records;
    return null;
  }

  function ScopeTo({ brandId, children }: { brandId?: string; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => {
      if (brandId) setScope({ brandId });
    }, [brandId, setScope]);
    return children;
  }

  const mount = (path: string, role: AppRole = 'CMO', brandId?: string) => {
    localStorage.setItem('marcomm-role', role);
    return render(
      h(
        MemoryRouter,
        { initialEntries: [path] },
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { brandId, children: h(ExperimentsPage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };

  const find = (id: string) => tests.find((t) => t.id === id) as LoopTest;
  const button = (name: string | RegExp) => screen.getByRole('button', { name });
  const html = () => document.documentElement.outerHTML;

  const expectNoEstimate = () => {
    const page = html();
    expect(page).not.toContain(fmtSignedPct(hidden.liftPct));
    expect(page).not.toContain(hidden.liftPct.toFixed(1));
    expect(page).not.toContain(fmtRate(hidden.treatmentRatePct));
    expect(page).not.toContain(hidden.pValue.toFixed(3));
    expect(page).not.toContain(`>${live.treatment.conversions}<`);
  };

  const pick = (control: string, option: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: control }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  const optionsOf = (control: string): string[] => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: control }), { key: 'ArrowDown' });
    const names = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    return names;
  };

  beforeEach(() => {
    localStorage.clear();
    csv.mockClear();
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.scrollIntoView = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the active scope in the header and filters the registry by it', () => {
    const brand = db.brands.find((b) => b.id === live.brandId);
    mount('/experiments', 'CMO', brand?.id);
    expect(screen.getByText(new RegExp(`Scope: ${brand?.name}`))).toBeInTheDocument();
    expect(screen.getByTestId(`registry-${live.id}`)).toBeInTheDocument();
    const elsewhere = loop.tests.find((t) => !testBrandIds(t, governanceFor(t.id, seed.governance)).includes(live.brandId)) as LoopTest;
    expect(screen.queryByTestId(`registry-${elsewhere.id}`)).toBeNull();
  });

  it('SC-04: a brand role sees only tests on its own brands', () => {
    const manager = db.stakeholders.find((s) => s.role === 'Brand Manager') as Stakeholder;
    mount('/experiments', 'Brand Manager');
    for (const test of loop.tests) {
      const brands = testBrandIds(test, governanceFor(test.id, seed.governance));
      const expected = brands.some((id) => manager.brandIds.includes(id));
      expect(screen.queryByTestId(`registry-${test.id}`) !== null, test.id).toBe(expected);
    }
  });

  it('FR-8.2.02: lists every test with status, owner, dates and linked campaign', () => {
    mount('/experiments');
    for (const test of loop.tests) {
      const row = within(screen.getByTestId(`registry-${test.id}`));
      expect(row.getByText(test.status)).toBeInTheDocument();
      expect(row.getAllByText(db.stakeholders.find((s) => s.id === test.ownerStakeholderId)?.name as string).length).toBeGreaterThan(0);
      expect(row.getByText(db.campaigns.find((c) => c.id === test.campaignId)?.name as string)).toBeInTheDocument();
    }
  });

  it('FR-8.2.02: the status filter and the sort work on the page', () => {
    mount('/experiments');
    fireEvent.click(button('Needs decision'));
    expect(screen.getByTestId(`registry-${open.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`registry-${live.id}`)).toBeNull();
    fireEvent.click(button('Clear filters'));
    expect(screen.getByTestId(`registry-${live.id}`)).toBeInTheDocument();

    fireEvent.click(button('Test'));
    const names = screen.getAllByTestId(/^registry-/).map((row) => within(row).getAllByRole('button')[0].textContent ?? '');
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en-US')));
  });

  it.each(['registry', 'monitor', 'results', 'design'])(
    'FR-8.2.03: keeps the running estimate out of the DOM on the %s tab',
    (tab) => {
      mount(`/experiments?tab=${tab}`);
      expectNoEstimate();
    },
  );

  it('FR-8.2.03: keeps it out of the opened test, and says when it appears', () => {
    mount(`/experiments?test=${live.id}`);
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByTestId('effect-hidden').textContent).toContain(`Hidden until ${fmtDate(live.endDate)}`);
    expect(within(sheet).getAllByText(/both arms pooled/).length).toBeGreaterThan(0);
    expectNoEstimate();
  });

  it('FR-8.2.03: the monitor shows exposure and the pooled key measure', () => {
    mount('/experiments?tab=monitor');
    const card = within(screen.getByTestId(`monitor-${live.id}`));
    expect(card.getAllByText(new Intl.NumberFormat('en-US').format(live.control.exposed))).toHaveLength(2);
    expect(card.getByText(fmtRate(pooledRatePct(live) as number))).toBeInTheDocument();
    expect(card.getByTestId('effect-hidden')).toBeInTheDocument();
    expect(screen.getByText('Simulated exposure feed')).toBeInTheDocument();
  });

  it.each([
    ['registry', 'experiments.csv'],
    ['monitor', 'experiments-monitor.csv'],
  ])('FR-8.2.03: holds the estimate back from the %s CSV', (tab, file) => {
    mount(`/experiments?tab=${tab}`);
    fireEvent.click(button('Export CSV'));
    expect(csv).toHaveBeenCalledTimes(1);
    const [name, rows] = csv.mock.calls[0];
    expect(name).toBe(file);
    const text = JSON.stringify(rows);
    expect(text).toContain(`Hidden until ${fmtDate(live.endDate)}`);
    expect(text).not.toContain(hidden.liftPct.toFixed(1));
    expect(text).not.toContain(hidden.treatmentRatePct.toFixed(1));
    expect(text).not.toContain(String(live.treatment.conversions));
  });

  it('FR-8.2.03: the results tab leaves a hidden test out of its CSV and says so', () => {
    mount('/experiments?tab=results');
    expect(screen.getByText(/1 test not listed/)).toBeInTheDocument();
    fireEvent.click(button('Export CSV'));
    const rows = csv.mock.calls[0][1];
    expect(rows.map((r) => r['Test id'])).not.toContain(live.id);
    expect(JSON.stringify(rows)).not.toContain(hidden.liftPct.toFixed(1));
  });

  it('FR-8.2.02 and 8.2.03: a stop needs a reason, keeps partial results, and stays hidden until approved', () => {
    mount('/experiments?tab=monitor');
    const card = screen.getByTestId(`monitor-${live.id}`);
    fireEvent.click(within(card).getByRole('button', { name: 'Stop test' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop test' }));
    expect(within(dialog).getAllByText(/Give the reason/).length).toBeGreaterThan(0);
    expect(find(live.id).status).toBe('Running');

    fireEvent.change(within(dialog).getByLabelText('Stop reason'), { target: { value: 'Channel budget was pulled.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop test' }));

    const stopped = find(live.id);
    expect(stopped.status).toBe('Stopped');
    expect(stopped.stopReason).toBe('Channel budget was pulled.');
    expect(stopped.control).toEqual(live.control);
    expect(stopped.treatment).toEqual(live.treatment);

    expect(screen.getByTestId(`monitor-${live.id}`)).toHaveTextContent('Channel budget was pulled.');
    expect(screen.getByTestId('effect-hidden')).toBeInTheDocument();
    expectNoEstimate();

    fireEvent.click(button('Approve early stop'));
    const cmo = db.stakeholders.find((s) => s.role === 'CMO') as Stakeholder;
    expect(find(live.id).earlyStopApprovedBy).toBe(cmo.name);
    expect(screen.queryByTestId(`monitor-${live.id}`)).toBeNull();
  });

  it('FR-8.2.03: the estimate appears once the early stop is approved', () => {
    mount('/experiments?tab=monitor');
    fireEvent.click(within(screen.getByTestId(`monitor-${live.id}`)).getByRole('button', { name: 'Stop test' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Stop reason'), { target: { value: 'Stopped for review.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop test' }));
    fireEvent.click(button('Approve early stop'));
    cleanup();

    mount('/experiments?tab=results');
    const card = within(screen.getByTestId(`result-${live.id}`));
    expect(card.getByText(fmtSignedPct(hidden.liftPct))).toBeInTheDocument();
    expect(card.getByText('Partial results')).toBeInTheDocument();
    expect(card.getByTestId('verdict')).toHaveTextContent('Inconclusive');
    expect(card.getByTestId('partial-results')).toHaveTextContent('Stopped for review.');
    expect(card.getByTestId('partial-results')).toHaveTextContent('Early stop approved by');
  });

  it('FR-8.2.03: only the experimentation lead can approve the early stop', () => {
    mount('/experiments?tab=monitor', 'Campaign Manager');
    fireEvent.click(within(screen.getByTestId(`monitor-${live.id}`)).getByRole('button', { name: 'Stop test' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Stop reason'), { target: { value: 'Stopped by channel owner.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop test' }));
    expect(find(live.id).status).toBe('Stopped');
    expect(screen.queryByRole('button', { name: 'Approve early stop' })).toBeNull();
    expectNoEstimate();
  });

  it('a test past its end date shows its estimate, closes, and joins the review agenda', () => {
    const ended = { ...live, endDate: TODAY, decisionId: undefined };
    localStorage.setItem(
      'marcomm-store:default',
      JSON.stringify({
        __v: 'v1',
        data: { [LOOP_COLLECTIONS.tests]: loop.tests.map((t) => (t.id === live.id ? ended : t)) },
        audit: [],
      }),
    );
    mount('/experiments?tab=monitor');
    expect(screen.queryByTestId('effect-hidden')).toBeNull();
    fireEvent.click(button('Close as complete'));
    expect(find(live.id).status).toBe('Complete');
    cleanup();

    mount('/experiments?tab=results');
    expect(within(screen.getByTestId('review-agenda')).getByRole('button', { name: live.name })).toBeInTheDocument();
    expect(within(screen.getByTestId(`result-${live.id}`)).getByText(fmtSignedPct(hidden.liftPct))).toBeInTheDocument();
  });

  it('a role that cannot run a test has no stop or launch control', () => {
    mount('/experiments?tab=monitor', 'Executive');
    expect(screen.queryByRole('button', { name: 'Stop test' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New test' })).toBeNull();
    cleanup();
    mount('/experiments?tab=design', 'Executive');
    expect(screen.queryByRole('button', { name: 'Launch' })).toBeNull();
  });

  it('FR-8.2.04: a non-significant result reads inconclusive, never winner', () => {
    mount('/experiments?tab=results');
    const card = screen.getByTestId(`result-${inconclusive.id}`);
    expect(within(card).getByTestId('verdict')).toHaveTextContent('Inconclusive');
    expect(within(card).getByTestId('plain-result').textContent).toMatch(/^Inconclusive/);
    expect(within(card).getByTestId('verdict')).not.toHaveTextContent('Winner');
    expect(within(card).getByTestId('plain-result').textContent).not.toMatch(/winner/i);
  });

  it('FR-8.2.04: a significant result shows lift, interval, p-value and a sentence', () => {
    mount('/experiments?tab=results');
    const outcome = testResult(open) as TestResult;
    const card = within(screen.getByTestId(`result-${open.id}`));
    expect(card.getByTestId('verdict')).toHaveTextContent('Winner');
    expect(card.getByText(fmtSignedPct(outcome.liftPct))).toBeInTheDocument();
    expect(card.getByText('p-value', { selector: 'dt' })).toBeInTheDocument();
    expect(card.getByText('95% interval', { selector: 'dt' })).toBeInTheDocument();
    expect(card.getByTestId('plain-result').textContent).toMatch(/^Treatment beat control/);
  });

  it('lift by segment shows on a completed test, by the same rule', () => {
    mount('/experiments?tab=results');
    const direction = edb.kpiDefinitions.find((k) => k.id === inconclusive.primaryKpiId)?.direction ?? 'up';
    const rows = segmentCut(inconclusive, segmentsForTest(inconclusive, seed.segmentPools), direction);
    const card = within(screen.getByTestId(`result-${inconclusive.id}`));
    expect(card.getAllByTestId('segment-row')).toHaveLength(rows.length);
    expect(card.getByText(rows[0].segment.name)).toBeInTheDocument();
    expect(card.getByText('Simulated cut')).toBeInTheDocument();
    rows.forEach((row, index) => {
      expect(card.getAllByTestId('segment-row')[index]).toHaveTextContent(row.verdict);
    });
    const stopped = loop.tests.find((t) => t.status === 'Stopped') as LoopTest;
    expect(within(screen.getByTestId(`result-${stopped.id}`)).queryByTestId('segment-cut')).toBeNull();
  });

  it('FR-8.2.05: a complete test with no decision shows Needs decision and links to Programs', () => {
    mount('/experiments?tab=results');
    const agenda = within(screen.getByTestId('review-agenda'));
    expect(agenda.getByRole('link', { name: 'Record decision' })).toHaveAttribute('href', `/programs?test=${open.id}`);
    const card = within(screen.getByTestId(`result-${open.id}`));
    expect(card.getByTestId('needs-decision')).toHaveTextContent('Needs decision');
    expect(card.getByRole('link', { name: /Record the decision/ })).toHaveAttribute('href', `/programs?test=${open.id}`);
  });

  it('FR-8.2.05: a complete test with a decision shows it, and M9.2 setting one clears the state', () => {
    const decided = loop.tests.find((t) => t.status === 'Complete' && t.decisionId) as LoopTest;
    const decision = loop.decisions.find((d) => d.id === decided.decisionId) as ProgramDecision;
    mount(`/experiments?test=${decided.id}`);
    expect(within(screen.getByRole('dialog')).getByTestId('decision-link')).toHaveTextContent(`Decision: ${decision.decision}`);
    cleanup();

    localStorage.setItem(
      'marcomm-store:default',
      JSON.stringify({
        __v: 'v1',
        data: { [LOOP_COLLECTIONS.tests]: loop.tests.map((t) => (t.id === open.id ? { ...t, decisionId: decision.id } : t)) },
        audit: [],
      }),
    );
    mount(`/experiments?test=${open.id}`);
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByTestId('decision-link')).toBeInTheDocument();
    expect(sheet.queryByTestId('needs-decision')).toBeNull();
  });

  it('a role without Programs sees the state but no dead link', () => {
    mount('/experiments?tab=results', 'Content Manager');
    expect(screen.queryByRole('link', { name: /Record/ })).toBeNull();
  });

  it('opens a test from /experiments?test=<id>, and says so when the id is unknown', () => {
    mount(`/experiments?test=${open.id}`);
    expect(within(screen.getByRole('dialog')).getByText(open.name)).toBeInTheDocument();
    cleanup();
    mount('/experiments?test=EXP-999');
    expect(screen.getByTestId('test-not-found')).toHaveTextContent('EXP-999');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a test from the list', () => {
    mount('/experiments');
    fireEvent.click(button(open.name));
    expect(within(screen.getByRole('dialog')).getByText(open.hypothesis)).toBeInTheDocument();
  });

  it('cross-brand: a planned test is refused until enterprise approval is recorded', () => {
    mount('/experiments?tab=design');
    const card = () => within(screen.getByTestId(`planned-${planned.id}`));
    expect(card().getByText('Awaiting approval')).toBeInTheDocument();
    expect(card().getByText('Cross-brand')).toBeInTheDocument();

    fireEvent.click(card().getByRole('button', { name: 'Launch' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Launch test' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enterprise approval is missing');
    expect(find(planned.id).status).toBe('Planned');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(screen.getByTestId('approval-enterprise')).getByRole('button', { name: 'Approve' }));
    /* Report R39: each sign-off is a confirmed decision. */
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    const cmo = db.stakeholders.find((s) => s.role === 'CMO') as Stakeholder;
    expect(governanceFor(planned.id, governance).approvals.find((a) => a.kind === 'enterprise')?.approvedBy).toBe(cmo.name);
    expect(card().getByText('Ready')).toBeInTheDocument();

    fireEvent.click(card().getByRole('button', { name: 'Launch' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Launch test' }));
    const launched = find(planned.id);
    expect(launched.status).toBe('Running');
    expect(launched.startDate).toBe(TODAY);
    expect(screen.queryByTestId(`planned-${planned.id}`)).toBeNull();
  });

  it('cross-brand: a channel owner can neither approve nor launch it', () => {
    mount('/experiments?tab=design', 'Campaign Manager');
    const card = within(screen.getByTestId(`planned-${planned.id}`));
    expect(card.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(card.queryByRole('button', { name: 'Launch' })).toBeNull();
  });

  it('FR-8.2.01: launching below the minimum is refused without an override reason', () => {
    /* Shrink the planned test, which voids its sign-offs, then collect them again. */
    mount('/experiments?tab=design');
    fireEvent.click(within(screen.getByTestId(`planned-${planned.id}`)).getByRole('button', { name: 'Edit design' }));
    fireEvent.change(screen.getByLabelText('Planned sample per arm'), { target: { value: '1000' } });
    expect(screen.getByTestId('below-minimum')).toBeInTheDocument();
    fireEvent.click(button('Save as planned'));
    expect(find(planned.id).sampleSizePerArm).toBe(1000);
    expect(governanceFor(planned.id, governance).approvals).toEqual([]);

    const approve = (kind: string) => {
      fireEvent.click(within(screen.getByTestId(`approval-${kind}`)).getByRole('button', { name: 'Approve' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    };
    approve('design');
    approve('enterprise');
    cleanup();
    mount('/experiments?tab=design', 'Executive');
    approve('reserve');
    cleanup();
    mount('/experiments?tab=design');

    const card = within(screen.getByTestId(`planned-${planned.id}`));
    expect(card.getByText('Blocked')).toBeInTheDocument();
    expect(card.getByTestId('launch-rule')).toHaveTextContent('below the calculated minimum');

    fireEvent.click(card.getByRole('button', { name: 'Launch' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Launch test' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('below the calculated minimum');
    expect(find(planned.id).status).toBe('Planned');

    fireEvent.change(within(dialog).getByLabelText('Override reason'), { target: { value: '   ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Launch test' }));
    expect(find(planned.id).status).toBe('Planned');

    fireEvent.change(within(dialog).getByLabelText('Override reason'), { target: { value: 'Only 1,000 accounts exist.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Launch test' }));
    expect(find(planned.id).status).toBe('Running');
    expect(find(planned.id).overrideReason).toBe('Only 1,000 accounts exist.');
  });

  it('a rename keeps the sign-offs', () => {
    mount('/experiments?tab=design');
    fireEvent.click(within(screen.getByTestId(`planned-${planned.id}`)).getByRole('button', { name: 'Edit design' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed test' } });
    fireEvent.click(button('Save as planned'));
    expect(find(planned.id).name).toBe('Renamed test');
    expect(governanceFor(planned.id, governance).approvals.length).toBeGreaterThan(0);
  });

  describe('the design form', () => {
    const brandName = (model: string) =>
      db.brands.find((b) => businessModelOf(b.id, edb) === model && loop.programs.some((p) => p.brandId === b.id && p.status !== 'Closed'))?.name as string;

    it('shows errors next to the fields with a summary, and keeps what was entered', () => {
      mount('/experiments');
      fireEvent.click(button('New test'));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.change(dialog.getByLabelText('Hypothesis'), { target: { value: 'My hypothesis' } });
      fireEvent.change(dialog.getByLabelText('Baseline rate (%)'), { target: { value: '0' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Save as planned' }));

      expect(dialog.getByRole('alert')).toHaveTextContent('2 items to fix');
      expect(dialog.getAllByText('Name the test.')).toHaveLength(2);
      expect(dialog.getByLabelText('Hypothesis')).toHaveValue('My hypothesis');
      expect(tests).toHaveLength(loop.tests.length);
    });

    it('calculates the minimum from the inputs and warns when the plan is below it', () => {
      mount('/experiments');
      fireEvent.click(button('New test'));
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getByTestId('calculated-sample')).toHaveTextContent('39,473 per arm');
      expect(dialog.queryByTestId('below-minimum')).toBeNull();

      fireEvent.change(dialog.getByLabelText('Treatment share (%)'), { target: { value: '80' } });
      expect(dialog.getByTestId('calculated-sample')).toHaveTextContent('61,677 per arm');
      expect(dialog.getByTestId('below-minimum')).toBeInTheDocument();

      fireEvent.click(dialog.getByRole('button', { name: 'Use minimum' }));
      expect(dialog.getByLabelText('Planned sample per arm')).toHaveValue('61677');
      expect(dialog.queryByTestId('below-minimum')).toBeNull();
    });

    it('offers each brand only its own measures and designs', () => {
      mount('/experiments');
      fireEvent.click(button('New test'));

      pick('Brand', brandName('B2B'));
      expect(optionsOf('Primary measure')).toContain('Win rate');
      expect(optionsOf('Primary measure')).not.toContain('Trial rate');
      const b2b = optionsOf('Design');
      expect(b2b).toContain('Account-level holdout');
      expect(b2b).not.toContain('Geo holdout');
      expect(b2b).not.toContain('Individual holdout');

      pick('Brand', brandName('B2C'));
      expect(optionsOf('Primary measure')).toContain('Trial rate');
      expect(optionsOf('Primary measure')).not.toContain('Win rate');
      const b2c = optionsOf('Design');
      expect(b2c).toContain('Geo holdout');
      expect(b2c).toContain('Individual holdout');
      expect(b2c).not.toContain('Account-level holdout');
    });

    it('saves a new planned test, which then needs its approvals', () => {
      mount('/experiments');
      fireEvent.click(button('New test'));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Created in a test' } });
      fireEvent.change(dialog.getByLabelText('Hypothesis'), { target: { value: 'It will lift.' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Save as planned' }));

      const created = tests.find((t) => t.name === 'Created in a test') as LoopTest;
      expect(created.id).toBe('EXP-007');
      expect(created.status).toBe('Planned');
      /* Report R38: the test remembers who designed it, so they never sign it off. */
      expect(governanceFor(created.id, governance)).toMatchObject({ id: created.id, additionalBrandIds: [], approvals: [] });
      expect(governanceFor(created.id, governance).createdByStakeholderId).toBeTruthy();
      const card = within(screen.getByTestId(`planned-${created.id}`));
      expect(card.getByText('Awaiting approval')).toBeInTheDocument();
    });

    it('a second brand makes it cross-brand, so it needs enterprise approval', () => {
      mount('/experiments');
      fireEvent.click(button('New test'));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.change(dialog.getByLabelText('Name'), { target: { value: 'Across brands' } });
      fireEvent.change(dialog.getByLabelText('Hypothesis'), { target: { value: 'It travels.' } });
      pick('Brand', brandName('B2C'));
      const mixed = db.brands.find((b) => businessModelOf(b.id, edb) === 'mixed')?.name as string;
      fireEvent.click(dialog.getByRole('checkbox', { name: `Also runs on ${mixed}` }));
      expect(dialog.getByTestId('cross-brand-note')).toBeInTheDocument();
      fireEvent.click(dialog.getByRole('button', { name: 'Save as planned' }));

      const created = tests.find((t) => t.name === 'Across brands') as LoopTest;
      expect(isCrossBrand(governanceFor(created.id, governance))).toBe(true);
      const card = within(screen.getByTestId(`planned-${created.id}`));
      expect(card.getByTestId('approval-enterprise')).toHaveTextContent('Waiting on');
    });
  });

  it('says where the spec roles landed, on screen', () => {
    mount('/experiments?tab=design');
    expect(screen.getByTestId('role-note')).toHaveTextContent('experimentation lead');
    expect(screen.getByTestId('role-note')).toHaveTextContent('Executive as finance');
  });

  it('an empty scope explains the list and offers one action', () => {
    const empty = db.brands.find(
      (b) => !loop.tests.some((t) => testBrandIds(t, governanceFor(t.id, seed.governance)).includes(b.id)),
    );
    if (!empty) return;
    mount('/experiments?tab=monitor', 'CMO', empty.id);
    expect(screen.getByText('No tests are running in this scope')).toBeInTheDocument();
    expect(button('Open test design')).toBeInTheDocument();
  });
});
