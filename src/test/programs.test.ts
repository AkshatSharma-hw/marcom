/**
 * M9.2 Program Review and Decision Engine: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block.
 */

import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { getEnterpriseDB, kpisForBrand } from '@/data/enterprise';
import { unspentBudget } from '@/data/enterprise/learning';
import {
  LOOP_COLLECTIONS,
  getLoopSeed,
  type LoopTest,
  type Program,
  type ProgramDecision,
  type StopRecord,
} from '@/data/enterprise/loop';
import {
  CFO_ROLE,
  ENTERPRISE_APPROVER_ROLE,
  POOL_COLLECTION,
  READINGS_COLLECTION,
  REVIEW_WINDOW_DAYS,
  activationBlockers,
  addDays,
  allocationFromDraft,
  approvalsRequired,
  attainmentPct,
  buildReviewPack, measureQualifier,
  canDecideGate,
  canEditProgram,
  canProposeAllocation,
  canRecordDecision,
  closeBlockers,
  criterionTrend,
  decideGate,
  decisionFromDraft,
  draftFromProgram,
  emptyAllocationDraft,
  emptyCriterionDraft,
  emptyDecisionDraft,
  emptyProgramDraft,
  fmtKpiValue,
  followUpState,
  getProgramsSeed,
  latestDecision,
  linkableTests,
  missingStopRecord,
  nextMoveId,
  nextPoolId,
  overdueDecisions,
  packConfidence,
  personaOf,
  poolBalances,
  poolEntryInScope,
  poolTotals,
  programBudgetPosition,
  programFromDraft,
  programInScope,
  programKind,
  programsDueForReview,
  releaseFromDecision,
  scalingPrograms,
  scopeText,
  stopRecordFor,
  stopRecordPath,
  suggestedRelease,
  supersededReadings,
  testEvidencePath,
  testReserveAllocated,
  trendLabel,
  undatedFigures,
  undecidedTests,
  validateAllocationDraft,
  validateDecisionDraft,
  validateOutcome,
  validateProgramDraft,
  type CriterionReading,
  type DecisionDraft,
  type PoolAllocation,
  type PoolEntry,
  type PoolRelease,
  type ProgramDraft,
  type TrendPoint,
} from '@/data/enterprise/programs';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { amountFieldLabel } from '@/lib/approvalLimits';
import { fmtCurrency, fmtDateShort } from '@/lib/format';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ProgramsPage from '@/pages/ProgramsPage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

/* jsdom has no layout, so ResponsiveContainer would measure zero. */
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children, { width: 800, height: 300 } as never),
}));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;

const allocations = (entries: PoolEntry[]): PoolAllocation[] =>
  entries.filter((e): e is PoolAllocation => e.kind === 'Allocation');
const releases = (entries: PoolEntry[]): PoolRelease[] =>
  entries.filter((e): e is PoolRelease => e.kind === 'Release');

describe.each(PACKS)('M9.2 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const loop = getLoopSeed(pack);
  const seed = getProgramsSeed(pack);
  const personaName = (id: string) => db.customerPersonas.find((p) => p.id === id)?.name ?? id;

  it('is memoised and rebuilds identically from scratch', async () => {
    expect(getProgramsSeed(pack)).toBe(seed);
    vi.resetModules();
    const fresh = await import('@/data/enterprise/programs');
    expect(fresh.getProgramsSeed(pack)).not.toBe(seed);
    expect(JSON.stringify(fresh.getProgramsSeed(pack))).toBe(JSON.stringify(seed));
  });

  it('FR-9.2.01: the seeded draft cannot be activated, and every active program could have been', () => {
    const drafts = loop.programs.filter((p) => p.status === 'Draft');
    expect(drafts).toHaveLength(1);
    expect(activationBlockers(drafts[0])).toHaveLength(2);
    for (const program of loop.programs.filter((p) => p.status === 'Active')) {
      expect(activationBlockers({ ...program, status: 'Draft' }), program.id).toEqual([]);
    }
  });

  it('shows all three agenda queues on first load', () => {
    expect(programsDueForReview(loop.programs).length).toBeGreaterThan(0);
    expect(undecidedTests(loop.tests)).toHaveLength(1);
    expect(overdueDecisions(loop.decisions)).toHaveLength(1);
  });

  it('FR-9.2.04: releases every stop into the pool, matching the stop record where one exists', () => {
    const stops = loop.decisions.filter((d) => d.decision === 'Stop');
    expect(releases(seed.pool).map((r) => r.decisionId).sort()).toEqual(stops.map((d) => d.id).sort());
    for (const release of releases(seed.pool)) {
      const record = loop.stopRecords.find((r) => r.decisionId === release.decisionId);
      const program = loop.programs.find((p) => p.id === release.programId);
      /* With no record yet, the amount M9.3 will prefill, so the two agree. */
      expect(release.amount).toBe(record?.budgetReleased ?? unspentBudget(program as Program, db));
      expect(release.sourceBrandId).toBe(program?.brandId);
      expect(release.amount).toBeLessThanOrEqual(program?.budget ?? 0);
    }
  });

  it('FR-9.2.04: seeds one allocation waiting on the CFO that has moved nothing', () => {
    const waiting = allocations(seed.pool).filter((a) => a.status === 'In approval');
    expect(waiting).toHaveLength(1);
    const [pending] = waiting;
    expect(pending.amount).toBeGreaterThan(seed.approvalLimit);
    expect(pending.approvals.map((a) => a.gate)).toContain('CFO');
    expect(pending.reason).toContain(loop.programs.find((p) => p.id === pending.targetProgramId)?.name);
    expect(scalingPrograms(loop.programs, loop.decisions).map((p) => p.id)).toContain(pending.targetProgramId);
    const target = loop.programs.find((p) => p.id === pending.targetProgramId);
    expect(programBudgetPosition(target as Program, seed.pool).allocatedIn).toBe(0);
  });

  it('never promises more than the pool holds', () => {
    for (const balance of poolBalances(seed.pool)) {
      expect(balance.available, balance.brandId).toBeGreaterThanOrEqual(0);
    }
    expect(testReserveAllocated(seed.pool)).toBeGreaterThan(0);
  });

  it('FR-9.2.02: every program with criteria builds a pack with a source date on every figure', () => {
    for (const program of loop.programs.filter((p) => p.criteria.length > 0)) {
      const built = buildReviewPack({
        program, tests: loop.tests, decisions: loop.decisions, entries: seed.pool,
        readings: seed.readings, seed, edb, personaName,
      });
      expect(built.figures.length, program.id).toBeGreaterThan(program.criteria.length);
      expect(undatedFigures(built), program.id).toEqual([]);
      for (const row of built.rows) {
        expect(row.trend, row.id).not.toBe('Not enough readings');
        expect(row.points[row.points.length - 1].value).toBe(program.criteria.find((c) => c.id === row.id)?.actual);
      }
    }
  });

  it('dates every seeded reading before the result it leads to', () => {
    for (const reading of seed.readings) {
      const criterion = loop.programs.flatMap((p) => p.criteria).find((c) => c.id === reading.criterionId);
      expect(reading.date < (criterion?.sourceDate ?? '')).toBe(true);
      expect(reading.simulated).toBe(true);
    }
  });

  it('seeds a persona target on one criterion, in the pack language', () => {
    const [criterionId, personaId] = Object.entries(seed.criterionPersonas)[0];
    expect(db.customerPersonas.some((p) => p.id === personaId)).toBe(true);
    const criterion = loop.programs.flatMap((p) => p.criteria).find((c) => c.id === criterionId);
    expect(criterion && personaOf(criterion, seed)).toBe(personaId);
  });

  it('SC-10: types each program for its business model', () => {
    expect(programKind('B2B', 'always-on')).toBe('Pipeline program');
    expect(programKind('B2B', 'product-launch')).toBe('Account play');
    expect(programKind('B2C', 'seasonal')).toBe('Promotion');
    expect(programKind('B2C', 'product-launch')).toBe('Product launch');
  });
});

describe('M9.2 rules', () => {
  const edb = getEnterpriseDB('default');
  const loop = getLoopSeed('default');
  const seed = getProgramsSeed('default');
  const draftProgram = loop.programs.find((p) => p.status === 'Draft') as Program;
  const stoppedOpen = loop.programs.find((p) => missingStopRecord(p, loop.decisions, loop.stopRecords) && p.status === 'Active') as Program;
  const scaling = scalingPrograms(loop.programs, loop.decisions)[0];
  const undecided = undecidedTests(loop.tests)[0];
  const undecidedProgram = loop.programs.find((p) => p.id === undecided.programId) as Program;
  const limit = seed.approvalLimit;

  const decision = (patch: Partial<ProgramDecision>): ProgramDecision => ({
    id: 'DEC-900', programId: 'PRG-X', decision: 'Scale', reason: 'r', evidenceLink: '/x',
    decidedOn: '2026-08-01', ownerStakeholderId: 'S', nextReviewDate: '2026-09-01', ...patch,
  });

  describe('FR-9.2.01 register', () => {
    const programDraft = (patch: Partial<ProgramDraft>): ProgramDraft => ({
      ...emptyProgramDraft('STK-001', draftProgram.brandId),
      name: 'A program',
      businessUnitId: draftProgram.businessUnitId,
      budget: '1000',
      ...patch,
    });
    const kpi = kpisForBrand(draftProgram.brandId, edb)[0];

    it('names each missing piece and clears when both exist', () => {
      expect(activationBlockers({ status: 'Draft', criteria: [], reviewDate: '2026-09-01' })).toEqual(['Add at least one success criterion.']);
      expect(activationBlockers({ status: 'Draft', criteria: loop.programs[0].criteria, reviewDate: '' })).toEqual(['Set a review date.']);
      expect(activationBlockers({ status: 'Draft', criteria: loop.programs[0].criteria, reviewDate: '2026-09-01' })).toEqual([]);
      expect(activationBlockers({ status: 'Active', criteria: loop.programs[0].criteria, reviewDate: '2026-09-01' })).toHaveLength(1);
    });

    it('lets a draft save incomplete but stops an active program losing what activated it', () => {
      expect(Object.values(validateProgramDraft(programDraft({}), 'Draft', edb)).filter(Boolean)).toEqual([]);
      const errors = validateProgramDraft(programDraft({}), 'Active', edb);
      expect(errors.reviewDate).toBeDefined();
      expect(errors.criteria).toBeDefined();
    });

    it('requires the basics', () => {
      const errors = validateProgramDraft(programDraft({ name: ' ', budget: 'x', brandId: '', businessUnitId: '' }), 'Draft', edb);
      expect(Object.keys(errors).sort()).toEqual(['brandId', 'budget', 'businessUnitId', 'name']);
    });

    it('SC-10: refuses a measure the brand does not report', () => {
      const offered = kpisForBrand(draftProgram.brandId, edb).map((k) => k.id);
      const foreign = edb.kpiDefinitions.find((k) => !offered.includes(k.id));
      const row = { ...emptyCriterionDraft(), kpiId: foreign?.id ?? '', target: '5' };
      expect(validateProgramDraft(programDraft({ criteria: [row] }), 'Draft', edb)['criteria.0.kpiId']).toContain('does not apply');
    });

    it('FR-9.2.02: a result cannot be saved without its source date', () => {
      const row = { ...emptyCriterionDraft(), kpiId: kpi.id, target: '5', actual: '3' };
      const errors = validateProgramDraft(programDraft({ criteria: [row] }), 'Draft', edb);
      expect(errors['criteria.0.sourceDate']).toBeDefined();
      const future = { ...row, sourceDate: addDays(TODAY, 1) };
      expect(validateProgramDraft(programDraft({ criteria: [future] }), 'Draft', edb)['criteria.0.sourceDate']).toContain('future');
    });

    it('allows one row per measure per persona', () => {
      const row = { ...emptyCriterionDraft(), kpiId: kpi.id, target: '5' };
      expect(validateProgramDraft(programDraft({ criteria: [row, row] }), 'Draft', edb).criteria).toBeDefined();
      const split = [row, { ...row, personaId: 'PER-001' }];
      expect(validateProgramDraft(programDraft({ criteria: split }), 'Draft', edb).criteria).toBeUndefined();
    });

    it('round-trips a program through its draft and keeps the persona', () => {
      const program = loop.programs[0];
      const draft = draftFromProgram(program, seed);
      expect(draft.criteria[0].personaId).toBe(Object.values(seed.criterionPersonas)[0]);
      const saved = programFromDraft(draft, program.id, program);
      expect(saved.status).toBe('Active');
      expect(saved.criteria.map((c) => c.id)).toEqual(program.criteria.map((c) => c.id));
      expect(personaOf(saved.criteria[0], { criterionPersonas: {} })).toBe(Object.values(seed.criterionPersonas)[0]);
    });

    it('gives a new criterion an id that does not collide', () => {
      const program = loop.programs[0];
      const draft = draftFromProgram(program, seed);
      const saved = programFromDraft({ ...draft, criteria: [...draft.criteria, { ...emptyCriterionDraft(), kpiId: kpi.id, target: '1' }] }, program.id, program);
      expect(new Set(saved.criteria.map((c) => c.id)).size).toBe(saved.criteria.length);
    });

    it('never turns a typed Tested into a saved claim', () => {
      const program = { ...loop.programs[0], criteria: [{ ...loop.programs[0].criteria[0], confidence: 'Tested' as const }] };
      expect(draftFromProgram(program, seed).criteria[0].confidence).toBe('Modelled');
    });

    it('retires an old result into the trend when a newer one replaces it', () => {
      const program = loop.programs[0];
      const [first] = program.criteria;
      const after = { ...program, criteria: [{ ...first, actual: 9, sourceDate: '2026-08-12' }, ...program.criteria.slice(1)] };
      expect(supersededReadings(program, after)).toEqual([
        expect.objectContaining({ criterionId: first.id, date: first.sourceDate, value: first.actual, simulated: false }),
      ]);
      expect(supersededReadings(program, program)).toEqual([]);
    });

    it('SC-16: holds the edit right per brand', () => {
      expect(canEditProgram('CMO', 'BRD-001', [])).toBe(true);
      expect(canEditProgram('Brand Manager', 'BRD-001', ['BRD-001'])).toBe(true);
      expect(canEditProgram('Brand Manager', 'BRD-002', ['BRD-001'])).toBe(false);
      expect(canEditProgram(CFO_ROLE, 'BRD-001', ['BRD-001'])).toBe(false);
    });

    it('filters by brand, business unit and, through campaigns, region', () => {
      const program = loop.programs[0];
      const campaigns = [{ id: program.campaignIds[0], regionIds: ['REG-A'] }];
      expect(programInScope(program, { brandId: program.brandId }, campaigns)).toBe(true);
      expect(programInScope(program, { brandId: 'other' }, campaigns)).toBe(false);
      expect(programInScope(program, { businessUnitId: 'other' }, campaigns)).toBe(false);
      expect(programInScope(program, { regionId: 'REG-A' }, campaigns)).toBe(true);
      expect(programInScope(program, { regionId: 'REG-B' }, campaigns)).toBe(false);
    });

    it('names the active scope', () => {
      const db = getPackDB('default');
      expect(scopeText({}, db)).toBe('All brands · All business units · All regions');
      expect(scopeText({ brandId: db.brands[0].id }, db)).toContain(db.brands[0].name);
    });
  });

  describe('closing a program', () => {
    const closed = loop.programs.find((p) => p.status === 'Closed') as Program;
    const record: StopRecord = {
      id: 'STP-900', programId: stoppedOpen.id, reason: 'r', evidence: 'e', decisionOwnerStakeholderId: 'S',
      budgetReleased: 1, recordedOn: TODAY,
      decisionId: latestDecision(stoppedOpen.id, loop.decisions)?.id ?? '',
    };

    it('FR-9.3.03: blocks a stopped program with no stop record, and points at M9.3', () => {
      expect(closeBlockers(stoppedOpen, loop.decisions, loop.stopRecords)[0]).toContain('stop record');
      expect(stopRecordPath(stoppedOpen.id)).toBe(`/learning?tab=stops&program=${stoppedOpen.id}`);
      expect(closeBlockers(stoppedOpen, loop.decisions, [...loop.stopRecords, record])).toEqual([]);
    });

    it('does not count a stop record from an earlier stop', () => {
      const later = decision({ id: 'DEC-901', programId: stoppedOpen.id, decision: 'Stop', decidedOn: '2026-08-12' });
      expect(closeBlockers(stoppedOpen, [...loop.decisions, later], [...loop.stopRecords, record])).toHaveLength(1);
    });

    it('lets a program close once a later decision replaces the stop', () => {
      const later = decision({ id: 'DEC-901', programId: stoppedOpen.id, decision: 'Scale', decidedOn: '2026-08-12' });
      expect(closeBlockers(stoppedOpen, [...loop.decisions, later], loop.stopRecords)).toEqual([]);
    });

    it('does not let a program with no decision skip the stop record', () => {
      expect(closeBlockers(undecidedProgram, loop.decisions, loop.stopRecords)[0]).toContain('Record a decision');
    });

    it('refuses to close twice', () => {
      expect(closeBlockers(closed, loop.decisions, loop.stopRecords)).toHaveLength(1);
    });

    it('reads the latest decision by date, then sequence past 999', () => {
      const rows = [
        decision({ id: 'DEC-999', decision: 'Fix', decidedOn: '2026-08-02' }),
        decision({ id: 'DEC-1000', decision: 'Stop', decidedOn: '2026-08-02' }),
        decision({ id: 'DEC-001', decision: 'Scale', decidedOn: '2026-08-01' }),
      ];
      expect(latestDecision('PRG-X', rows)?.id).toBe('DEC-1000');
      expect(latestDecision('none', rows)).toBeUndefined();
    });
  });

  describe('review agenda', () => {
    const active = loop.programs.find((p) => p.status === 'Active') as Program;
    const at = (reviewDate: string, status: Program['status'] = 'Active'): Program => ({ ...active, id: reviewDate, reviewDate, status });

    it(`looks ${REVIEW_WINDOW_DAYS} days ahead, keeps anything past due, and skips the rest`, () => {
      const horizon = addDays(TODAY, REVIEW_WINDOW_DAYS);
      const rows = [at(addDays(horizon, 1)), at(horizon), at('2026-01-01'), at(TODAY, 'Closed'), at('', 'Draft')];
      expect(programsDueForReview(rows).map((p) => p.reviewDate)).toEqual(['2026-01-01', horizon]);
    });

    it('FR-8.2.05: holds a complete test until it has a decision', () => {
      expect(undecidedTests([undecided])).toEqual([undecided]);
      expect(undecidedTests([{ ...undecided, decisionId: 'DEC-1' }])).toEqual([]);
      expect(undecidedTests([{ ...undecided, status: 'Running' }])).toEqual([]);
    });
  });

  describe('FR-9.2.02 review pack', () => {
    const pack = (program: Program, patch: { tests?: LoopTest[]; readings?: CriterionReading[] } = {}) =>
      buildReviewPack({
        program, tests: patch.tests ?? loop.tests, decisions: loop.decisions, entries: seed.pool,
        readings: patch.readings ?? seed.readings, seed, edb, personaName: (id) => id,
      });

    it('takes the good direction into account', () => {
      expect(attainmentPct({ target: 10, actual: 12 }, 'up')).toBeCloseTo(120);
      expect(attainmentPct({ target: 10, actual: 20 }, 'down')).toBeCloseTo(50);
      expect(attainmentPct({ target: 10, actual: null }, 'up')).toBeNull();
      expect(attainmentPct({ target: 10, actual: 0 }, 'down')).toBeNull();
    });

    it('reads a trend against the good direction', () => {
      const points = (a: number, b: number): TrendPoint[] => [
        { date: '2026-01-01', value: a, simulated: false },
        { date: '2026-02-01', value: b, simulated: false },
      ];
      expect(trendLabel(points(10, 12), 'up')).toBe('Improving');
      expect(trendLabel(points(10, 12), 'down')).toBe('Worsening');
      expect(trendLabel(points(100, 100.5), 'up')).toBe('Flat');
      expect(trendLabel(points(10, 12).slice(0, 1), 'up')).toBe('Not enough readings');
    });

    it('ends the trend on the current value and ignores other criteria', () => {
      const [criterion] = loop.programs[0].criteria;
      const trend = criterionTrend(criterion, seed.readings);
      expect(trend).toHaveLength(4);
      expect(trend[3]).toEqual({ date: criterion.sourceDate, value: criterion.actual, simulated: false });
      expect(trend.map((p) => p.date)).toEqual([...trend.map((p) => p.date)].sort());
    });

    it('FR-8.1.06: Tested comes from a live test and leaves with it', () => {
      const test = loop.tests.find((t) => t.id === undecided.id) as LoopTest;
      const [criterion] = undecidedProgram.criteria;
      expect(criterion.confidence).toBe('Modelled');
      expect(packConfidence(criterion, undecidedProgram.brandId, [test])).toBe('Tested');
      expect(packConfidence({ ...criterion, confidence: 'Tested' }, undecidedProgram.brandId, [])).toBe('Modelled');
      expect(packConfidence({ ...criterion, confidence: 'Judgement' }, undecidedProgram.brandId, [])).toBe('Judgement');
      expect(pack(undecidedProgram).rows[0].confidence).toBe('Tested');
    });

    it('FR-8.2.03: keeps a running test estimate out of the pack and its figures', () => {
      const running = loop.tests.find((t) => t.status === 'Running') as LoopTest;
      const program = loop.programs.find((p) => p.id === running.programId) as Program;
      const built = pack(program);
      const row = built.tests.find((t) => t.id === running.id);
      expect(row?.verdict).toBe('Hidden until the end date');
      expect(row?.lift).toBeNull();
      expect(built.figures.some((f) => f.section === 'Tests')).toBe(false);
    });

    it('FR-8.2.04: calls a non-significant result inconclusive', () => {
      const flat = loop.tests.find((t) => t.status === 'Complete' && t.id !== undecided.id && t.programId !== scaling.id) as LoopTest;
      const program = loop.programs.find((p) => p.id === flat.programId) as Program;
      expect(pack(program).tests.find((t) => t.id === flat.id)?.verdict).toBe('Inconclusive');
    });

    it('lists a target with no result, and reports an actual with no date instead of hiding it', () => {
      const [first, ...rest] = undecidedProgram.criteria;
      const noResult = pack({ ...undecidedProgram, criteria: [{ ...first, actual: null }, ...rest] }, { readings: [] });
      expect(noResult.rows[0].met).toBeNull();
      expect(noResult.rows[0].trend).toBe('Not enough readings');
      expect(undatedFigures(noResult)).toEqual([]);
      const undated = pack({ ...undecidedProgram, criteria: [{ ...first, sourceDate: '' }, ...rest] });
      expect(undatedFigures(undated).map((f) => f.id)).toEqual([`${first.id}-actual`]);
    });

    it('shows the budget net of the ledger, each line dated', () => {
      const stopped = loop.programs.find((p) => p.id === releases(seed.pool)[0].programId) as Program;
      const lines = pack(stopped).budget.map((f) => [f.label, f.sourceDate]);
      expect(lines).toEqual([
        ['Approved budget', TODAY],
        ['Released to the pool', releases(seed.pool)[0].recordedOn],
        ['Current budget', TODAY],
      ]);
    });

    it('formats each measure in its own unit, percentages to one place', () => {
      expect(fmtKpiValue(6.17, { format: 'percent' })).toBe('6.2%');
      expect(fmtKpiValue(1000, { format: 'currency' })).toBe(fmtCurrency(1000));
      expect(fmtKpiValue(30, { format: 'days' })).toBe('30.0 days');
      expect(fmtKpiValue(1200, { format: 'count' })).toBe('1,200');
    });
  });

  describe('FR-9.2.03 decision form', () => {
    const context = { program: undecidedProgram, tests: loop.tests, decisions: loop.decisions, currentBudget: undecidedProgram.budget };
    const draft = (patch: Partial<DecisionDraft>): DecisionDraft => ({
      ...emptyDecisionDraft(undecidedProgram.id, undecided),
      decision: 'Scale',
      reason: 'It worked.',
      ...patch,
    });

    it('opens on the test, with its evidence and a follow-up date', () => {
      const opened = emptyDecisionDraft(undecidedProgram.id, undecided);
      expect(opened.testId).toBe(undecided.id);
      expect(opened.evidenceLink).toBe(testEvidencePath(undecided.id));
      expect(opened.nextReviewDate > TODAY).toBe(true);
      expect(emptyDecisionDraft('PRG-X', { id: 'EXP-1', decisionId: 'DEC-1' }).testId).toBe('');
    });

    it('accepts a complete scale decision', () => {
      expect(Object.values(validateDecisionDraft(draft({}), context)).filter(Boolean)).toEqual([]);
    });

    it('blocks a fix without a test window', () => {
      const errors = validateDecisionDraft(draft({ decision: 'Fix' }), context);
      expect(errors.windowStart).toContain('test window');
      expect(errors.windowEnd).toContain('test window');
      expect(validateDecisionDraft(draft({ decision: 'Fix', windowStart: '2026-08-20' }), context).windowEnd).toBeDefined();
      expect(validateDecisionDraft(draft({ decision: 'Fix', windowEnd: '2026-09-20' }), context).windowStart).toBeDefined();
    });

    it('blocks a window that ends before it starts, or has already ended', () => {
      expect(validateDecisionDraft(draft({ decision: 'Fix', windowStart: '2026-09-20', windowEnd: '2026-09-10' }), context).windowEnd).toContain('after the start');
      expect(validateDecisionDraft(draft({ decision: 'Fix', windowStart: '2026-07-01', windowEnd: '2026-07-20' }), context).windowEnd).toContain('after today');
    });

    it('keeps the window on a fix and leaves it off anything else', () => {
      const fix = draft({ decision: 'Fix', windowStart: '2026-08-20', windowEnd: '2026-09-20' });
      expect(Object.values(validateDecisionDraft(fix, context)).filter(Boolean)).toEqual([]);
      expect(decisionFromDraft(fix, 'STK').testWindow).toEqual({ startDate: '2026-08-20', endDate: '2026-09-20' });
      expect(decisionFromDraft({ ...fix, decision: 'Scale' }, 'STK').testWindow).toBeUndefined();
    });

    it('requires a choice, a reason and an evidence link', () => {
      const errors = validateDecisionDraft(draft({ decision: '', reason: ' ', evidenceLink: '' }), context);
      expect(Object.keys(errors).sort()).toEqual(['decision', 'evidenceLink', 'reason']);
    });

    it('accepts only an in-app path as evidence', () => {
      for (const bad of ['https://example.com', '//example.com', 'experiments', '/a b']) {
        expect(validateDecisionDraft(draft({ evidenceLink: bad }), context).evidenceLink, bad).toBeDefined();
      }
    });

    it('needs a follow-up after today, since that is what overdue is measured from', () => {
      expect(validateDecisionDraft(draft({ nextReviewDate: TODAY }), context).nextReviewDate).toBeDefined();
      expect(validateDecisionDraft(draft({ nextReviewDate: '' }), context).nextReviewDate).toBeDefined();
    });

    it('refuses a draft or closed program, and a test that is taken or belongs elsewhere', () => {
      expect(validateDecisionDraft(draft({}), { ...context, program: draftProgram }).programId).toBeDefined();
      expect(validateDecisionDraft(draft({}), { ...context, program: undefined }).programId).toBeDefined();
      const taken = loop.tests.find((t) => t.programId === scaling.id) as LoopTest;
      expect(validateDecisionDraft(draft({ testId: taken.id }), context).testId).toContain('another program');
      const decided = { ...undecided, decisionId: 'DEC-777' };
      const tests = loop.tests.map((t) => (t.id === undecided.id ? decided : t));
      expect(validateDecisionDraft(draft({}), { ...context, tests }).testId).toContain('DEC-777');
    });

    it('offers only tests that can take a decision', () => {
      expect(linkableTests(undecidedProgram.id, loop.tests).map((t) => t.id)).toEqual([undecided.id]);
      expect(linkableTests(scaling.id, loop.tests)).toEqual([]);
    });

    it('a stop must say what it releases, and cannot release more than the program holds', () => {
      const stop = (releaseAmount: string) => validateDecisionDraft(draft({ decision: 'Stop', releaseAmount }), context).releaseAmount;
      expect(stop('')).toBeDefined();
      expect(stop('-1')).toBeDefined();
      expect(stop(String(undecidedProgram.budget + 1))).toContain(fmtCurrency(undecidedProgram.budget));
      expect(stop(String(undecidedProgram.budget))).toBeUndefined();
      expect(stop('0')).toBeUndefined();
    });

    it('suggests the uncommitted budget, never more than the program holds', () => {
      const db = getPackDB('default');
      const uncommitted = unspentBudget(undecidedProgram, db);
      expect(uncommitted).toBeGreaterThan(0);
      expect(suggestedRelease(undecidedProgram, undecidedProgram.budget, db)).toBe(uncommitted);
      expect(suggestedRelease(undecidedProgram, 10, db)).toBe(10);
      expect(suggestedRelease(undecidedProgram, -10, db)).toBe(0);
    });

    it('refuses a second stop, which would release the money twice', () => {
      const errors = validateDecisionDraft(draft({ programId: stoppedOpen.id, testId: '', decision: 'Stop', releaseAmount: '1' }), { ...context, program: stoppedOpen });
      expect(errors.decision).toContain('already stopped');
    });

    it('only the review chair records a decision', () => {
      expect(canRecordDecision('CMO')).toBe(true);
      for (const role of ['Executive', 'Brand Manager', 'Campaign Manager', 'Platform Admin'] as AppRole[]) {
        expect(canRecordDecision(role), role).toBe(false);
      }
    });
  });

  describe('FR-9.2.04 reallocation', () => {
    const brand = seed.pool[seed.pool.length - 1].sourceBrandId;
    const release = (sourceBrandId: string, amount: number, id = 'REL-901'): PoolRelease => ({
      id, kind: 'Release', sourceBrandId, programId: 'PRG-X', decisionId: 'DEC-X', amount, recordedOn: TODAY, recordedByStakeholderId: 'S',
    });
    const draft = (patch: Partial<ReturnType<typeof emptyAllocationDraft>>) => ({
      ...emptyAllocationDraft(),
      sourceBrandId: scaling.brandId,
      targetProgramId: scaling.id,
      amount: '1000',
      reason: 'Because it scales.',
      ...patch,
    });
    const make = (patch: Partial<ReturnType<typeof emptyAllocationDraft>>) =>
      allocationFromDraft(draft(patch), { id: 'ALC-900', limit, programs: loop.programs, proposerId: 'S' });
    const gateContext = (role: AppRole = CFO_ROLE, note = '') => ({ role, actorId: 'EXEC', note, programs: loop.programs, decisions: loop.decisions });

    /* FIN-002 replaced "enterprise approval only between brands": one CFO gate, above the limit or between brands. */
    it('needs the CFO strictly above the limit, and between brands whatever the amount', () => {
      const same = { sourceBrandId: 'A', targetBrandId: 'A' };
      expect(approvalsRequired({ ...same, amount: limit }, limit)).toEqual([]);
      expect(approvalsRequired({ ...same, amount: limit + 1 }, limit)).toEqual(['CFO']);
      expect(approvalsRequired({ amount: 1, sourceBrandId: 'A', targetBrandId: 'B' }, limit)).toEqual(['CFO']);
      expect(approvalsRequired({ amount: limit + 1, sourceBrandId: 'A', targetBrandId: 'B' }, limit)).toEqual(['CFO']);
    });

    it('applies an allocation inside the limit at once', () => {
      const made = make({});
      expect(made.status).toBe('Approved');
      expect(made.appliedOn).toBe(TODAY);
      expect(programBudgetPosition(scaling, [made]).current).toBe(scaling.budget + 1000);
    });

    it('holds an allocation above the limit: pending, unapplied, and the money set aside', () => {
      const made = make({ amount: String(limit + 1) });
      expect(made.status).toBe('In approval');
      expect(made.appliedOn).toBeUndefined();
      expect(programBudgetPosition(scaling, [made]).current).toBe(scaling.budget);
      const [balance] = poolBalances([release(scaling.brandId, limit * 2), made]);
      expect(balance).toMatchObject({ held: limit + 1, allocated: 0, available: limit * 2 - limit - 1 });
    });

    /* FIN-002 replaced "waits for enterprise approval": the CFO decides it. */
    it('SC-14: a move between brands waits for CFO approval even under the limit', () => {
      const made = make({ sourceBrandId: `${scaling.brandId}-other` });
      expect(made.status).toBe('In approval');
      expect(made.approvals).toEqual([{ gate: 'CFO', status: 'Pending' }]);
      expect(programBudgetPosition(scaling, [made]).allocatedIn).toBe(0);
    });

    it('applies to the test reserve for the chosen brand', () => {
      const made = make({ target: 'Test reserve', targetProgramId: '', reserveBrandId: scaling.brandId });
      expect(made.targetProgramId).toBeUndefined();
      expect(testReserveAllocated([made], scaling.brandId)).toBe(1000);
      expect(testReserveAllocated([made], 'other')).toBe(0);
    });

    it('cannot allocate more than the released money still free', () => {
      const entries = [release(scaling.brandId, 500)];
      expect(validateAllocationDraft(draft({ amount: '501' }), entries, loop.programs, loop.decisions).amount).toContain(fmtCurrency(500));
      expect(validateAllocationDraft(draft({ amount: '500' }), entries, loop.programs, loop.decisions).amount).toBeUndefined();
      const held = make({ amount: String(limit + 1) });
      const heldBack = [release(scaling.brandId, limit + 100), held];
      expect(validateAllocationDraft(draft({ amount: '100' }), heldBack, loop.programs, loop.decisions).amount).toBeDefined();
    });

    it('only a scaling program can take pool money', () => {
      const errors = validateAllocationDraft(draft({ targetProgramId: undecidedProgram.id }), seed.pool, loop.programs, loop.decisions);
      expect(errors.targetProgramId).toContain('Scale');
      expect(validateAllocationDraft(draft({ targetProgramId: '' }), seed.pool, loop.programs, loop.decisions).targetProgramId).toBeDefined();
      expect(validateAllocationDraft(draft({ target: 'Test reserve', reserveBrandId: '' }), seed.pool, loop.programs, loop.decisions).reserveBrandId).toBeDefined();
    });

    it('requires a source, an amount and a reason', () => {
      const errors = validateAllocationDraft(draft({ sourceBrandId: '', amount: '0', reason: ' ' }), seed.pool, loop.programs, loop.decisions);
      expect(errors.sourceBrandId && errors.amount && errors.reason).toBeTruthy();
    });

    it('maps CFO and enterprise approval to the Executive role, and no one else decides', () => {
      expect(CFO_ROLE).toBe('Executive');
      expect(ENTERPRISE_APPROVER_ROLE).toBe('Executive');
      expect(canDecideGate('Executive', 'CFO')).toBe(true);
      expect(canDecideGate('CMO', 'CFO')).toBe(false);
      expect(canDecideGate('CMO', 'Enterprise')).toBe(false);
      expect(canProposeAllocation('CMO')).toBe(true);
      expect(canProposeAllocation('Executive')).toBe(false);
      const result = decideGate(make({ amount: String(limit + 1) }), 'CFO', 'Approved', gateContext('CMO'));
      expect(result).toMatchObject({ ok: false });
    });

    /* FIN-002: new requests carry one gate, so this proves the rule on a two-gate row stored before it. */
    it('moves the money only when the last gate is approved', () => {
      const fresh = make({ amount: String(limit + 1), sourceBrandId: `${scaling.brandId}-other` });
      const made = { ...fresh, approvals: [...fresh.approvals, { gate: 'Enterprise' as const, status: 'Pending' as const }] };
      const first = decideGate(made, 'CFO', 'Approved', gateContext());
      if (first.ok === false) throw new Error(first.error);
      const partly = { ...made, ...first.patch };
      expect(partly.status).toBe('In approval');
      expect(programBudgetPosition(scaling, [partly]).allocatedIn).toBe(0);
      /* Report R20: the person who decided the CFO gate never decides the other one. */
      expect(decideGate(partly, 'Enterprise', 'Approved', gateContext())).toMatchObject({ ok: false, error: expect.stringMatching(/another person/) });
      const second = decideGate(partly, 'Enterprise', 'Approved', { ...gateContext(), actorId: 'EXEC-2' });
      if (second.ok === false) throw new Error(second.error);
      const done = { ...partly, ...second.patch };
      expect(done.status).toBe('Approved');
      expect(done.appliedOn).toBe(TODAY);
      expect(done.approvals.map((a) => a.decidedByStakeholderId)).toEqual(['EXEC', 'EXEC-2']);
      expect(programBudgetPosition(scaling, [done]).allocatedIn).toBe(limit + 1);
    });

    it('a rejection needs a reason, moves nothing and frees the money', () => {
      const made = make({ amount: String(limit + 1) });
      expect(decideGate(made, 'CFO', 'Rejected', gateContext())).toMatchObject({ ok: false });
      const result = decideGate(made, 'CFO', 'Rejected', gateContext(CFO_ROLE, 'Not this quarter.'));
      if (result.ok === false) throw new Error(result.error);
      const rejected = { ...made, ...result.patch };
      expect(rejected.status).toBe('Rejected');
      const [balance] = poolBalances([release(scaling.brandId, limit * 2), rejected]);
      expect(balance).toMatchObject({ held: 0, allocated: 0, available: limit * 2 });
    });

    it('will not decide a gate twice, or approve into a program that stopped scaling', () => {
      const made = make({ amount: String(limit + 1) });
      const result = decideGate(made, 'CFO', 'Approved', gateContext());
      if (result.ok === false) throw new Error(result.error);
      expect(decideGate({ ...made, ...result.patch }, 'CFO', 'Approved', gateContext())).toMatchObject({ ok: false });
      const stopped = decision({ id: 'DEC-950', programId: scaling.id, decision: 'Stop', decidedOn: TODAY });
      const stale = decideGate(made, 'CFO', 'Approved', { ...gateContext(), decisions: [...loop.decisions, stopped] });
      expect(stale).toMatchObject({ ok: false, error: expect.stringContaining('Scale') });
    });

    it('nets releases and approved allocations against the approved budget', () => {
      const entries: PoolEntry[] = [release(brand, 40), { ...make({}), status: 'Approved' }];
      const position = programBudgetPosition({ id: 'PRG-X', budget: 100 }, entries);
      expect(position).toEqual({ approved: 100, released: 40, allocatedIn: 0, current: 60 });
    });

    it('builds ledger ids per prefix, because the store would learn the wrong one', () => {
      expect(nextPoolId(seed.pool, 'REL')).toBe('REL-003');
    });

    /* FIN-004 and PROG-002: allocations and line moves share one MOV- sequence. */
    it('numbers a pool allocation in the one move ledger, after line moves and allocations', () => {
      expect(allocations(seed.pool).map((a) => a.id).sort()).toEqual(['MOV-004', 'MOV-005']);
      expect(nextMoveId([...seed.pool.map((e) => e.id), 'MOV-001', 'MOV-002', 'MOV-003'])).toBe('MOV-006');
      expect(nextMoveId(['REL-009', 'MOV-002'])).toBe('MOV-003');
      expect(nextMoveId([])).toBe('MOV-001');
    });

    it('turns a stop decision into a release from the program brand', () => {
      const made = releaseFromDecision({ ...decision({ id: 'DEC-7', programId: 'PRG-Y' }) }, { brandId: 'B' }, 500, 'REL-9');
      expect(made).toMatchObject({ kind: 'Release', sourceBrandId: 'B', programId: 'PRG-Y', decisionId: 'DEC-7', amount: 500 });
    });

    it('shows a central entry for the brand at either end', () => {
      const made = make({ sourceBrandId: 'FROM' });
      expect(poolEntryInScope(made, { brandId: 'FROM' }, loop.programs, [])).toBe(true);
      expect(poolEntryInScope(made, { brandId: scaling.brandId }, loop.programs, [])).toBe(true);
      expect(poolEntryInScope(made, { brandId: 'ELSE' }, loop.programs, [])).toBe(false);
      expect(poolTotals(poolBalances([release('A', 10), release('B', 5, 'REL-902')])).released).toBe(15);
    });
  });

  describe('FR-9.2.05 history', () => {
    it('is overdue only when past the date with no outcome', () => {
      expect(followUpState({ nextReviewDate: addDays(TODAY, -1) })).toBe('Overdue');
      expect(followUpState({ nextReviewDate: addDays(TODAY, -1), outcome: '  ' })).toBe('Overdue');
      expect(followUpState({ nextReviewDate: TODAY })).toBe('Awaiting review');
      expect(followUpState({ nextReviewDate: addDays(TODAY, -1), outcome: 'It worked.' })).toBe('Outcome recorded');
    });

    it('recording an outcome takes a decision off the overdue list', () => {
      const [late] = overdueDecisions(loop.decisions);
      expect(overdueDecisions([{ ...late, outcome: 'Done.' }])).toEqual([]);
    });

    it('needs something to record', () => {
      expect(validateOutcome(' ')).toBeDefined();
      expect(validateOutcome('It worked.')).toBeUndefined();
    });
  });

  it('finds the stop record by its decision', () => {
    const seeded = loop.stopRecords[0];
    expect(stopRecordFor({ id: seeded.decisionId }, loop.stopRecords)).toBe(seeded);
    expect(stopRecordFor({ id: 'none' }, loop.stopRecords)).toBeUndefined();
  });
});

describe('M9.2 through the mounted page', () => {
  const db = getPackDB('default');
  const loop = getLoopSeed('default');
  const seed = getProgramsSeed('default');
  const draftProgram = loop.programs.find((p) => p.status === 'Draft') as Program;
  const stoppedOpen = loop.programs.find((p) => p.status === 'Active' && missingStopRecord(p, loop.decisions, loop.stopRecords)) as Program;
  const undecided = undecidedTests(loop.tests)[0];
  const undecidedProgram = loop.programs.find((p) => p.id === undecided.programId) as Program;
  const pending = allocations(seed.pool).find((a) => a.status === 'In approval') as PoolAllocation;
  const scaling = loop.programs.find((p) => p.id === pending.targetProgramId) as Program;
  const [overdue] = overdueDecisions(loop.decisions);

  const view = {} as {
    programs: Program[];
    decisions: ProgramDecision[];
    tests: LoopTest[];
    pool: PoolEntry[];
    readings: CriterionReading[];
    stops: Collection<StopRecord>;
    search: string;
  };

  function Probe() {
    view.programs = useCollection<Program>(LOOP_COLLECTIONS.programs, loop.programs).records;
    view.decisions = useCollection<ProgramDecision>(LOOP_COLLECTIONS.decisions, loop.decisions).records;
    view.tests = useCollection<LoopTest>(LOOP_COLLECTIONS.tests, loop.tests).records;
    view.pool = useCollection<PoolEntry>(POOL_COLLECTION, seed.pool).records;
    view.readings = useCollection<CriterionReading>(READINGS_COLLECTION, seed.readings).records;
    view.stops = useCollection<StopRecord>(LOOP_COLLECTIONS.stopRecords, loop.stopRecords);
    view.search = useLocation().search;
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
        h(
          RoleProvider,
          null,
          h(
            ScopeProvider,
            null,
            h(
              DataProvider,
              null,
              h(TooltipProvider, null, h(ScopeTo, { scope, children: h(ProgramsPage) }), h(Probe)),
            ),
          ),
        ),
      ) as never,
    );
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const dialog = () => screen.getByRole('dialog');
  const program = (id: string) => view.programs.find((p) => p.id === id) as Program;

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

  describe('FR-9.2.01 register', () => {
    it('shows the seeded draft as blocked, and Activate does nothing', () => {
      mount('/programs');
      expect(within(row('register', draftProgram.id)).getByText(/Cannot activate/)).toBeInTheDocument();
      click(draftProgram.name);
      const blockers = within(dialog()).getByTestId('program-blockers');
      expect(blockers).toHaveTextContent('Add at least one success criterion.');
      expect(blockers).toHaveTextContent('Set a review date.');
      const activate = within(dialog()).getByRole('button', { name: 'Activate' });
      expect(activate).toBeDisabled();
      fireEvent.click(activate);
      expect(program(draftProgram.id).status).toBe('Draft');
    });

    it('activates once a criterion and a review date are saved', () => {
      mount('/programs');
      click(draftProgram.name);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit' }));
      click('Add measure');
      click('Save program');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('to fix before saving');
      expect(program(draftProgram.id).criteria).toHaveLength(0);

      const kpi = kpisForBrand(draftProgram.brandId, getEnterpriseDB('default'))[0];
      pick('Measure 1', kpi.name);
      type('Target 1', '10');
      click('Save program');
      click(draftProgram.name);
      expect(within(dialog()).getByTestId('program-blockers')).toHaveTextContent('Set a review date.');
      expect(within(dialog()).getByRole('button', { name: 'Activate' })).toBeDisabled();

      fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit' }));
      type('Review date', '2026-09-30');
      click('Save program');
      click(draftProgram.name);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Activate' }));
      /* Report R34: the CMO's activation is a confirmed decision. */
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Activate' }));
      expect(program(draftProgram.id).status).toBe('Active');
    });

    it('stops an active program being saved without its criteria', () => {
      mount('/programs');
      click(undecidedProgram.name);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit' }));
      click('Remove measure 2');
      click('Remove measure 1');
      click('Save program');
      expect(within(dialog()).getAllByText('An active program needs at least one criterion.').length).toBeGreaterThan(0);
      expect(program(undecidedProgram.id).criteria).toHaveLength(undecidedProgram.criteria.length);
    });

    it('adds a program as a draft and keeps a failed save on screen', () => {
      mount('/programs');
      click('New program');
      type('Name', 'Autumn play');
      click('Save program');
      expect(screen.getByLabelText('Name')).toHaveValue('Autumn play');
      pick('Brand', db.brands[0].name);
      pick('Business unit', db.businessUnits[0].name);
      /* The field names its currency (report N2 on /programs); the default pack is in dollars. */
      type(amountFieldLabel('Approved budget'), '5000');
      click('Save program');
      const added = view.programs.find((p) => p.name === 'Autumn play');
      expect(added).toMatchObject({ status: 'Draft', budget: 5000, brandId: db.brands[0].id });
      expect(added?.id).toMatch(/^PRG-\d{3}$/);
    });

    it('keeps an earlier result in the trend when a new one is saved', () => {
      mount('/programs');
      click(undecidedProgram.name);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Edit' }));
      type('Actual 1', '7');
      type('Source date 1', '2026-08-13');
      click('Save program');
      const [first] = undecidedProgram.criteria;
      expect(view.readings.find((r) => r.id === `RDG-${first.id}-${first.sourceDate}`)).toMatchObject({ value: first.actual, simulated: false });
      expect(program(undecidedProgram.id).criteria[0]).toMatchObject({ actual: 7, sourceDate: '2026-08-13' });
    });

    it('lets the CFO view a program but not change it', () => {
      mount('/programs', 'Executive');
      expect(screen.queryByRole('button', { name: 'Record decision' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'New program' })).toBeNull();
      click(draftProgram.name);
      expect(within(dialog()).queryByRole('button', { name: 'Edit' })).toBeNull();
      expect(within(dialog()).getByText(/You can view this program/)).toBeInTheDocument();
    });

    it('offers the decision form to the chair only', () => {
      mount('/programs?tab=agenda', 'Executive');
      expect(within(screen.getByTestId('agenda-tests')).queryByRole('button', { name: 'Record decision' })).toBeNull();
      cleanup();
      mount('/programs', 'Executive');
      click(undecidedProgram.name);
      expect(within(dialog()).queryByRole('button', { name: 'Record decision' })).toBeNull();
      expect(within(dialog()).getByRole('button', { name: 'Open review pack' })).toBeInTheDocument();
    });

    it('shows the approved budget beside a budget the ledger has changed', () => {
      mount('/programs');
      expect(row('register', stoppedOpen.id)).toHaveTextContent(`Approved ${fmtCurrency(stoppedOpen.budget)}`);
      expect(row('register', scaling.id)).not.toHaveTextContent('Approved');
    });

    it('shows the active scope and lists only that brand, in the export too', () => {
      const brand = db.brands.find((b) => b.id === scaling.brandId);
      mount('/programs', 'CMO', { brandId: scaling.brandId });
      expect(screen.getByText(new RegExp(`Scope: ${brand?.name}`))).toBeInTheDocument();
      const expected = loop.programs.filter((p) => p.brandId === scaling.brandId);
      expect(screen.getAllByTestId('register-row')).toHaveLength(expected.length);
      click('Export CSV');
      expect(exportCsv.mock.calls[0][1].map((r: Record<string, unknown>) => r.Program).sort()).toEqual(expected.map((p) => p.name).sort());
    });

    it('explains an empty scope with one action', () => {
      const empty = db.brands.find((b) => !loop.programs.some((p) => p.brandId === b.id));
      mount('/programs', 'CMO', { brandId: empty?.id });
      expect(screen.getByText('No programs in this scope')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'New program' })).toBeInTheDocument();
    });

    it('sorts on a column header', () => {
      mount('/programs');
      click('Budget');
      const ids = screen.getAllByTestId('register-row').map((r) => r.getAttribute('data-row-id'));
      const current = (id: string | null) => programBudgetPosition(program(id ?? ''), view.pool).current;
      expect(ids.map(current)).toEqual(ids.map(current).sort((a, b) => a - b));
    });
  });

  describe('closing a program', () => {
    it('FR-9.3.03: blocks the close and links to M9.3, until the stop record exists', () => {
      mount('/programs');
      const link = within(row('register', stoppedOpen.id)).getByRole('link', { name: 'Create the stop record' });
      expect(link).toHaveAttribute('href', stopRecordPath(stoppedOpen.id));

      click(stoppedOpen.name);
      const close = within(dialog()).getByRole('button', { name: 'Close program' });
      expect(close).toBeDisabled();
      fireEvent.click(close);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(program(stoppedOpen.id).status).toBe('Active');

      /* What M9.3 does, read live. */
      const decisionId = latestDecision(stoppedOpen.id, view.decisions)?.id ?? '';
      act(() => {
        view.stops.createIn({
          programId: stoppedOpen.id, decisionId, reason: 'r', evidence: 'e', decisionOwnerStakeholderId: 'S',
          budgetReleased: 1, recordedOn: TODAY,
        }, 'STP-');
      });
      expect(within(dialog()).queryByTestId('program-blockers')).toBeNull();
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Close program' }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Confirm close' }));
      expect(program(stoppedOpen.id).status).toBe('Closed');
    });

    it('asks before closing, and keeping it open changes nothing', () => {
      mount('/programs');
      click(scaling.name);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Close program' }));
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep it open' }));
      expect(program(scaling.id).status).toBe('Active');
    });
  });

  describe('review agenda', () => {
    it('lists all three queues, reading the tests live', () => {
      mount('/programs?tab=agenda');
      expect(screen.getByTestId('agenda-reviews')).toHaveTextContent(undecidedProgram.name);
      expect(screen.getByTestId('agenda-tests')).toHaveTextContent(undecided.name);
      expect(screen.getByTestId('agenda-overdue')).toHaveTextContent(overdue.id);
    });

    it('the agenda button opens the form on that test', () => {
      mount('/programs?tab=agenda');
      fireEvent.click(within(screen.getByTestId('agenda-tests')).getByRole('button', { name: 'Record decision' }));
      expect(within(dialog()).getByLabelText('Evidence link')).toHaveValue(testEvidencePath(undecided.id));
    });
  });

  describe('FR-9.2.02 review pack', () => {
    it('lists a source date for every figure in the pack', () => {
      mount(`/programs?tab=pack&program=${undecidedProgram.id}`);
      const built = buildReviewPack({
        program: undecidedProgram, tests: loop.tests, decisions: loop.decisions, entries: seed.pool,
        readings: seed.readings, seed, edb: getEnterpriseDB('default'),
        /* PROG-005: a measure reads its audience and market, as the page builds it. */
        personaName: (id) => measureQualifier(id, undecidedProgram, db),
      });
      const rows = screen.getAllByTestId('pack-sources-row');
      expect(rows).toHaveLength(built.figures.length);
      built.figures.forEach((figure, index) => {
        expect(rows[index]).toHaveTextContent(figure.label);
        expect(rows[index]).toHaveTextContent(fmtDateShort(figure.sourceDate));
      });
    });

    it('shows criteria, results, confidence labels and the trend, and prints', () => {
      const print = vi.fn();
      vi.stubGlobal('print', print);
      mount(`/programs?tab=pack&program=${undecidedProgram.id}`);
      const pack = screen.getByTestId('review-pack');
      expect(within(pack).getByText('Criteria and actual results')).toBeInTheDocument();
      expect(within(pack).getAllByText('Tested').length).toBeGreaterThan(0);
      expect(within(pack).getByText('Earlier readings are estimates')).toBeInTheDocument();
      expect(pack.querySelectorAll('.recharts-line').length).toBe(undecidedProgram.criteria.length);
      click('Print or save as PDF');
      expect(print).toHaveBeenCalledTimes(1);
    });

    it('has nothing to print for a program with no criteria', () => {
      mount(`/programs?tab=pack&program=${draftProgram.id}`);
      expect(screen.getByText('This program has no criteria yet')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled();
    });
  });

  describe('FR-9.2.03 decision form', () => {
    it('opens from /programs?test=<id> on that test program', () => {
      mount(`/programs?test=${undecided.id}`);
      expect(within(dialog()).getByRole('combobox', { name: 'Program' })).toHaveTextContent(undecidedProgram.name);
      expect(within(dialog()).getByRole('combobox', { name: 'Linked test' })).toHaveTextContent(undecided.id);
    });

    it('blocks a fix without a test window and keeps what was typed', () => {
      mount(`/programs?test=${undecided.id}`);
      const before = view.decisions.length;
      fireEvent.click(within(dialog()).getByRole('radio', { name: 'Fix' }));
      type('Reason', 'Behind on one measure.');
      click('Save decision');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('2 items to fix before saving');
      expect(within(dialog()).getAllByText('A fix needs a test window start date.').length).toBe(2);
      expect(view.decisions).toHaveLength(before);
      expect(view.tests.find((t) => t.id === undecided.id)?.decisionId).toBeUndefined();
      expect(screen.getByLabelText('Reason')).toHaveValue('Behind on one measure.');
    });

    it('records the decision, writes decisionId onto the test, and clears the agenda', () => {
      mount(`/programs?test=${undecided.id}`);
      fireEvent.click(within(dialog()).getByRole('radio', { name: 'Fix' }));
      type('Reason', 'Behind on one measure.');
      type('Test window start', '2026-08-20');
      type('Test window end', '2026-09-20');
      type('Next review date', '2026-10-01');
      click('Save decision');

      const saved = view.decisions.find((d) => d.testId === undecided.id) as ProgramDecision;
      expect(saved).toMatchObject({
        decision: 'Fix',
        programId: undecidedProgram.id,
        decidedOn: TODAY,
        evidenceLink: testEvidencePath(undecided.id),
        testWindow: { startDate: '2026-08-20', endDate: '2026-09-20' },
        ownerStakeholderId: db.stakeholders.find((s) => s.role === 'CMO')?.id,
      });
      expect(saved.id).toBe('DEC-005');
      expect(view.tests.find((t) => t.id === undecided.id)?.decisionId).toBe(saved.id);
      expect(program(undecidedProgram.id).reviewDate).toBe('2026-10-01');
      expect(view.search).not.toContain('test=');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('takes the decided test off the agenda', () => {
      mount('/programs?tab=agenda');
      fireEvent.click(within(screen.getByTestId('agenda-tests')).getByRole('button', { name: 'Record decision' }));
      fireEvent.click(within(dialog()).getByRole('radio', { name: 'Scale' }));
      type('Reason', 'It beat the target.');
      click('Save decision');
      expect(screen.getByTestId('agenda-tests')).toHaveTextContent('Every completed test has a decision');
      expect(screen.getByTestId('agenda-reviews')).not.toHaveTextContent(undecidedProgram.name);
    });

    it('requires the reason and evidence through the page', () => {
      mount('/programs');
      click('Record decision');
      pick('Program', scaling.name);
      fireEvent.click(within(dialog()).getByRole('radio', { name: 'Scale' }));
      click('Save decision');
      expect(within(dialog()).getByText('Give the reason for this decision.', { selector: 'p' })).toBeInTheDocument();
      expect(within(dialog()).getByText('Link the evidence.', { selector: 'p' })).toBeInTheDocument();
      expect(view.decisions).toHaveLength(loop.decisions.length);
    });

    it('a stop releases budget into the pool and then blocks the close', () => {
      mount(`/programs?test=${undecided.id}`);
      fireEvent.click(within(dialog()).getByRole('radio', { name: 'Stop' }));
      expect(screen.getByLabelText('Budget to release to the central pool')).toHaveValue(String(unspentBudget(undecidedProgram, db)));
      type('Reason', 'No longer worth it.');
      type('Budget to release to the central pool', '100000');
      click('Save decision');
      const saved = view.decisions.find((d) => d.testId === undecided.id) as ProgramDecision;
      expect(view.pool.find((e) => e.id === 'REL-003')).toMatchObject({
        kind: 'Release', amount: 100000, decisionId: saved.id, sourceBrandId: undecidedProgram.brandId,
      });
      expect(programBudgetPosition(program(undecidedProgram.id), view.pool).current).toBe(undecidedProgram.budget - 100000);
      expect(within(row('register', undecidedProgram.id)).getByRole('link', { name: 'Create the stop record' })).toBeInTheDocument();
    });

    it('a role other than the chair sees the form but cannot save it', () => {
      mount(`/programs?test=${undecided.id}`, 'Campaign Manager');
      expect(within(dialog()).getByText(/only the CMO can record/)).toBeInTheDocument();
      expect(within(dialog()).getByRole('button', { name: 'Save decision' })).toBeDisabled();
    });

    it('says so when the linked test already has a decision, and links nothing', () => {
      const decided = loop.tests.find((t) => t.decisionId) as LoopTest;
      mount(`/programs?test=${decided.id}`);
      expect(within(dialog()).getByText(new RegExp(`already has decision ${decided.decisionId}`))).toBeInTheDocument();
      expect(within(dialog()).getByRole('combobox', { name: 'Linked test' })).toHaveTextContent('No linked test');
    });

    it('says so when the linked test does not exist', () => {
      mount('/programs?test=EXP-999');
      expect(within(dialog()).getByText(/EXP-999 was not found/)).toBeInTheDocument();
    });
  });

  describe('FR-9.2.04 reallocation', () => {
    /* The seeded request already holds most of the first release, so a second
       request above the limit draws on the other one. */
    const fullRelease = releases(seed.pool).find((r) => r.sourceBrandId !== pending.sourceBrandId) as PoolRelease;
    const openForm = (sourceBrandId = pending.sourceBrandId) => {
      click('New allocation');
      pick('Draw on', new RegExp(`^${db.brands.find((b) => b.id === sourceBrandId)?.name}`));
      pick('Scaling program', new RegExp(`^${scaling.name}`));
    };

    it('an allocation above the limit saves only as a request, and moves nothing', () => {
      mount('/programs?tab=reallocation');
      openForm(fullRelease.sourceBrandId);
      type('Amount', String(seed.approvalLimit + 1));
      type('Reason', 'Scale it.');
      expect(screen.getByTestId('allocation-gates')).toHaveTextContent('CFO approval (above the limit, or between brands)');
      click('Send for approval');
      const saved = allocations(view.pool).find((a) => a.id === 'MOV-006') as PoolAllocation;
      expect(saved.status).toBe('In approval');
      expect(saved.appliedOn).toBeUndefined();
      expect(programBudgetPosition(program(scaling.id), view.pool).allocatedIn).toBe(0);
      expect(row('allocations', saved.id)).toHaveTextContent('Waiting on CFO');
    });

    /* FIN-002 replaced "still waits for enterprise approval": it waits for the CFO. */
    it('SC-14: a small move between brands still waits for CFO approval', () => {
      expect(pending.sourceBrandId).not.toBe(scaling.brandId);
      mount('/programs?tab=reallocation');
      openForm();
      type('Amount', '1000');
      type('Reason', 'Scale it.');
      expect(screen.getByTestId('allocation-gates')).toHaveTextContent('Needs CFO approval (above the limit, or between brands)');
      click('Send for approval');
      const saved = allocations(view.pool).find((a) => a.id === 'MOV-006') as PoolAllocation;
      expect(saved.approvals).toEqual([{ gate: 'CFO', status: 'Pending' }]);
      expect(programBudgetPosition(program(scaling.id), view.pool).allocatedIn).toBe(0);
    });

    it('an allocation inside the limit and the brand applies at once', () => {
      mount('/programs?tab=reallocation');
      click('New allocation');
      pick('Draw on', new RegExp(`^${db.brands.find((b) => b.id === pending.sourceBrandId)?.name}`));
      pick('Allocate to', 'The test reserve');
      pick('Reserve brand', db.brands.find((b) => b.id === pending.sourceBrandId)?.name ?? '');
      type('Amount', '1000');
      type('Reason', 'Fund the next test.');
      click('Save allocation');
      expect(allocations(view.pool).find((a) => a.id === 'MOV-006')).toMatchObject({ status: 'Approved', target: 'Test reserve', appliedOn: TODAY });
    });

    it('blocks an allocation of more than is available and keeps the entry', () => {
      mount('/programs?tab=reallocation');
      openForm();
      type('Amount', '99999999');
      type('Reason', 'Scale it.');
      click('Send for approval');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('is available');
      expect(screen.getByLabelText('Amount')).toHaveValue('99999999');
      expect(allocations(view.pool)).toHaveLength(allocations(seed.pool).length);
    });

    it('the CMO cannot decide the pending allocation', () => {
      mount('/programs?tab=reallocation');
      expect(within(row('allocations', pending.id)).queryByRole('button', { name: /Approve .* as CFO/ })).toBeNull();
      expect(row('allocations', pending.id)).toHaveTextContent('Waiting on CFO');
    });

    /* FIN-002 replaced "decides each gate": a move between brands above the limit has the one CFO gate. */
    it('the Executive decides the CFO gate, and the budget moves on it', () => {
      mount('/programs?tab=reallocation', 'Executive');
      expect(screen.getByRole('tab', { name: /1 to decide/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New allocation' })).toBeNull();
      expect(pending.approvals).toEqual([{ gate: 'CFO', status: 'Pending' }]);
      expect(programBudgetPosition(program(scaling.id), view.pool).allocatedIn).toBe(0);
      fireEvent.click(within(row('allocations', pending.id)).getByRole('button', { name: `Approve ${pending.id} as CFO` }));
      click('Approve as CFO');
      expect(allocations(view.pool).find((a) => a.id === pending.id)).toMatchObject({ status: 'Approved', appliedOn: TODAY });
      expect(programBudgetPosition(program(scaling.id), view.pool).allocatedIn).toBe(pending.amount);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(row('allocations', pending.id)).toHaveTextContent('Applied');
    });

    it('a rejection needs a note, and the money returns to the pool', () => {
      mount('/programs?tab=reallocation', 'Executive');
      fireEvent.click(within(row('allocations', pending.id)).getByRole('button', { name: `Reject ${pending.id} as CFO` }));
      click('Reject');
      expect(within(dialog()).getByText(/Give a reason/)).toBeInTheDocument();
      expect(allocations(view.pool).find((a) => a.id === pending.id)?.status).toBe('In approval');
      type('Reason (required)', 'Not this quarter.');
      click('Reject');
      expect(allocations(view.pool).find((a) => a.id === pending.id)?.status).toBe('Rejected');
      expect(poolBalances(view.pool).find((b) => b.brandId === pending.sourceBrandId)?.held).toBe(0);
    });

    it('survives a reload, so the request made as the CMO reaches the Executive', () => {
      const first = mount('/programs?tab=reallocation');
      openForm(fullRelease.sourceBrandId);
      type('Amount', String(seed.approvalLimit + 1));
      type('Reason', 'Scale it.');
      click('Send for approval');
      first.unmount();
      mount('/programs?tab=reallocation', 'Executive');
      expect(within(row('allocations', 'MOV-006')).getByRole('button', { name: 'Approve MOV-006 as CFO' })).toBeInTheDocument();
    });
  });

  describe('FR-9.2.05 decision history', () => {
    it('lists every decision with date, owner, reason and outcome', () => {
      mount('/programs?tab=history');
      expect(screen.getAllByTestId('history-row')).toHaveLength(loop.decisions.length);
      const stopped = loop.decisions.find((d) => d.outcome) as ProgramDecision;
      const line = row('history', stopped.id);
      expect(line).toHaveTextContent(fmtDateShort(stopped.decidedOn));
      expect(line).toHaveTextContent(db.stakeholders.find((s) => s.id === stopped.ownerStakeholderId)?.name ?? '');
      expect(line).toHaveTextContent(stopped.reason);
      expect(line).toHaveTextContent(stopped.outcome ?? '');
      expect(line).toHaveTextContent('Outcome recorded');
    });

    it('shows the unfollowed decision as overdue in amber, and an outcome clears it', () => {
      mount('/programs?tab=history');
      const badge = within(row('history', overdue.id)).getByText('Overdue');
      expect(badge.className).toContain('text-warning');
      expect(screen.getByRole('tab', { name: /1 overdue/ })).toBeInTheDocument();

      fireEvent.click(within(row('history', overdue.id)).getByRole('button', { name: 'Record outcome' }));
      click('Save outcome');
      expect(within(dialog()).getByText('Say what happened at the review.')).toBeInTheDocument();
      expect(view.decisions.find((d) => d.id === overdue.id)?.outcome).toBeUndefined();

      type('Outcome at the review', 'The fix landed.');
      click('Save outcome');
      expect(view.decisions.find((d) => d.id === overdue.id)?.outcome).toBe('The fix landed.');
      expect(row('history', overdue.id)).toHaveTextContent('Outcome recorded');
      expect(within(row('history', overdue.id)).queryByText('Overdue')).toBeNull();
      expect(screen.queryByRole('tab', { name: /overdue/ })).toBeNull();
      expect(within(row('history', overdue.id)).queryByRole('button', { name: 'Record outcome' })).toBeNull();
    });
  });
});
