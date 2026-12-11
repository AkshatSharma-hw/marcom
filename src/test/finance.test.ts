/**
 * X8 Finance and Budget Governance, with SC-14: each FR's acceptance check, proved on
 * every pack, then again through the mounted page where the check is a block.
 */

import { usdPerUnit } from '@/lib/money';
import { cloneElement, createElement as h, useEffect, type ReactElement, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { fmtMoney } from '@/data/enterprise/accounts';
import { getAdtechSeed } from '@/data/enterprise/adtech';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { getChannelsSeed } from '@/data/enterprise/channels';
import {
  BRAND_APPROVER_ROLE,
  BUDGET_OWNER_ROLE,
  CFO_APPROVER_ROLE,
  EMPTY_MOVE_DRAFT,
  EMPTY_RESERVE_DRAFT,
  FINANCE_COLLECTIONS,
  FINANCE_MODELLER_ROLE,
  NO_TEST_ERROR,
  PIPELINE_COVERAGE,
  PROPOSER_ROLE,
  actualOf,
  allocationOf,
  allocationPatches,
  amountHint,
  approvalBlockers,
  approveLine,
  assertFinanceLinks,
  basisSummary,
  brandPosition,
  brandRevenue,
  budgetBasis,
  budgetLineInScope,
  canApproveBudgetLine,
  canDecideTotal,
  canEditBudgetLine,
  canEditForecast,
  canEditRules,
  canPostReserveSpend,
  canProposeMove,
  canProposeTotal,
  canRunReconciliation,
  canSetAllocations,
  categoryTotals,
  channelReserve,
  decideMoveGate,
  decideTotalChange,
  defaultForecastRow,
  draftFromLine,
  draftFromRule,
  emptyLineDraft,
  emptyRuleDraft,
  financeTiles,
  fiscalMonths,
  fmtAmount,
  forecastBalances,
  forecastLine,
  forecastPatch,
  forecastTotal,
  getFinanceSeed,
  hasErrors,
  heldAmount,
  holdsSpend,
  invoiceRows,
  lineAvailable,
  lineBudget,
  lineFlags,
  lineFromDraft,
  linkReserveTest,
  liveLines,
  mediaDelivered,
  movableLines,
  moveFromDraft,
  moveInScope,
  moveVerdict,
  nextFinanceId,
  openMonths,
  planningRevenue,
  productRollup,
  reconciliationMonths,
  reconciliationRun,
  repeatError,
  repeatedLine,
  reservePosition,
  reserveSpendFromDraft,
  reserveTestOptions,
  reserveTotals,
  ruleForMove,
  ruleFromDraft,
  ruleIsOpen,
  sapOf,
  seededCategory,
  seesEnterpriseFigures,
  spendRow,
  spentOf,
  standingPct,
  testAllowance,
  totalBenchmark,
  totalChangeFromDraft,
  totalFromPct,
  totalImpact,
  unapprovedSpendFlag,
  unassignedPool,
  UNAPPROVED_FORECAST_ERROR,
  validateAllocationDraft,
  validateForecastDraft,
  validateLineDraft,
  validateReserveSpend,
  validateRuleDraft,
  validateTotalDraft,
  type BrandAllocation,
  type BudgetLine,
  type BudgetMove,
  type FinanceSeed,
  type ForecastRow,
  type LineDraft,
  type MoveContext,
  type MoveDraft,
  type ReallocationRule,
  type ReconciliationRun,
  type ReserveInput,
  type ReserveSpend,
  type SpendSources,
  type TotalChange,
} from '@/data/enterprise/finance';
import { getLoopSeed, type LoopTest } from '@/data/enterprise/loop';
import { closedPeriods, getPlanningSeed, type PlanLine } from '@/data/enterprise/planning';
import { approvalsRequired, getProgramsSeed, testReserveAllocated } from '@/data/enterprise/programs';
import { currencyOf } from '@/data/enterprise/scorecard';
import { MARKETING_SHARE_OF_REVENUE } from '@/data/enterprise/strategy';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { DEMO_PACK_ENV_VAR, type DemoPackId } from '@/lib/demoPack';
import FinancePage from '@/pages/FinancePage';
import { useCollection } from '@/store/DataStore';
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
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

function sourcesFor(pack: DemoPackId, seed: FinanceSeed, reserveSpends: readonly ReserveSpend[] = seed.reserveSpends): SpendSources {
  const edb = getEnterpriseDB(pack);
  const planning = getPlanningSeed(pack);
  const adtech = getAdtechSeed(pack);
  return {
    planLines: planning.planLines,
    commitments: planning.commitments,
    extract: planning.sapExtract,
    mediaLines: adtech.lines,
    dailyFacts: adtech.dailyFacts,
    invoices: adtech.invoices,
    reserveSpends,
    tolerancePct: planning.settings[0].tolerancePct,
    currencyOf: (brandId) => currencyOf([brandId], edb),
  };
}

function reserveInputFor(pack: DemoPackId, seed: FinanceSeed, moves: readonly BudgetMove[] = seed.moves): ReserveInput {
  const edb = getEnterpriseDB(pack);
  return {
    lines: seed.lines,
    moves,
    tests: getLoopSeed(pack).tests,
    spends: seed.reserveSpends,
    pool: getProgramsSeed(pack).pool,
    directionOf: (kpiId) => edb.kpiDefinitions.find((k) => k.id === kpiId)?.direction ?? 'up',
  };
}

const pendingCfo = (seed: FinanceSeed): BudgetMove =>
  seed.moves.find((m) => m.status === 'In approval' && m.sourceBrandId === m.targetBrandId && m.approvals.some((a) => a.gate === 'CFO')) as BudgetMove;
const pendingEnterprise = (seed: FinanceSeed): BudgetMove =>
  seed.moves.find((m) => m.status === 'In approval' && m.sourceBrandId !== m.targetBrandId) as BudgetMove;

describe.each(PACKS)('X8 seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const planning = getPlanningSeed(pack);
  const loop = getLoopSeed(pack);
  const programs = getProgramsSeed(pack);
  const seed = getFinanceSeed(pack);
  const sources = sourcesFor(pack, seed);
  const lines = liveLines(seed.lines, planning.planLines);
  const revenue = planningRevenue(edb.cascadeNodes);
  const pct = standingPct(seed.totalChanges);
  const total = totalFromPct(revenue, pct);

  it('is memoised and rebuilds identically from scratch', async () => {
    expect(getFinanceSeed(pack)).toBe(seed);
    vi.resetModules();
    const fresh = await import('@/data/enterprise/finance');
    expect(fresh.getFinanceSeed(pack)).not.toBe(seed);
    expect(JSON.stringify(fresh.getFinanceSeed(pack))).toBe(JSON.stringify(seed));
  });

  it('links every record to something real', () => {
    expect(assertFinanceLinks(seed, db, edb, planning.planLines, loop.tests)).toEqual([]);
  });

  it('FR-X8.01: sets every line by brand, unit, channel and category, reading the plan and the split', () => {
    expect(lines.filter((l) => l.source === 'Plan')).toHaveLength(planning.planLines.length);
    for (const line of lines) {
      expect(line.brandId, line.id).toBeTruthy();
      expect(line.businessUnitId, line.id).toBeTruthy();
      if (line.category !== 'Reserve') expect(line.channelId, line.id).toBeTruthy();
    }
    const held = categoryTotals(lines, seed.moves);
    for (const category of ['Brand', 'Performance', 'Reserve'] as const) expect(held[category], category).toBeGreaterThan(0);
  });

  it('FR-X8.01: seeds exactly one line with no category, and it cannot be approved', () => {
    const blank = lines.filter((l) => l.category === '');
    expect(blank).toHaveLength(1);
    expect(blank[0].status).toBe('Draft');
    const position = brandPosition(blank[0].brandId, seed.allocations, lines, seed.moves);
    expect(approvalBlockers(blank[0], position, seed.moves)[0]).toContain('a budget line without one cannot be approved');
    const other = lines.find((l) => l.status === 'Draft' && l.category !== '') as BudgetLine;
    expect(approvalBlockers(other, brandPosition(other.brandId, seed.allocations, lines, seed.moves), seed.moves)).toEqual([]);
  });

  it('scenario coverage: a B2B line is pipeline-based, a B2C line revenue share or promotion', () => {
    for (const line of lines) {
      const model = businessModelOf(line.brandId, edb);
      if (model === 'B2B') expect(line.basis, line.id).toBe('Pipeline');
      if (model === 'B2C') expect(['Revenue share', 'Promotion'], line.id).toContain(line.basis);
    }
  });

  it('FR-X8.02: sets the total from planning revenue at or above the benchmark share', () => {
    const benchmark = totalBenchmark(db.benchmarks, revenue);
    expect(revenue).toBe(edb.cascadeNodes.find((n) => n.parentId === null)?.target);
    expect(benchmark.pct).toBeCloseTo(MARKETING_SHARE_OF_REVENUE * 100);
    expect(benchmark.external).toBe(false);
    /* FIN-015: the planning model's own share is not claimed as a benchmark. */
    expect(benchmark.sourceLabel).toBe('No external benchmark held');
    expect(pct).toBeGreaterThanOrEqual(benchmark.pct);
    expect(pct).toBeLessThanOrEqual(benchmark.pct + 0.5);
  });

  it('SC-14: allocates to brands within the total, and every line fits its allocation', () => {
    expect(seed.allocations.map((a) => a.brandId).sort()).toEqual(db.brands.map((b) => b.id).sort());
    expect(unassignedPool(total, seed.allocations)).toBeGreaterThanOrEqual(0);
    for (const brand of db.brands) {
      const position = brandPosition(brand.id, seed.allocations, lines, seed.moves);
      expect(position.headroom, brand.id).toBeGreaterThanOrEqual(position.draft);
    }
  });

  it('FR-X8.03: the forecast total equals the sum of its lines, and each approved line lands on M1.2’s forecast', () => {
    const rows = lines.map((l) => forecastLine(l, seed.forecast.find((r) => r.lineId === l.id), seed.moves, sources));
    const totalRow = forecastTotal(rows);
    expect(totalRow.outlook).toBe(sum(rows.map((r) => r.outlook)));
    expect(totalRow.budget).toBe(sum(rows.map((r) => r.budget)));
    expect(forecastBalances(totalRow, rows)).toBe(true);
    for (const row of rows) {
      const plan = planning.planLines.find((p) => p.id === row.line.planLineId);
      /* FIN-009: a draft holds no forecast, so it reads nothing until it is approved. */
      if (row.line.status === 'Draft') expect(row.outlook, row.id).toBe(0);
      else if (plan) expect(row.outlook, row.id).toBe(plan.forecast);
    }
  });

  it('FR-X8.03: every closed month with spend carries a forecast, an actual and a variance', () => {
    const period = closedPeriods()[closedPeriods().length - 1];
    const spent = lines.filter((l) => actualOf(l, period, sources) > 0);
    expect(spent.length).toBeGreaterThan(0);
    for (const line of spent) {
      const cell = forecastLine(line, seed.forecast.find((r) => r.lineId === line.id), seed.moves, sources).cells.find((c) => c.period === period);
      expect(cell?.forecast, line.id).toBeGreaterThan(0);
      expect(cell?.variance, line.id).toBe((cell?.actual ?? 0) - (cell?.forecast ?? 0));
    }
  });

  it('FR-X8.04: seeds a move above the limit that waits on the CFO', () => {
    const move = pendingCfo(seed);
    const rule = seed.rules.find((r) => r.id === move.ruleId) as ReallocationRule;
    expect(move.amount).toBeGreaterThan(rule.limit);
    expect(rule.limit).toBe(programs.approvalLimit);
    expect(move.approvals).toEqual([{ gate: 'CFO', status: 'Pending' }]);
    expect(move.appliedOn).toBeUndefined();
  });

  /* FIN-002 replaced "waits on the enterprise approver": a move between brands waits on the CFO, under the limit too. */
  it('SC-14: seeds a move between two brands, under the limit, that waits on the CFO', () => {
    const move = pendingEnterprise(seed);
    expect(move.sourceBrandId).not.toBe(move.targetBrandId);
    expect(move.amount).toBeLessThanOrEqual((seed.rules.find((r) => r.id === move.ruleId) as ReallocationRule).limit);
    expect(move.approvals).toEqual([{ gate: 'CFO', status: 'Pending' }]);
  });

  it('seeds every move inside its rule, and an applied one within the limit', () => {
    const applied = seed.moves.filter((m) => m.status === 'Applied');
    expect(applied).toHaveLength(1);
    for (const move of seed.moves) {
      const rule = seed.rules.find((r) => r.id === move.ruleId) as ReallocationRule;
      const source = lines.find((l) => l.id === move.sourceLineId) as BudgetLine;
      const others = seed.moves.filter((m) => m.id !== move.id);
      expect(rule.allowed).toBe(true);
      expect(ruleIsOpen(rule, move.proposedOn)).toBe(true);
      expect(move.amount, move.id).toBeLessThanOrEqual(lineAvailable(source, others, sources));
      expect(move.amount, move.id).toBeLessThanOrEqual(source.amount * (rule.maxSharePct / 100));
    }
    expect(approvalsRequired(applied[0], seed.rules[1].limit)).toEqual([]);
  });

  it('SC-14: a pending move changes no figure', () => {
    const settled = seed.moves.filter((m) => m.status !== 'In approval');
    const figures = (moves: readonly BudgetMove[]) => ({
      lines: lines.map((l) => lineBudget(l, moves)),
      categories: categoryTotals(lines, moves),
      positions: db.brands.map((b) => brandPosition(b.id, seed.allocations, lines, moves)),
      forecast: forecastTotal(lines.map((l) => forecastLine(l, seed.forecast.find((r) => r.lineId === l.id), moves, sources))),
      reserve: db.brands.map((b) => reservePosition(b.id, reserveInputFor(pack, seed, moves))),
      impact: totalImpact(total, total + 100_000, lines, moves),
    });
    expect(seed.moves.filter((m) => m.status === 'In approval').length).toBeGreaterThanOrEqual(2);
    expect(figures(seed.moves)).toEqual(figures(settled));
  });

  it('FR-X8.05: flags the line whose actuals and SAP differ above tolerance, and only that line', () => {
    const flagged = lines.filter((l) => lineFlags(l, sources).unreconciledMonths.length > 0);
    expect(flagged).toHaveLength(1);
    const [month] = lineFlags(flagged[0], sources).unreconciledMonths;
    const row = spendRow(flagged[0], month, sources);
    expect(row.flagged).toBe(true);
    expect(Math.abs(row.reconciliation.differencePct ?? 0)).toBeGreaterThan(sources.tolerancePct);
    expect(reconciliationMonths(lines, seed.reconciliations, sources).find((m) => m.period === month)?.state).toBe('Unreconciled');
  });

  it('FR-X8.05: reads committed spend from SAP and the media platforms, and flags the high invoice', () => {
    expect(sum(lines.map((l) => spendRow(l, 'YTD', sources).purchaseOrders))).toBeGreaterThan(0);
    expect(sum(lines.map((l) => spendRow(l, 'YTD', sources).mediaBookings))).toBeGreaterThan(0);
    expect(sum(lines.map((l) => mediaDelivered(l, 'YTD', sources)))).toBeGreaterThan(0);
    const invoices = invoiceRows(lines, sources);
    expect(invoices.length).toBeGreaterThan(0);
    const flagged = invoices.filter((r) => r.flagged);
    expect(flagged).toHaveLength(1);
    expect(lineFlags(flagged[0].line, sources).invoiceIds).toEqual([flagged[0].id]);
  });

  it('FR-X8.06: every brand’s reserve covers its tests, with used and committed from those tests', () => {
    const input = reserveInputFor(pack, seed);
    for (const brand of db.brands) {
      const position = reservePosition(brand.id, input);
      const reserve = lines.find((l) => l.brandId === brand.id && l.category === 'Reserve') as BudgetLine;
      expect(position.remaining, brand.id).toBeGreaterThanOrEqual(0);
      expect(position.remaining).toBe(position.budget - position.used - position.committed);
      expect(position.fromLines).toBe(reserve.amount);
      expect(position.fromPool).toBe(testReserveAllocated(programs.pool, brand.id));
    }
    expect(sum(db.brands.map((b) => reservePosition(b.id, input).used))).toBeGreaterThan(0);
    expect(sum(db.brands.map((b) => reservePosition(b.id, input).committed))).toBeGreaterThan(0);
  });

  it('FR-X8.06: sizes the reserve from M5.1’s split at least', () => {
    const channels = getChannelsSeed(pack);
    const { channels: register } = getChannelCreativeSeed(pack);
    for (const brand of db.brands) {
      const rows = channelReserve(brand.id, { ...channels, channels: register });
      const inBrandCurrency = sum(rows.map((r) => r.parts.test));
      const held = inBrandCurrency * usdPerUnit(currencyOf([brand.id], edb));
      const line = seed.lines.find((l) => l.brandId === brand.id && l.category === 'Reserve') as BudgetLine;
      expect(line.amount, brand.id).toBeGreaterThanOrEqual(Math.floor(held / 100) * 100);
    }
  });

  it('FR-X8.06: seeds one posting with no test, which counts in nothing and can be linked', () => {
    const blocked = seed.reserveSpends.filter((s) => s.status === 'Blocked');
    expect(blocked).toHaveLength(1);
    expect(blocked[0].testId).toBe('');
    const input = reserveInputFor(pack, seed);
    const without = { ...input, spends: seed.reserveSpends.filter((s) => s.status !== 'Blocked') };
    expect(reservePosition(blocked[0].brandId, input)).toEqual(reservePosition(blocked[0].brandId, without));
    const [test] = reserveTestOptions(blocked[0].brandId, loop.tests, seed.reserveSpends);
    expect(test).toBeDefined();
    expect(linkReserveTest(blocked[0], test.id, { tests: loop.tests, spends: seed.reserveSpends, currency: 'USD' }).ok).toBe(true);
  });

  it('reads the hit rate from M8.2, per brand and across them', () => {
    const input = reserveInputFor(pack, seed);
    const positions = db.brands.map((b) => reservePosition(b.id, input));
    const totals = reserveTotals(positions, loop.tests, input.directionOf);
    expect(totals.hitRatePct).not.toBeNull();
    expect(positions.some((p) => p.hitRatePct !== null)).toBe(true);
  });

  it('reads amounts in the brand’s currency, with the held value on hover', () => {
    const euro = edb.brandProfiles.find((b) => b.reportingCurrency === 'EUR');
    expect(euro).toBeDefined();
    expect(fmtAmount(100_000 * usdPerUnit('EUR'), 'EUR')).toBe(fmtMoney(100_000, 'EUR'));
    expect(amountHint(100_000 * usdPerUnit('EUR'), 'EUR')).toContain(fmtMoney(100_000 * usdPerUnit('EUR'), 'USD'));
    expect(amountHint(108_000, 'USD')).toBeUndefined();
  });
});

describe('X8 rules', () => {
  const pack = 'default' as const;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const planning = getPlanningSeed(pack);
  const loop = getLoopSeed(pack);
  const seed = getFinanceSeed(pack);
  const sources = sourcesFor(pack, seed);
  const lines = liveLines(seed.lines, planning.planLines);
  const limit = getProgramsSeed(pack).approvalLimit;

  const line = (patch: Partial<BudgetLine> = {}): BudgetLine => ({
    id: 'BGL-900', name: 'A line', source: 'Manual', brandId: 'A', productId: '', businessUnitId: 'BU', regionIds: ['R'],
    channelId: 'C', category: 'Brand', basis: 'Pipeline', amount: 1000, status: 'Approved',
    ownerStakeholderId: 'S', approverStakeholderId: '', approvedOn: '', ...patch,
  });
  const rule = (patch: Partial<ReallocationRule> = {}): ReallocationRule => ({
    id: 'RUL-900', name: 'Rule', from: 'Any', to: 'Any', scope: 'Any', allowed: true, openFrom: '2026-01', openTo: '2026-12',
    maxSharePct: 100, limit: 500, active: true, note: 'A note.', ...patch,
  });
  const move = (patch: Partial<BudgetMove> = {}): BudgetMove => ({
    id: 'MOV-900', sourceLineId: 'L1', targetLineId: 'L2', sourceBrandId: 'A', targetBrandId: 'A', amount: 100, reason: 'r',
    ruleId: 'RUL-900', status: 'Applied', approvals: [], proposedOn: TODAY, proposedByStakeholderId: 'S', ...patch,
  });
  const noSpend: SpendSources = { ...sources, planLines: [], commitments: [], extract: [], mediaLines: [], dailyFacts: [], invoices: [], reserveSpends: [] };

  describe('roles', () => {
    it('maps the spec’s roles to the nearest app roles', () => {
      expect(CFO_APPROVER_ROLE).toBe('Executive');
      expect(PROPOSER_ROLE).toBe('CMO');
      expect(FINANCE_MODELLER_ROLE).toBe('Executive');
      expect(BUDGET_OWNER_ROLE).toBe('Campaign Manager');
      expect(BRAND_APPROVER_ROLE).toBe('Campaign Manager');
    });

    it('SC-16: an owner’s rights stop at the brands they hold', () => {
      const held = ['A'];
      for (const can of [canEditBudgetLine, canApproveBudgetLine, canEditForecast, canProposeMove, canPostReserveSpend]) {
        expect(can('Campaign Manager', 'A', held)).toBe(true);
        expect(can('Campaign Manager', 'B', held)).toBe(false);
      }
    });

    it('SC-14: brand approvers approve their own lines, and the CFO any line, while the CMO only proposes', () => {
      expect(canApproveBudgetLine('Executive', 'B', [])).toBe(true);
      expect(canApproveBudgetLine('CMO', 'A', ['A'])).toBe(false);
      expect(canEditBudgetLine('CMO', 'B', [])).toBe(true);
      expect(canEditBudgetLine('Executive', 'A', ['A'])).toBe(false);
    });

    it('splits proposing from deciding, and leaves the platform admin read only', () => {
      expect(canProposeTotal('CMO')).toBe(true);
      expect(canProposeTotal('Executive')).toBe(false);
      expect(canDecideTotal('Executive')).toBe(true);
      expect(canDecideTotal('CMO')).toBe(false);
      expect(canSetAllocations('Executive')).toBe(true);
      expect(canSetAllocations('CMO')).toBe(false);
      expect(canEditRules('Executive')).toBe(true);
      expect(canRunReconciliation('Executive')).toBe(true);
      for (const can of [canEditBudgetLine, canApproveBudgetLine, canEditForecast, canProposeMove, canPostReserveSpend]) {
        expect(can('Platform Admin', 'A', ['A'])).toBe(false);
      }
    });

    it('SC-04: keeps enterprise figures from a brand-scoped owner', () => {
      expect(seesEnterpriseFigures('Campaign Manager')).toBe(false);
      expect(seesEnterpriseFigures('Executive')).toBe(true);
    });
  });

  describe('FR-X8.01 budget structure', () => {
    const position = { headroom: 5000 };
    const context = { role: 'Executive' as AppRole, actorId: 'STK', actorBrandIds: [] as string[], position, moves: [] as BudgetMove[] };

    it('lets a draft save with no category but never approves one', () => {
      const draft: LineDraft = { ...emptyLineDraft('S', 'A'), name: 'x', businessUnitId: 'B', regionId: 'R', channelId: 'C', amount: '10' };
      expect(hasErrors(validateLineDraft(draft))).toBe(false);
      const made = lineFromDraft(draft, 'BGL-901', 'B2B', 'USD');
      expect(made).toMatchObject({ category: '', status: 'Draft', amount: 10, basis: 'Pipeline', regionIds: ['R'] });
      const result = approveLine(made, context);
      expect(result).toEqual({ ok: false, error: expect.stringContaining('a budget line without one cannot be approved') });
    });

    it('requires brand, unit, region, channel and an amount', () => {
      const errors = validateLineDraft(emptyLineDraft('S'));
      expect(Object.keys(errors).sort()).toEqual(['amount', 'brandId', 'businessUnitId', 'channelId', 'name', 'regionId']);
      expect(validateLineDraft({ ...emptyLineDraft('S'), category: 'Reserve' }).channelId).toBeUndefined();
    });

    it('approves a complete draft for the right person only', () => {
      const draft = line({ status: 'Draft' });
      const result = approveLine(draft, context);
      expect(result).toEqual({ ok: true, patch: { status: 'Approved', approverStakeholderId: 'STK', approvedOn: TODAY } });
      expect(approveLine(draft, { ...context, role: 'CMO' }).ok).toBe(false);
      expect(approveLine(draft, { ...context, role: 'Campaign Manager', actorBrandIds: ['B'] }).ok).toBe(false);
      expect(approveLine(draft, { ...context, role: 'Campaign Manager', actorBrandIds: ['A'] }).ok).toBe(true);
    });

    it('SC-14: refuses a line that takes the brand over its allocation', () => {
      const draft = line({ status: 'Draft', amount: 6000 });
      expect(approvalBlockers(draft, position, [])[0]).toContain('over its allocation');
      expect(approvalBlockers(line({ status: 'Draft', amount: 5000 }), position, [])).toEqual([]);
    });

    it('leaves nothing to do on a line already approved', () => {
      expect(approvalBlockers(line(), position, [])).toEqual(['This line is already approved.']);
    });

    it('reads a plan line’s amount and approval live, but keeps a line with no category a draft', () => {
      const plan: PlanLine = { ...planning.planLines[0], id: 'PLN-X', planned: 777, budgetApproved: true };
      const [linked, blank] = liveLines(
        [line({ planLineId: 'PLN-X', status: 'Draft' }), line({ id: 'BGL-901', planLineId: 'PLN-X', status: 'Draft', category: '' })],
        [plan],
      );
      expect(linked).toMatchObject({ amount: 777, status: 'Approved' });
      expect(blank).toMatchObject({ amount: 777, status: 'Draft' });
    });

    it('filters by brand, unit and region, and a line for every region shows in any', () => {
      const wide = line({ regionIds: [] });
      expect(budgetLineInScope(line(), { brandId: 'A', businessUnitId: 'BU', regionId: 'R' })).toBe(true);
      expect(budgetLineInScope(line(), { brandId: 'B' })).toBe(false);
      expect(budgetLineInScope(line(), { businessUnitId: 'OTHER' })).toBe(false);
      expect(budgetLineInScope(line(), { regionId: 'OTHER' })).toBe(false);
      expect(budgetLineInScope(wide, { regionId: 'OTHER' })).toBe(true);
    });

    it('rolls budgets up by brand and product', () => {
      const rows = productRollup([line({ id: 'L1', productId: 'P', amount: 10 }), line({ id: 'L2', productId: 'P', amount: 5 }), line({ id: 'L3', amount: 1 })], []);
      expect(rows.map((r) => [r.productId, r.budget, r.lines])).toEqual([['', 1, 1], ['P', 15, 2]]);
    });

    it('scenario coverage: reads basis by model and type', () => {
      expect(budgetBasis('B2B', 'seasonal')).toBe('Pipeline');
      expect(budgetBasis('B2C', 'seasonal')).toBe('Promotion');
      expect(budgetBasis('B2C', 'always-on')).toBe('Revenue share');
      expect(budgetBasis('mixed', 'product-launch')).toBe('Promotion');
      expect(budgetBasis('mixed', 'always-on')).toBe('Pipeline');
      expect(basisSummary('B2B', 300, 1000, [], [])).toBe(`Pipeline-based: ${(300 / (1000 * PIPELINE_COVERAGE) * 100).toFixed(1)}% of the pipeline target`);
      expect(basisSummary('B2C', 100, 1000, [line({ basis: 'Promotion' })], [])).toBe('Revenue share: 10.0% of revenue, 100.0% of it on promotions');
      expect(basisSummary('mixed', 100, 1000, [], [])).toContain('Pipeline and revenue share');
    });

    it('takes the category from the campaign, and the split where the campaign does not say', () => {
      const leansBrand = { brandPct: 60, performancePct: 30 };
      const leansPerformance = { brandPct: 30, performancePct: 60 };
      expect(seededCategory('product-launch', leansBrand)).toBe('Performance');
      expect(seededCategory('thought-leadership', leansPerformance)).toBe('Brand');
      expect(seededCategory('always-on', leansBrand)).toBe('Brand');
      expect(seededCategory('always-on', leansPerformance)).toBe('Performance');
    });

    it('keeps a line that covers every region that way through an edit', () => {
      const wide = line({ regionIds: [] });
      const draft = draftFromLine(wide, 'USD');
      expect(hasErrors(validateLineDraft(draft))).toBe(false);
      expect(lineFromDraft(draft, wide.id, 'B2B', 'USD', wide).regionIds).toEqual([]);
    });

    it('round-trips a draft through the brand’s currency', () => {
      const held = line({ amount: heldAmount(1000, 'EUR') });
      expect(held.amount).toBe(1000 * usdPerUnit('EUR'));
      expect(draftFromLine(held, 'EUR').amount).toBe('1000');
    });
  });

  describe('FR-X8.02 total set-up', () => {
    const before = 1_000_000;
    const after = 1_100_000;

    it('shows each category at the old total and the new, adding up to each', () => {
      const rows = totalImpact(before, after, lines, seed.moves);
      expect(rows.map((r) => r.category)).toEqual(['Brand', 'Performance', 'Reserve']);
      expect(sum(rows.map((r) => r.before))).toBe(before);
      expect(sum(rows.map((r) => r.after))).toBe(after);
      expect(sum(rows.map((r) => r.change))).toBe(after - before);
      expect(sum(rows.map((r) => r.sharePct))).toBeCloseTo(100, 5);
      for (const row of rows) expect(row.headroom).toBe(row.after - row.held);
    });

    it('computes the impact without changing anything', () => {
      const snapshot = JSON.stringify(seed);
      totalImpact(before, after, lines, seed.moves);
      expect(JSON.stringify(seed)).toBe(snapshot);
    });

    it('takes the latest approved percentage, ignoring one that waits or was refused', () => {
      const change = (id: string, toPct: number, status: TotalChange['status']): TotalChange => ({
        id, fiscalYear: 'FY2026', fromPct: 8, toPct, reason: 'r', status, proposedByStakeholderId: 'S', proposedOn: TODAY,
      });
      expect(standingPct([change('TCH-001', 8, 'Approved'), change('TCH-002', 9, 'In approval'), change('TCH-003', 10, 'Rejected')])).toBe(8);
      expect(standingPct([change('TCH-002', 9, 'Approved'), change('TCH-001', 8, 'Approved')])).toBe(9);
    });

    it('uses a pack’s own share benchmark when it holds one', () => {
      const benchmark = { id: 'BMK', metricKey: 'marketing_share_of_revenue', industryMedian: 7, topQuartile: 9, unit: '%', sourceLabel: 'Survey', createdAt: '', updatedAt: '' };
      expect(totalBenchmark([benchmark], 1000)).toMatchObject({ pct: 7, topQuartilePct: 9, sourceLabel: 'Survey', external: true });
    });

    it('validates a proposed change', () => {
      const context = { revenue: 10_000_000, currentPct: 8, allocated: 700_000, open: false };
      expect(validateTotalDraft({ pct: '9', reason: 'r' }, context)).toEqual({});
      expect(validateTotalDraft({ pct: '30', reason: 'r' }, context).pct).toBeDefined();
      expect(validateTotalDraft({ pct: '8', reason: 'r' }, context).pct).toContain('already set');
      expect(validateTotalDraft({ pct: '6', reason: 'r' }, context).pct).toContain('below what is already allocated');
      expect(validateTotalDraft({ pct: '9', reason: ' ' }, context).reason).toBeDefined();
      expect(validateTotalDraft({ pct: '9', reason: 'r' }, { ...context, open: true }).open).toBeDefined();
    });

    it('routes a change through the CFO', () => {
      const change = totalChangeFromDraft({ pct: '9', reason: ' Why ' }, { id: 'TCH-002', fiscalYear: 'FY2026', currentPct: 8, proposerId: 'S' });
      expect(change).toMatchObject({ status: 'In approval', fromPct: 8, toPct: 9, reason: 'Why' });
      expect(standingPct([...seed.totalChanges, change])).toBe(standingPct(seed.totalChanges));
      const context = { role: 'Executive' as AppRole, actorId: 'CFO', note: '' };
      expect(decideTotalChange(change, 'Approved', { ...context, role: 'CMO' }).ok).toBe(false);
      expect(decideTotalChange(change, 'Rejected', context).ok).toBe(false);
      expect(decideTotalChange(change, 'Rejected', { ...context, note: 'no' }).ok).toBe(true);
      expect(decideTotalChange(change, 'Approved', context)).toMatchObject({ ok: true, patch: { status: 'Approved', decidedByStakeholderId: 'CFO', decidedOn: TODAY } });
      expect(decideTotalChange({ ...change, status: 'Approved' }, 'Approved', context).ok).toBe(false);
    });

    it('SC-14: allocations stay within the total and above approved lines', () => {
      const allocations: BrandAllocation[] = [
        { id: 'ALL-A', brandId: 'A', amount: 1000, setByStakeholderId: 'S', setOn: TODAY },
        { id: 'ALL-B', brandId: 'B', amount: 500, setByStakeholderId: 'S', setOn: TODAY },
      ];
      const positions = ['A', 'B'].map((id) => brandPosition(id, allocations, [line({ brandId: id, amount: 400 })], []));
      const context = { total: 2000, positions, allocations, currencyOf: () => 'USD' };
      expect(validateAllocationDraft({ A: '1200', B: '500' }, context)).toEqual({});
      expect(validateAllocationDraft({ A: '300', B: '500' }, context).A).toContain('Approved lines already hold');
      expect(validateAllocationDraft({ A: '1600', B: '500' }, context).total).toContain('of a');
      expect(validateAllocationDraft({ A: '', B: '500' }, context).A).toBeDefined();
      expect(allocationPatches({ A: '1200', B: '500' }, context)).toEqual([{ brandId: 'A', amount: 1200 }]);
    });

    it('reads a brand’s revenue across every unit it sits in', () => {
      const all = sum(db.brands.map((b) => brandRevenue(b.id, edb.cascadeNodes)));
      expect(all).toBe(planningRevenue(edb.cascadeNodes));
    });

    it('follows a cascade override into revenue', () => {
      const root = edb.cascadeNodes.find((n) => n.parentId === null);
      expect(planningRevenue(edb.cascadeNodes, new Map([[root?.id ?? '', 1_000_000]]))).toBe(1_000_000);
    });
  });

  describe('FR-X8.03 forecast', () => {
    const months = fiscalMonths();
    const open = openMonths();

    it('splits the year into closed and open months', () => {
      expect(months).toHaveLength(12);
      expect([...closedPeriods(), ...open]).toEqual(months);
    });

    it('keeps the total equal to the sum of its lines after an edit', () => {
      const rows = lines.map((l) => forecastLine(l, seed.forecast.find((r) => r.lineId === l.id), seed.moves, sources));
      const stored = seed.forecast[0];
      const edited = { ...stored, ...forecastPatch(stored, { [open[0]]: '999999' }, 'USD') };
      const after = lines.map((l) => forecastLine(l, l.id === stored.lineId ? edited : seed.forecast.find((r) => r.lineId === l.id), seed.moves, sources));
      const total = forecastTotal(after);
      expect(total.outlook).toBe(sum(after.map((r) => r.outlook)));
      expect(forecastBalances(total, after)).toBe(true);
      expect(total.outlook).toBe(forecastTotal(rows).outlook + 999_999 - stored.months[open[0]]);
    });

    it('catches a total that has drifted from its lines', () => {
      const rows = [forecastLine(line(), defaultForecastRow(line()), [], noSpend)];
      expect(forecastBalances({ ...forecastTotal(rows), outlook: 1 }, rows)).toBe(false);
    });

    it('leaves a closed month alone', () => {
      const closed = closedPeriods()[0];
      const months2 = forecastPatch({ months: { [closed]: 5 } }, { [closed]: '99', [open[0]]: '10' }, 'USD').months;
      expect(months2).toEqual({ [closed]: 5, [open[0]]: 10 });
    });

    it('converts an open month typed in the brand’s currency', () => {
      expect(forecastPatch({ months: {} }, { [open[0]]: '100' }, 'EUR').months[open[0]]).toBe(100 * usdPerUnit('EUR'));
    });

    it('spreads a new line over the open months exactly', () => {
      const row: ForecastRow = defaultForecastRow(line({ amount: 1000 }));
      expect(Object.keys(row.months)).toEqual(open);
      expect(sum(Object.values(row.months))).toBe(1000);
    });

    it('shows a closed month at actual and an open month at forecast', () => {
      const stored = seed.forecast.find((r) => lines.find((l) => l.id === r.lineId && actualOf(l, 'YTD', sources) > 0)) as ForecastRow;
      const target = lines.find((l) => l.id === stored.lineId) as BudgetLine;
      const row = forecastLine(target, stored, seed.moves, sources);
      expect(row.cells.filter((c) => c.closed).every((c) => c.actual !== null)).toBe(true);
      expect(row.cells.filter((c) => !c.closed).every((c) => c.actual === null && c.variance === null)).toBe(true);
      expect(row.outlook).toBe(actualOf(target, 'YTD', sources) + sum(open.map((m) => stored.months[m])));
      expect(row.variance).toBe(row.outlook - row.budget);
    });

    it('validates each month', () => {
      expect(validateForecastDraft({ '2026-09': '-1', '2026-10': '', '2026-11': '5' })).toEqual({ '2026-09': 'Enter 0 or more.', '2026-10': 'Enter 0 or more.' });
    });
  });

  describe('FR-X8.04 reallocation rules and SC-14', () => {
    const a1 = line({ id: 'L1', amount: 2000 });
    const a2 = line({ id: 'L2', amount: 1000, category: 'Performance' });
    const b1 = line({ id: 'L3', brandId: 'B', amount: 1000 });
    const reserve = line({ id: 'L4', category: 'Reserve' });
    const rules = [
      rule({ id: 'RUL-1', from: 'Reserve', allowed: false, name: 'Reserve stays', note: 'It funds tests.' }),
      rule({ id: 'RUL-2', scope: 'Within a brand', name: 'Within', limit: 500, maxSharePct: 50 }),
      rule({ id: 'RUL-3', scope: 'Between brands', name: 'Between', limit: 500 }),
    ];
    const context: MoveContext = { lines: [a1, a2, b1, reserve], moves: [], rules, sources: noSpend, today: TODAY };
    const draft = (patch: Partial<MoveDraft>): MoveDraft => ({ ...EMPTY_MOVE_DRAFT, sourceLineId: 'L1', targetLineId: 'L2', amount: '100', reason: 'Why', ...patch });

    it('picks the most specific active rule', () => {
      expect(ruleForMove(reserve, a2, rules)?.id).toBe('RUL-1');
      expect(ruleForMove(a1, a2, rules)?.id).toBe('RUL-2');
      expect(ruleForMove(a1, b1, rules)?.id).toBe('RUL-3');
      expect(ruleForMove(a1, b1, rules.map((r) => ({ ...r, active: false })))).toBeUndefined();
    });

    it('applies at once inside a brand at or below the limit', () => {
      const verdict = moveVerdict(draft({ amount: '500' }), context);
      expect(verdict.errors).toEqual({});
      expect(verdict.gates).toEqual([]);
      const made = moveFromDraft(draft({ amount: '500' }), verdict, { id: 'MOV-9', lines: context.lines, proposerId: 'S' });
      expect(made).toMatchObject({ status: 'Applied', appliedOn: TODAY, approvals: [], ruleId: 'RUL-2' });
    });

    it('FR-X8.04: routes a move above the limit to the CFO, and it is not applied', () => {
      const verdict = moveVerdict(draft({ amount: '501' }), context);
      expect(verdict.errors).toEqual({});
      expect(verdict.gates).toEqual(['CFO']);
      const made = moveFromDraft(draft({ amount: '501' }), verdict, { id: 'MOV-9', lines: context.lines, proposerId: 'S' });
      expect(made).toMatchObject({ status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }] });
      expect(made.appliedOn).toBeUndefined();
      expect(lineBudget(a1, [made]).current).toBe(2000);
      expect(lineBudget(a2, [made]).current).toBe(1000);
    });

    /* FIN-002 replaced "needs the enterprise": the CFO gate, once, whatever the size. */
    it('SC-14: any move between two brands needs the CFO, whatever its size', () => {
      expect(moveVerdict(draft({ targetLineId: 'L3', amount: '1' }), context).gates).toEqual(['CFO']);
      expect(moveVerdict(draft({ targetLineId: 'L3', amount: '501' }), context).gates).toEqual(['CFO']);
    });

    it('SC-14: a move between brands changes no allocation until it applies, then carries it', () => {
      const allocations: BrandAllocation[] = [
        { id: 'ALL-A', brandId: 'A', amount: 3000, setByStakeholderId: 'S', setOn: TODAY },
        { id: 'ALL-B', brandId: 'B', amount: 1000, setByStakeholderId: 'S', setOn: TODAY },
      ];
      const waiting = move({ targetLineId: 'L3', targetBrandId: 'B', status: 'In approval', approvals: [{ gate: 'Enterprise', status: 'Pending' }] });
      expect(allocationOf('A', allocations, [waiting])).toBe(3000);
      expect(allocationOf('B', allocations, [waiting])).toBe(1000);
      const applied = { ...waiting, status: 'Applied' as const };
      expect(allocationOf('A', allocations, [applied])).toBe(2900);
      expect(allocationOf('B', allocations, [applied])).toBe(1100);
      expect(allocationOf('A', allocations, [{ ...applied, targetBrandId: 'A' }])).toBe(3000);
    });

    it('blocks a move the rules forbid or do not cover', () => {
      expect(moveVerdict(draft({ sourceLineId: 'L4' }), context).errors.rule).toContain('It funds tests.');
      expect(moveVerdict(draft({}), { ...context, rules: [] }).errors.rule).toBe('No rule allows a move between these lines.');
    });

    it('holds to when a rule is open', () => {
      expect(moveVerdict(draft({}), { ...context, today: '2027-01-02' }).errors.rule).toContain('is open from');
      expect(ruleIsOpen(rule({ openFrom: '2026-08', openTo: '2026-08' }), '2026-08-13')).toBe(true);
      expect(ruleIsOpen(rule({ openFrom: '2026-09', openTo: '2026-12' }), '2026-08-13')).toBe(false);
    });

    it('holds to how much one move may take', () => {
      expect(moveVerdict(draft({ amount: '1000' }), context).errors).toEqual({});
      expect(moveVerdict(draft({ amount: '1001' }), context).errors.amount).toContain('moves at most 50.0%');
    });

    it('cannot move money spent or already promised to another move', () => {
      const spent = line({ id: 'L9', planLineId: planning.planLines[0].id, amount: 100 });
      const commit = sum(planning.commitments.filter((c) => c.planLineId === planning.planLines[0].id).map((c) => c.amount));
      expect(spentOf(spent, sources)).toBeGreaterThanOrEqual(commit);
      const waiting = move({ sourceLineId: 'L1', amount: 1900, status: 'In approval' });
      expect(lineAvailable(a1, [waiting], noSpend)).toBe(100);
      expect(lineAvailable(a1, [waiting], noSpend, waiting.id)).toBe(2000);
      expect(moveVerdict(draft({ amount: '101' }), { ...context, moves: [waiting] }).errors.amount).toContain('This line can give');
    });

    it('needs two different approved lines, an amount and a reason', () => {
      const missing = moveVerdict(EMPTY_MOVE_DRAFT, context).errors;
      expect(Object.keys(missing).sort()).toEqual(['amount', 'reason', 'sourceLineId', 'targetLineId']);
      expect(moveVerdict(draft({ targetLineId: 'L1' }), context).errors.targetLineId).toBeDefined();
      const open = { ...context, lines: [a1, { ...a2, status: 'Draft' as const }] };
      expect(moveVerdict(draft({}), open).errors.rule).toContain('Only approved lines');
      expect(movableLines(open.lines).map((l) => l.id)).toEqual(['L1']);
    });

    it('reads the amount in the source brand’s currency', () => {
      const euro = { ...noSpend, currencyOf: () => 'EUR' };
      expect(moveVerdict(draft({ amount: '100' }), { ...context, sources: euro }).amount).toBeCloseTo(100 * usdPerUnit('EUR'), 6);
    });

    describe('deciding', () => {
      const both = move({
        sourceLineId: 'L1', targetLineId: 'L3', targetBrandId: 'B', amount: 600, status: 'In approval',
        approvals: [{ gate: 'CFO', status: 'Pending' }, { gate: 'Enterprise', status: 'Pending' }],
      });
      const gate = { role: 'Executive' as AppRole, actorId: 'CFO', note: '', lines: context.lines, moves: [both], sources: noSpend };

      it('holds the money until the last gate is approved', () => {
        const first = decideMoveGate(both, 'CFO', 'Approved', gate);
        expect(first.ok && first.patch.status).toBeUndefined();
        const half = { ...both, ...(first.ok ? first.patch : {}) };
        expect(lineBudget(a1, [half]).current).toBe(2000);
        /* Report R20: the person who decided the CFO gate does not decide the Enterprise one. */
        expect(decideMoveGate(half, 'Enterprise', 'Approved', { ...gate, moves: [half] })).toMatchObject({ ok: false });
        const second = decideMoveGate(half, 'Enterprise', 'Approved', { ...gate, actorId: `${gate.actorId}-2`, moves: [half] });
        expect(second).toMatchObject({ ok: true, patch: { status: 'Applied', appliedOn: TODAY } });
        const done = { ...half, ...(second.ok ? second.patch : {}) };
        expect(lineBudget(a1, [done]).current).toBe(1400);
        expect(lineBudget(b1, [done]).current).toBe(1600);
      });

      it('only the Executive decides, and a rejection needs a reason and moves nothing', () => {
        expect(decideMoveGate(both, 'CFO', 'Approved', { ...gate, role: 'CMO' }).ok).toBe(false);
        expect(decideMoveGate(both, 'Enterprise', 'Approved', { ...gate, role: 'Campaign Manager' }).ok).toBe(false);
        expect(decideMoveGate(both, 'CFO', 'Rejected', gate).ok).toBe(false);
        const rejected = decideMoveGate(both, 'CFO', 'Rejected', { ...gate, note: 'No' });
        expect(rejected).toMatchObject({ ok: true, patch: { status: 'Rejected' } });
        expect(lineBudget(a1, [{ ...both, ...(rejected.ok ? rejected.patch : {}) }]).current).toBe(2000);
      });

      it('will not decide twice, or apply what the source no longer has', () => {
        expect(decideMoveGate({ ...both, status: 'Rejected' }, 'CFO', 'Approved', gate).ok).toBe(false);
        const onlyGate = { ...both, approvals: [{ gate: 'CFO' as const, status: 'Pending' as const }] };
        const spent = [move({ sourceLineId: 'L1', amount: 1500 })];
        const result = decideMoveGate(onlyGate, 'CFO', 'Approved', { ...gate, moves: [onlyGate, ...spent] });
        expect(result).toEqual({ ok: false, error: 'The source line no longer has this much to give.' });
      });
    });

    it('shows a move in scope for a line on either end', () => {
      const between = move({ sourceLineId: 'L1', targetLineId: 'L3', targetBrandId: 'B' });
      expect(moveInScope(between, context.lines, { brandId: 'B' })).toBe(true);
      expect(moveInScope(between, context.lines, { brandId: 'C' })).toBe(false);
    });

    it('validates a rule, and a ban needs no limit', () => {
      const blank = { ...emptyRuleDraft(), name: '', limit: '', note: '' };
      expect(Object.keys(validateRuleDraft(blank)).sort()).toEqual(['limit', 'name', 'note']);
      expect(validateRuleDraft({ ...blank, name: 'x', note: 'y', allowed: false })).toEqual({});
      expect(validateRuleDraft({ ...blank, openFrom: '2026-13' }).openFrom).toBeDefined();
      expect(validateRuleDraft({ ...blank, openFrom: '2026-10', openTo: '2026-02' }).openTo).toBeDefined();
      expect(validateRuleDraft({ ...blank, maxSharePct: '101' }).maxSharePct).toBeDefined();
    });

    it('round-trips a rule through its draft', () => {
      const original = rule({ id: 'RUL-7' });
      expect(ruleFromDraft(draftFromRule(original), 'RUL-7')).toEqual(original);
    });

    it('numbers past whatever already exists', () => {
      expect(nextFinanceId('MOV', [{ id: 'MOV-001' }, { id: 'MOV-007' }])).toBe('MOV-008');
      expect(nextFinanceId('MOV', [])).toBe('MOV-001');
    });
  });

  describe('FR-X8.05 spend tracking', () => {
    const period = closedPeriods()[closedPeriods().length - 1];
    const planLine = (actual: number): PlanLine => ({ ...planning.planLines[0], id: 'PLN-X', actuals: { [period]: actual } });
    const extract = [{ id: 'SAP-1', planLineId: 'PLN-X', period, document: 'D', amount: 1000 }];
    const linked = line({ planLineId: 'PLN-X' });
    const at = (actual: number): SpendSources => ({ ...noSpend, planLines: [planLine(actual)], extract, tolerancePct: 1 });

    it('flags a difference above tolerance and not one at it', () => {
      expect(spendRow(linked, period, at(1010)).flagged).toBe(false);
      expect(spendRow(linked, period, at(1011)).flagged).toBe(true);
      expect(spendRow(linked, period, at(989)).flagged).toBe(true);
    });

    it('carries the flag on the budget line, naming the month', () => {
      expect(lineFlags(linked, at(1011))).toMatchObject({ unreconciledMonths: [period], flagged: true });
      expect(lineFlags(linked, at(1000)).flagged).toBe(false);
    });

    it('follows the tolerance finance sets', () => {
      expect(spendRow(linked, period, { ...at(1011), tolerancePct: 2 }).flagged).toBe(false);
    });

    it('splits committed spend into SAP and media', () => {
      const commitments = [
        { id: 'C1', planLineId: 'PLN-X', kind: 'Purchase order' as const, reference: 'P', supplier: 'S', amount: 100 },
        { id: 'C2', planLineId: 'PLN-X', kind: 'Media booking' as const, reference: 'M', supplier: 'S', amount: 40 },
      ];
      expect(spendRow(linked, period, { ...at(1000), commitments })).toMatchObject({ purchaseOrders: 100, mediaBookings: 40, committed: 140 });
    });

    it('converts media spend from the brand’s currency', () => {
      const withMedia: SpendSources = {
        ...at(1000),
        currencyOf: () => 'EUR',
        mediaLines: [{ id: 'MDL-1', campaignId: 'CMP-X' }],
        dailyFacts: [{ id: 'F', lineId: 'MDL-1', date: `${period}-02`, spend: 100, impressions: 1, clicks: 1, conversions: 0 } as never],
      };
      expect(mediaDelivered(line({ campaignId: 'CMP-X' }), period, withMedia)).toBeCloseTo(100 * usdPerUnit('EUR'), 6);
      expect(mediaDelivered(line({ campaignId: 'CMP-Y' }), period, withMedia)).toBe(0);
    });

    it('a clean run does not outrank a live difference', () => {
      const clean: ReconciliationRun = { id: 'R', period, runOn: TODAY, runByStakeholderId: 'S', tolerancePct: 1, linesChecked: 1, flaggedLineIds: [] };
      const state = (actual: number, runs: ReconciliationRun[]) =>
        reconciliationMonths([linked], runs, at(actual)).find((m) => m.period === period)?.state;
      expect(state(1000, [clean])).toBe('Reconciled');
      expect(state(1000, [])).toBe('Not run');
      expect(state(1500, [clean])).toBe('Unreconciled');
    });

    it('records what a run found', () => {
      const run = reconciliationRun(period, [linked], at(1500), { id: 'RCN-9', actorId: 'S' });
      expect(run).toMatchObject({ period, runOn: TODAY, tolerancePct: 1, linesChecked: 1, flaggedLineIds: [linked.id] });
    });

    it('stops flagging an invoice once it has been reviewed', () => {
      const flagged = invoiceRows(lines, sources).find((r) => r.flagged);
      const reviewed = sources.invoices.map((i) => (i.id === flagged?.id ? { ...i, status: 'Reviewed' as const } : i));
      expect(invoiceRows(lines, { ...sources, invoices: reviewed }).filter((r) => r.flagged)).toEqual([]);
    });

    it('reads a reserve line from its postings, so it reconciles to itself', () => {
      const spends = seed.reserveSpends.filter((s) => s.status === 'Posted');
      const target = lines.find((l) => l.id === spends[0].lineId) as BudgetLine;
      expect(actualOf(target, 'YTD', sources)).toBe(sum(spends.filter((s) => s.lineId === target.id).map((s) => s.amount)));
      expect(sapOf(target, 'YTD', sources)).toBe(actualOf(target, 'YTD', sources));
      expect(spendRow(target, 'YTD', sources).flagged).toBe(false);
    });
  });

  describe('FR-X8.06 reserve tracking', () => {
    const test = (patch: Partial<LoopTest>): LoopTest => ({ ...loop.tests[0], id: 'EXP-X', brandId: 'A', reserveAmount: 1000, status: 'Running', ...patch });
    const reserveLine = line({ id: 'RSV', category: 'Reserve', amount: 5000 });
    const posted = (patch: Partial<ReserveSpend>): ReserveSpend => ({
      id: 'RSP-X', brandId: 'A', lineId: 'RSV', testId: 'EXP-X', amount: 300, description: 'd', reference: '', postedOn: TODAY, status: 'Posted', ...patch,
    });
    const context = { tests: [test({})], spends: [] as ReserveSpend[], lines: [reserveLine], currency: 'USD' };
    const draft = { ...EMPTY_RESERVE_DRAFT, brandId: 'A', testId: 'EXP-X', amount: '100', description: 'Fieldwork' };

    it('reads used, committed and remaining, and a blocked posting is neither', () => {
      const spends = [posted({}), posted({ id: 'RSP-Y', testId: '', status: 'Blocked', amount: 900 })];
      const input: ReserveInput = { lines: [reserveLine], moves: [], tests: [test({})], spends, pool: [], directionOf: () => 'up' };
      expect(reservePosition('A', input)).toMatchObject({ budget: 5000, used: 300, committed: 700, remaining: 4000 });
    });

    it('a finished test commits nothing further', () => {
      const input: ReserveInput = { lines: [reserveLine], moves: [], tests: [test({ status: 'Stopped' })], spends: [posted({})], pool: [], directionOf: () => 'up' };
      expect(reservePosition('A', input)).toMatchObject({ used: 300, committed: 0, remaining: 4700 });
    });

    it('counts only approved reserve lines, and adds money the pool has applied', () => {
      const pool = [{
        id: 'ALC-1', kind: 'Allocation' as const, sourceBrandId: 'B', target: 'Test reserve' as const, targetBrandId: 'A', amount: 250, reason: 'r',
        status: 'Approved' as const, approvals: [], proposedOn: TODAY, proposedByStakeholderId: 'S',
      }];
      const input: ReserveInput = { lines: [reserveLine, line({ id: 'D', category: 'Reserve', status: 'Draft' })], moves: [], tests: [], spends: [], pool, directionOf: () => 'up' };
      expect(reservePosition('A', input)).toMatchObject({ budget: 5250, fromLines: 5000, fromPool: 250 });
    });

    it('FR-X8.06: blocks spend with no linked test', () => {
      const errors = validateReserveSpend({ ...draft, testId: '' }, context);
      expect(errors.testId).toBe(NO_TEST_ERROR);
      expect(hasErrors(errors)).toBe(true);
    });

    it('blocks a test on another brand, or beyond what the test may draw', () => {
      expect(validateReserveSpend(draft, { ...context, tests: [test({ brandId: 'B' })] }).testId).toBe('Link a test on this brand.');
      expect(validateReserveSpend({ ...draft, amount: '1001' }, context).amount).toContain('This test can draw');
      expect(validateReserveSpend(draft, context)).toEqual({});
    });

    it('needs a brand with an approved reserve, an amount and a purpose', () => {
      const errors = validateReserveSpend(EMPTY_RESERVE_DRAFT, context);
      expect(Object.keys(errors).sort()).toEqual(['amount', 'brandId', 'description', 'testId']);
      expect(validateReserveSpend({ ...draft, brandId: 'B' }, context).brandId).toBeDefined();
    });

    it('posts against the brand’s reserve line', () => {
      const made = reserveSpendFromDraft(draft, { id: 'RSP-9', lines: [reserveLine], currency: 'USD' });
      expect(made).toMatchObject({ lineId: 'RSV', testId: 'EXP-X', amount: 100, status: 'Posted', postedOn: TODAY });
    });

    it('offers a test only while it has allowance left', () => {
      const tests = [test({}), test({ id: 'EXP-Y', reserveAmount: 300 })];
      expect(reserveTestOptions('A', tests, [posted({ testId: 'EXP-Y' })]).map((t) => t.id)).toEqual(['EXP-X']);
      expect(testAllowance(test({}), [posted({})])).toBe(700);
    });

    it('releases a blocked posting only with a fitting test', () => {
      const blocked = posted({ testId: '', status: 'Blocked', amount: 400 });
      const link = { tests: [test({})], spends: [blocked], currency: 'USD' };
      expect(linkReserveTest(blocked, '', link)).toEqual({ ok: false, error: NO_TEST_ERROR });
      expect(linkReserveTest(blocked, 'NONE', link).ok).toBe(false);
      expect(linkReserveTest({ ...blocked, amount: 5000 }, 'EXP-X', link).ok).toBe(false);
      expect(linkReserveTest(blocked, 'EXP-X', link)).toEqual({ ok: true, patch: { testId: 'EXP-X', status: 'Posted', postedOn: TODAY } });
      expect(linkReserveTest(posted({}), 'EXP-X', link).ok).toBe(false);
    });
  });

  describe('FIN-009 spend sits only on approved lines', () => {
    const period = closedPeriods()[closedPeriods().length - 1];
    const plan: PlanLine = { ...planning.planLines[0], id: 'PLN-X', actuals: {} };
    const commitments = [
      { id: 'C1', planLineId: 'PLN-X', kind: 'Purchase order' as const, reference: 'P', supplier: 'S', amount: 100 },
      { id: 'C2', planLineId: 'PLN-X', kind: 'Media booking' as const, reference: 'M', supplier: 'S', amount: 40 },
    ];
    const withPo: SpendSources = { ...noSpend, planLines: [plan], commitments };

    it('holds spend on an approved line only', () => {
      expect(holdsSpend(line())).toBe(true);
      expect(holdsSpend(line({ status: 'Draft' }))).toBe(false);
    });

    it('flags anything committed on a draft, and nothing on an approved line', () => {
      expect(spendRow(line({ planLineId: 'PLN-X', status: 'Draft' }), period, withPo)).toMatchObject({ committed: 140, unapproved: 140 });
      expect(spendRow(line({ planLineId: 'PLN-X' }), period, withPo)).toMatchObject({ committed: 140, unapproved: 0 });
      expect(spendRow(line({ status: 'Draft' }), period, noSpend).unapproved).toBe(0);
    });

    it('reads no forecast on a draft, whatever is stored for it, and refuses one', () => {
      const stored = defaultForecastRow(line({ amount: 1000 }));
      expect(forecastLine(line({ status: 'Draft', amount: 1000 }), stored, [], noSpend).cells.every((c) => c.forecast === 0)).toBe(true);
      expect(forecastLine(line({ status: 'Draft', amount: 1000 }), stored, [], noSpend).outlook).toBe(0);
      expect(forecastLine(line({ amount: 1000 }), stored, [], noSpend).outlook).toBe(1000);
      expect(validateForecastDraft({}, line({ status: 'Draft' })).line).toBe(UNAPPROVED_FORECAST_ERROR);
      expect(validateForecastDraft({}, line())).toEqual({});
    });

    it('refuses a line that repeats an approved one on the same brand, in other words', () => {
      const approved = line({ id: 'BGL-007', name: 'Glow Pure Lightweight Serum Launch — India' });
      const others = [approved, line({ id: 'BGL-008', name: 'Something else' })];
      const named = (name: string, brandId = 'A') => ({ name, brandId });
      expect(repeatedLine(named('Launch the Glow Pure lightweight serum in India'), others)?.id).toBe('BGL-007');
      expect(repeatedLine(named('Launch the Glow Pure lightweight serum in India', 'B'), others)).toBeUndefined();
      expect(repeatedLine(named('Glow Pure lightweight serum sampling'), others)).toBeUndefined();
      expect(repeatedLine({ ...named(approved.name), id: approved.id }, others)).toBeUndefined();
      expect(repeatedLine(named(approved.name), [{ ...approved, status: 'Draft' }])).toBeUndefined();

      const draft: LineDraft = {
        ...emptyLineDraft('S', 'A'), name: 'Launch the Glow Pure lightweight serum in India', businessUnitId: 'B', regionId: 'R', channelId: 'C', amount: '10',
      };
      expect(validateLineDraft(draft, { lines: others }).name).toBe('This line repeats Glow Pure Lightweight Serum Launch — India (BGL-007).');
      expect(validateLineDraft(draft).name).toBeUndefined();
      expect(repeatError(approved)).toBe('This line repeats Glow Pure Lightweight Serum Launch — India (BGL-007).');
    });
  });

  describe('tiles', () => {
    const input = {
      fiscalYear: 'FY2026', total: 1000, pct: 8, benchmark: { pct: 8, amount: 1000 }, approved: 900, allocated: 950, flaggedLines: 1,
      forecast: { outlook: 800, budget: 900, variance: -100, variancePct: -11.1 },
      reserve: { budget: 100, remaining: 50, hitRatePct: 50 }, currency: 'USD', lastSyncAt: '2026-08-12T02:00:00Z',
    };

    it('gives each tile its definition, period, refresh and source', () => {
      const tiles = financeTiles(input);
      expect(tiles.map((t) => t.name)).toEqual(['Total budget', 'Approved lines', 'Forecast outlook', 'Test reserve remaining']);
      for (const tile of tiles) {
        expect(tile.definition).not.toBe('');
        expect(tile.periodLabel).toBe('FY2026');
        expect(tile.lastRefreshAt).toBe(input.lastSyncAt);
        expect(tile.sourceLabel).not.toBe('');
      }
      expect(tiles[1].status).toBe('Off track');
    });

    it('masks the total for a viewer who cannot see it, with nothing on hover', () => {
      const [tile] = financeTiles({ ...input, total: null, currency: 'EUR' });
      expect(tile.masked).toBe(true);
      expect(tile.valueHint).toBeUndefined();
    });
  });
});

describe('FIN-009 on Meridian (cpg): drafts hold no spend and are not budgeted twice', () => {
  const pack = 'cpg' as const;
  const edb = getEnterpriseDB(pack);
  const planning = getPlanningSeed(pack);
  const seed = getFinanceSeed(pack);
  const sources = sourcesFor(pack, seed);
  const lines = liveLines(seed.lines, planning.planLines);
  const drafts = lines.filter((l) => l.status === 'Draft');
  const serum = lines.find((l) => l.name === 'Glow Pure Lightweight Serum Launch — India') as BudgetLine;

  afterEach(() => vi.unstubAllEnvs());

  it('shows every draft at nothing committed and with no forecast', () => {
    expect(drafts.map((l) => l.name)).toEqual(['Silk Hair scalp-care shampoo', 'Retailer media test with Bazaar Square']);
    for (const draft of drafts) {
      const row = spendRow(draft, 'YTD', sources);
      expect(row.committed, draft.id).toBe(0);
      expect(row.unapproved, draft.id).toBe(0);
      expect(seed.forecast.find((r) => r.lineId === draft.id), draft.id).toBeUndefined();
      const forecast = forecastLine(draft, seed.forecast.find((r) => r.lineId === draft.id), seed.moves, sources);
      expect(forecast.cells.every((c) => c.forecast === 0), draft.id).toBe(true);
    }
  });

  it('raises no purchase order against a plan line whose budget is not approved, on any pack', () => {
    for (const p of [...PACKS, pack]) {
      const { planLines, commitments } = getPlanningSeed(p);
      const unapproved = commitments.filter((c) => !planLines.find((l) => l.id === c.planLineId)?.budgetApproved);
      expect(unapproved, p).toEqual([]);
    }
  });

  it('budgets the serum launch once, on the approved line', () => {
    expect(serum).toMatchObject({ id: 'BGL-007', status: 'Approved' });
    expect(lines.filter((l) => /lightweight serum/i.test(l.name))).toEqual([serum]);
    expect(lines.filter((l) => l.category === '')).toHaveLength(1);
  });

  it('refuses a new line that repeats the approved serum launch', () => {
    const draft: LineDraft = {
      ...emptyLineDraft('S', serum.brandId),
      name: 'Launch the Glow Pure lightweight serum in India', businessUnitId: serum.businessUnitId, regionId: serum.regionIds[0], channelId: serum.channelId, amount: '120000',
    };
    expect(validateLineDraft(draft, { lines }).name).toBe('This line repeats Glow Pure Lightweight Serum Launch — India (BGL-007).');
  });

  it('words the flag for a PO on an unapproved line in Meridian’s euros', () => {
    vi.stubEnv(DEMO_PACK_ENV_VAR, pack);
    const currency = currencyOf([serum.brandId], edb);
    expect(unapprovedSpendFlag(59_259 * usdPerUnit('EUR'), currency)).toBe('PO raised against an unapproved line (€59,259)');
  });
});

describe('X8 through the mounted page', () => {
  const pack = 'default' as const;
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const planning = getPlanningSeed(pack);
  const loop = getLoopSeed(pack);
  const seed = getFinanceSeed(pack);
  const sources = sourcesFor(pack, seed);
  const lines = liveLines(seed.lines, planning.planLines);
  const limit = getProgramsSeed(pack).approvalLimit;
  const blank = lines.find((l) => l.category === '') as BudgetLine;
  const ready = lines.find((l) => l.status === 'Draft' && l.category !== '') as BudgetLine;
  const cfoMove = pendingCfo(seed);
  const brandMove = pendingEnterprise(seed);
  const currency = (brandId: string) => currencyOf([brandId], edb);
  const owner = db.stakeholders.find((s) => s.role === 'Campaign Manager');
  const held = owner?.brandIds ?? [];
  const hiddenBrand = db.brands.find((b) => !held.includes(b.id));
  const blocked = seed.reserveSpends.find((s) => s.status === 'Blocked') as ReserveSpend;

  const view = {} as {
    lines: BudgetLine[];
    moves: BudgetMove[];
    changes: TotalChange[];
    forecast: ForecastRow[];
    spends: ReserveSpend[];
    allocations: BrandAllocation[];
    rules: ReallocationRule[];
    runs: ReconciliationRun[];
    plans: PlanLine[];
  };

  function Probe() {
    view.lines = useCollection<BudgetLine>(FINANCE_COLLECTIONS.lines, seed.lines).records;
    view.moves = useCollection<BudgetMove>(FINANCE_COLLECTIONS.moves, seed.moves).records;
    view.changes = useCollection<TotalChange>(FINANCE_COLLECTIONS.totalChanges, seed.totalChanges).records;
    view.forecast = useCollection<ForecastRow>(FINANCE_COLLECTIONS.forecast, seed.forecast).records;
    view.spends = useCollection<ReserveSpend>(FINANCE_COLLECTIONS.reserveSpends, seed.reserveSpends).records;
    view.allocations = useCollection<BrandAllocation>(FINANCE_COLLECTIONS.allocations, seed.allocations).records;
    view.rules = useCollection<ReallocationRule>(FINANCE_COLLECTIONS.rules, seed.rules).records;
    view.runs = useCollection<ReconciliationRun>(FINANCE_COLLECTIONS.reconciliations, seed.reconciliations).records;
    view.plans = useCollection<PlanLine>('planning.planLines', planning.planLines).records;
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
            h(DataProvider, null, h(TooltipProvider, null, h(ScopeTo, { scope, children: h(FinancePage) }), h(Probe))),
          ),
        ),
      ) as never,
    );
  };
  const remount = (path: string, role: AppRole, scope: Scope = {}) => {
    cleanup();
    return mount(path, role, scope);
  };

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const row = (list: string, id: string) =>
    screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
  const rowIds = (list: string) => screen.queryAllByTestId(`${list}-row`).map((r) => r.getAttribute('data-row-id'));
  const dialog = () => screen.getByRole('dialog');
  const tile = (name: string) =>
    screen.getAllByTestId('governed-tile').find((t) => within(t).queryByText(name)) as HTMLElement;
  const lineLabel = (line: BudgetLine) => `${line.name}, ${db.brands.find((b) => b.id === line.brandId)?.name}`;
  const budgetCell = (id: string) => within(row('finance-lines', id)).getAllByRole('cell').map((c) => c.textContent).join('|');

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

  describe('the shell', () => {
    it('shows the scope in the header, the governed tiles and a link to the budget page', () => {
      mount('/finance');
      expect(screen.getByText(/Scope: All brands/)).toBeInTheDocument();
      expect(screen.getAllByTestId('governed-tile')).toHaveLength(4);
      expect(screen.getByRole('link', { name: /Open budget page/ })).toHaveAttribute('href', '/budget');
    });

    it('filters to the active brand and reads in that brand’s currency', () => {
      const euro = edb.brandProfiles.find((b) => b.reportingCurrency === 'EUR')?.brandId as string;
      mount('/finance', 'CMO', { brandId: euro });
      const name = db.brands.find((b) => b.id === euro)?.name as string;
      expect(screen.getByText(new RegExp(`Scope: ${name}`))).toBeInTheDocument();
      expect(rowIds('finance-lines').length).toBeGreaterThan(0);
      expect(rowIds('finance-lines')).toEqual(lines.filter((l) => l.brandId === euro).map((l) => l.id));
      expect(within(tile('Approved lines')).getByTitle(/USD per EUR/)).toHaveTextContent('\u20ac');
    });

    it('filters by business unit and region too', () => {
      const unit = lines[0].businessUnitId;
      mount('/finance', 'CMO', { businessUnitId: unit });
      expect(rowIds('finance-lines')).toEqual(lines.filter((l) => l.businessUnitId === unit).map((l) => l.id));
      const region = db.regions[0].id;
      remount('/finance', 'CMO', { businessUnitId: undefined, regionId: region });
      expect(rowIds('finance-lines')).toEqual(lines.filter((l) => l.regionIds.length === 0 || l.regionIds.includes(region)).map((l) => l.id));
    });

    it('explains an empty list with one action', () => {
      const unit = db.businessUnits.find((u) => !lines.some((l) => l.brandId === lines[0].brandId && l.businessUnitId === u.id));
      mount('/finance', 'CMO', { brandId: lines[0].brandId, businessUnitId: unit?.id });
      expect(screen.getByText('No budget lines in this scope')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add line' })).toBeInTheDocument();
    });

    it('gives the list saved views, a column chooser and a CSV in scope', () => {
      mount('/finance');
      expect(screen.getByRole('button', { name: /Views/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Columns/ })).toBeInTheDocument();
      click(/Export CSV/);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows).toHaveLength(lines.length);
      expect(rows.find((r) => r.Name === blank.name)?.Category).toBe('None');
    });

    it('offers the platform admin nothing to write', () => {
      mount('/finance', 'Platform Admin');
      expect(screen.queryByRole('button', { name: 'Add line' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Approve / })).toBeNull();
      remount('/finance?tab=reallocation', 'Platform Admin');
      expect(screen.queryByRole('button', { name: 'Propose move' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Approve / })).toBeNull();
    });
  });

  describe('FR-X8.01 budget structure', () => {
    /* PLAN-001 and WF-001: a line M1.2 raised is funded by finance, the Finance Analyst first. */
    it('blocks approving a line with no category, on screen and in the record', () => {
      mount('/finance', 'Finance Analyst');
      const approve = within(row('finance-lines', blank.id)).getByRole('button', { name: `Approve ${blank.name}` });
      expect(approve).toBeDisabled();
      expect(within(row('finance-lines', blank.id)).getByTestId('line-blocker')).toHaveTextContent('a budget line without one cannot be approved');
      expect(within(row('finance-lines', blank.id)).getByText('No category')).toBeInTheDocument();
      fireEvent.click(approve);
      expect(view.lines.find((l) => l.id === blank.id)?.status).toBe('Draft');
    });

    it('lets the owner set a category, and then the line can be approved, here and in M1.2', () => {
      mount('/finance', 'CMO');
      fireEvent.click(within(row('finance-lines', blank.id)).getByRole('button', { name: 'Edit' }));
      pick('Category', 'Performance');
      click('Save line');
      expect(view.lines.find((l) => l.id === blank.id)?.category).toBe('Performance');
      expect(view.lines.find((l) => l.id === blank.id)?.status).toBe('Draft');

      /* WF-001: the Finance Analyst approves through the confirm; above the limit the CFO then funds it. */
      remount('/finance', 'Finance Analyst');
      fireEvent.click(within(row('finance-lines', blank.id)).getByRole('button', { name: `Approve ${blank.name}` }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
      if (blank.amount > limit) {
        expect(view.lines.find((l) => l.id === blank.id)?.status).toBe('Draft');
        remount('/finance', 'Executive');
        fireEvent.click(within(row('finance-lines', blank.id)).getByRole('button', { name: `Approve ${blank.name}` }));
        fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
      }
      expect(view.lines.find((l) => l.id === blank.id)).toMatchObject({ status: 'Approved', approvedOn: TODAY });
      expect(view.plans.find((p) => p.id === blank.planLineId)?.budgetApproved).toBe(true);
      /* FIN-009: the draft held no forecast; once approved it is spread over the open months. */
      expect(seed.forecast.find((r) => r.lineId === blank.id)).toBeUndefined();
      expect(sum(Object.values(view.forecast.find((r) => r.lineId === blank.id)?.months ?? {}))).toBe(blank.amount);
    });

    it('adds a draft line with no forecast, and a failed save keeps what was typed', () => {
      mount('/finance');
      click('Add line');
      type('Line name', 'Regional sponsorship');
      click('Save line');
      expect(screen.getByLabelText('Line name')).toHaveValue('Regional sponsorship');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('Choose a brand.');
      pick('Brand', db.brands[0].name);
      pick('Business unit', db.businessUnits[0].name);
      pick('Region', db.regions[0].name);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Channel' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getAllByRole('option')[0]);
      type('Amount (USD)', '12000');
      click('Save line');
      const added = view.lines.find((l) => l.name === 'Regional sponsorship') as BudgetLine;
      expect(added).toMatchObject({ id: `BGL-${String(seed.lines.length + 1).padStart(3, '0')}`, status: 'Draft', category: '', amount: 12_000, source: 'Manual' });
      /* FIN-009: a draft holds no forecast until it is approved. */
      expect(view.forecast.find((r) => r.lineId === added.id)).toBeUndefined();
    });

    it('FIN-009: refuses a new line that repeats an approved one, naming it', () => {
      const approved = lines.find((l) => l.status === 'Approved' && l.source === 'Plan') as BudgetLine;
      const reworded = approved.name.split(/\s+/).reverse().join(' ');
      mount('/finance');
      click('Add line');
      type('Line name', reworded);
      pick('Brand', db.brands.find((b) => b.id === approved.brandId)?.name as string);
      pick('Business unit', db.businessUnits[0].name);
      pick('Region', db.regions[0].name);
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Channel' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getAllByRole('option')[0]);
      type(`Amount (${currency(approved.brandId)})`, '12000');
      click('Save line');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent(`This line repeats ${approved.name} (${approved.id}).`);
      expect(view.lines.some((l) => l.name === reworded)).toBe(false);
    });

    it('SC-14 and SC-16: a brand approver approves their own lines and sees no others', () => {
      expect(hiddenBrand).toBeDefined();
      expect(held).toContain(ready.brandId);
      mount('/finance', 'Campaign Manager');
      expect(rowIds('finance-lines')).toEqual(lines.filter((l) => held.includes(l.brandId)).map((l) => l.id));
      /* PLAN-001: a line M1.2 raised is finance's to fund, so the brand approver reads where it stands. */
      expect(ready.planLineId).toBeDefined();
      expect(within(row('finance-lines', ready.id)).queryByRole('button', { name: `Approve ${ready.name}` })).toBeNull();
      expect(within(row('finance-lines', ready.id)).getByTestId('line-finance-state')).toHaveTextContent('Awaiting finance');
      expect(view.lines.find((l) => l.id === ready.id)?.status).toBe('Draft');
    });

    it('holds an approved line: it changes through reallocation', () => {
      const approved = lines.find((l) => l.status === 'Approved') as BudgetLine;
      mount('/finance');
      expect(within(row('finance-lines', approved.id)).queryByRole('button', { name: 'Edit' })).toBeNull();
      expect(within(row('finance-lines', approved.id)).getByText('Moves through reallocation')).toBeInTheDocument();
    });
  });

  describe('FR-X8.02 total set-up', () => {
    const revenue = planningRevenue(edb.cascadeNodes);
    const pct = standingPct(seed.totalChanges);
    const total = totalFromPct(revenue, pct);
    const nextPct = pct + 1;
    const next = totalFromPct(revenue, nextPct);

    it('shows the percentage, and says no external benchmark is held (FIN-015)', () => {
      mount('/finance?tab=total');
      expect(screen.getByTestId('total-pct')).toHaveTextContent(`${pct.toFixed(1)}%`);
      expect(screen.getByTestId('total-amount')).toHaveTextContent(fmtAmount(total, 'USD'));
      /* The planning model's own share is not a benchmark, so the tab claims none. */
      expect(screen.getByTestId('benchmark-source')).toHaveTextContent('No external benchmark held. The share is set in the planning model.');
      expect(screen.getByText('Benchmark').parentElement).toHaveTextContent('No external benchmark held');
      expect(screen.queryByText('Against benchmark')).toBeNull();
    });

    it('shows each category’s impact before anything is saved, and saves nothing', () => {
      mount('/finance?tab=total');
      type('Percentage of revenue', String(nextPct));
      expect(screen.getByTestId('total-next')).toHaveTextContent(fmtAmount(next, 'USD'));
      const expected = totalImpact(total, next, lines, seed.moves);
      const rows = screen.getAllByTestId('impact-row');
      expect(rows.map((r) => r.getAttribute('data-category'))).toEqual(['Brand', 'Performance', 'Reserve']);
      expected.forEach((impact, index) => {
        expect(rows[index]).toHaveTextContent(fmtAmount(impact.before, 'USD'));
        expect(rows[index]).toHaveTextContent(fmtAmount(impact.after, 'USD'));
      });
      expect(view.changes).toHaveLength(seed.totalChanges.length);
      expect(screen.getByTestId('total-amount')).toHaveTextContent(fmtAmount(total, 'USD'));
    });

    it('keeps the total as it is until the CFO approves', () => {
      mount('/finance?tab=total');
      type('Percentage of revenue', String(nextPct));
      click('Send to the CFO');
      expect(screen.getByLabelText('Reason')).toBeInTheDocument();
      expect(within(screen.getByRole('alert')).getByText('Say why the total should change.')).toBeInTheDocument();
      expect(view.changes).toHaveLength(seed.totalChanges.length);

      type('Reason', 'A larger launch year.');
      click('Send to the CFO');
      expect(view.changes.find((c) => c.status === 'In approval')).toMatchObject({ toPct: nextPct, fromPct: pct });
      expect(screen.getByTestId('total-amount')).toHaveTextContent(fmtAmount(total, 'USD'));
      expect(screen.getByTestId('pending-total')).toBeInTheDocument();
      expect(within(screen.getByTestId('pending-total')).queryByRole('button', { name: 'Approve change' })).toBeNull();

      remount('/finance?tab=total', 'Executive');
      click('Approve change');
      /* XC-004: the decision is confirmed first. */
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve change' }));
      expect(screen.getByTestId('total-amount')).toHaveTextContent(fmtAmount(next, 'USD'));
      expect(screen.getByTestId('total-pct')).toHaveTextContent(`${nextPct.toFixed(1)}%`);
    });

    it('lets the finance partner model a change without saving it', () => {
      mount('/finance?tab=total', 'Executive');
      expect(screen.getByText('Model a change')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Send to the CFO' })).toBeNull();
      type('Percentage of revenue', String(nextPct));
      expect(screen.getAllByTestId('impact-row')).toHaveLength(3);
      expect(view.changes).toHaveLength(seed.totalChanges.length);
    });

    it('SC-14: the enterprise allocates within the total, and the CMO cannot', () => {
      mount('/finance?tab=total');
      expect(screen.queryByRole('button', { name: 'Set allocations' })).toBeNull();
      remount('/finance?tab=total', 'Executive');
      click('Set allocations');
      const brand = db.brands[0];
      const label = `${brand.name} (${currency(brand.id)})`;
      type(label, '999999999');
      click('Save allocations');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent('total');
      expect(view.allocations.find((a) => a.brandId === brand.id)?.amount).toBe(seed.allocations.find((a) => a.brandId === brand.id)?.amount);
      const raised = (seed.allocations.find((a) => a.brandId === brand.id)?.amount ?? 0) + 1000;
      type(label, String(raised));
      click('Save allocations');
      expect(view.allocations.find((a) => a.brandId === brand.id)?.amount).toBe(raised);
    });

    it('scenario coverage: shows the pipeline and revenue basis, per brand and product, with the enterprise pool', () => {
      mount('/finance?tab=total');
      const b2b = edb.brandProfiles.find((b) => b.businessModel === 'B2B')?.brandId as string;
      const b2c = edb.brandProfiles.find((b) => b.businessModel === 'B2C')?.brandId as string;
      expect(row('finance-allocations', b2b)).toHaveTextContent('Pipeline-based');
      expect(row('finance-allocations', b2c)).toHaveTextContent('Revenue share');
      expect(screen.getByTestId('enterprise-pool')).toHaveTextContent('Held by the enterprise');
      expect(screen.getByRole('link', { name: 'Open the pool' })).toHaveAttribute('href', '/programs?tab=reallocation');
      expect(screen.getAllByTestId('finance-products-row').length).toBeGreaterThan(db.brands.length - 1);
    });
  });

  describe('FR-X8.03 forecast', () => {
    const outlookOf = (rows: readonly ForecastRow[]) =>
      forecastTotal(lines.map((l) => forecastLine(l, rows.find((r) => r.lineId === l.id), seed.moves, sources))).outlook;

    it('shows a total equal to the sum of its lines, and it stays equal after an edit', () => {
      const target = lines.find((l) => l.status === 'Approved' && l.source === 'Plan') as BudgetLine;
      const month = openMonths()[0];
      mount('/finance?tab=forecast', 'Executive');
      expect(screen.getByTestId('forecast-total')).toHaveTextContent(fmtAmount(outlookOf(seed.forecast), 'USD'));
      expect(screen.getByText(`Equals the sum of ${lines.length} lines`)).toBeInTheDocument();
      expect(within(tile('Forecast outlook')).getByText(fmtAmount(outlookOf(seed.forecast), 'USD'))).toBeInTheDocument();

      fireEvent.click(within(row('finance-forecast', target.id)).getByRole('button', { name: `Edit forecast for ${target.name}` }));
      const label = `Aug (${currency(target.brandId)})`;
      type(label, '500000');
      click('Save forecast');
      const updated = outlookOf(view.forecast);
      expect(updated).not.toBe(outlookOf(seed.forecast));
      expect(view.forecast.find((r) => r.lineId === target.id)?.months[month]).toBe(heldAmount(500_000, currency(target.brandId)));
      expect(screen.getByTestId('forecast-total')).toHaveTextContent(fmtAmount(updated, 'USD'));
      expect(within(tile('Forecast outlook')).getByText(fmtAmount(updated, 'USD'))).toBeInTheDocument();
      expect(screen.getByText(`Equals the sum of ${lines.length} lines`)).toBeInTheDocument();
    });

    it('shows forecast, actual and variance by month, with open months marked', () => {
      mount('/finance?tab=forecast');
      expect(screen.getByTestId('forecast-total-Forecast')).toBeInTheDocument();
      expect(within(screen.getByTestId('forecast-total-Actual')).getAllByText('Open')).toHaveLength(openMonths().length);
      expect(within(screen.getByTestId('forecast-total-Variance')).getAllByText('Open')).toHaveLength(openMonths().length);
      pick('Month columns show', 'Variance');
      expect(within(row('finance-forecast', lines[0].id)).getAllByText('Open')).toHaveLength(openMonths().length);
    });

    it('gives a budget owner the forecast of held brands only', () => {
      mount('/finance?tab=forecast', 'CMO');
      expect(screen.queryByRole('button', { name: /^Edit forecast/ })).toBeNull();
      remount('/finance?tab=forecast', 'Campaign Manager');
      expect(rowIds('finance-forecast')).toEqual(lines.filter((l) => held.includes(l.brandId)).map((l) => l.id));
      /* FIN-009: a draft holds no forecast, so it offers none to edit. */
      const approvedHeld = lines.filter((l) => held.includes(l.brandId) && l.status === 'Approved');
      expect(screen.getAllByRole('button', { name: /^Edit forecast/ })).toHaveLength(approvedHeld.length);
    });
  });

  describe('FR-X8.04 reallocation and SC-14', () => {
    const budget = (id: string) => fmtAmount(lineBudget(lines.find((l) => l.id === id) as BudgetLine, seed.moves).current, currency((lines.find((l) => l.id === id) as BudgetLine).brandId));
    const after = (moves: readonly BudgetMove[], id: string) => lineBudget(lines.find((l) => l.id === id) as BudgetLine, moves).current;

    it('FR-X8.04: routes a move above the limit to the CFO, and nothing changes until it is approved', () => {
      const source = lines.find((l) => l.id === cfoMove.sourceLineId) as BudgetLine;
      const target = lines.find((l) => l.id === cfoMove.targetLineId) as BudgetLine;
      const room = lineAvailable(source, seed.moves, sources);
      const amount = limit + 1000;
      expect(room).toBeGreaterThan(amount);
      const c = currency(source.brandId);
      const typed = Math.round(amount / usdPerUnit(c));

      mount('/finance?tab=reallocation');
      click('Propose move');
      pick('From line', lineLabel(source));
      pick('To line', lineLabel(target));
      type(`Amount (${c})`, String(typed));
      type('Reason', 'Move weight to the stronger line.');
      expect(screen.getByTestId('move-route')).toHaveTextContent('Needs CFO approval. It is not applied until then');
      click('Send move');
      const made = view.moves.find((m) => m.reason === 'Move weight to the stronger line.') as BudgetMove;
      expect(made).toMatchObject({ status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }] });
      expect(made.appliedOn).toBeUndefined();
      expect(row('finance-moves', made.id)).toHaveTextContent('In approval');
      expect(after(view.moves, source.id)).toBe(after(seed.moves, source.id));
      expect(after(view.moves, target.id)).toBe(after(seed.moves, target.id));

      remount('/finance', 'CMO');
      expect(budgetCell(source.id)).toContain(budget(source.id));
      expect(budgetCell(target.id)).toContain(budget(target.id));

      remount('/finance?tab=reallocation', 'Executive');
      fireEvent.click(screen.getByRole('button', { name: `Approve ${made.id} as CFO` }));
      /* XC-004: the approval is confirmed in a dialog naming the move. */
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: /^Approve/ }));
      expect(view.moves.find((m) => m.id === made.id)).toMatchObject({ status: 'Applied', appliedOn: TODAY });
      expect(after(view.moves, source.id)).toBe(after(seed.moves, source.id) - made.amount);
      expect(after(view.moves, target.id)).toBe(after(seed.moves, target.id) + made.amount);
    });

    it('applies a small move inside a brand at once', () => {
      const source = lines.find((l) => l.id === cfoMove.sourceLineId) as BudgetLine;
      const target = lines.find((l) => l.id === cfoMove.targetLineId) as BudgetLine;
      const c = currency(source.brandId);
      mount('/finance?tab=reallocation');
      click('Propose move');
      pick('From line', lineLabel(source));
      pick('To line', lineLabel(target));
      type(`Amount (${c})`, '1000');
      type('Reason', 'A small top-up.');
      expect(screen.getByTestId('move-route')).toHaveTextContent('applies at once');
      click('Send move');
      expect(view.moves.find((m) => m.reason === 'A small top-up.')).toMatchObject({ status: 'Applied', appliedOn: TODAY });
    });

    /* FIN-002 replaced "waits for the enterprise": the CFO decides a move between brands. */
    it('SC-14: a move between two brands waits for the CFO, and only then changes the figures', () => {
      const source = brandMove.sourceBrandId;
      const target = brandMove.targetBrandId;
      const allocationText = (brandId: string) => fmtAmount(allocationOf(brandId, seed.allocations, seed.moves), currency(brandId));
      mount('/finance?tab=reallocation', 'Campaign Manager');
      expect(row('finance-moves', brandMove.id)).toHaveTextContent('CFO approval: pending');
      expect(screen.queryByRole('button', { name: `Approve ${brandMove.id} as CFO` })).toBeNull();

      remount('/finance?tab=total', 'Executive');
      expect(row('finance-allocations', source)).toHaveTextContent(allocationText(source));
      expect(row('finance-allocations', target)).toHaveTextContent(allocationText(target));

      remount('/finance?tab=reallocation', 'Executive');
      fireEvent.click(screen.getByRole('button', { name: `Approve ${brandMove.id} as CFO` }));
      /* XC-004: the approval is confirmed in a dialog naming the move. */
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: /^Approve/ }));
      expect(view.moves.find((m) => m.id === brandMove.id)?.status).toBe('Applied');

      remount('/finance?tab=total', 'Executive');
      expect(row('finance-allocations', source)).toHaveTextContent(fmtAmount(allocationOf(source, seed.allocations, seed.moves) - brandMove.amount, currency(source)));
      expect(row('finance-allocations', target)).toHaveTextContent(fmtAmount(allocationOf(target, seed.allocations, seed.moves) + brandMove.amount, currency(target)));
      expect(after(view.moves, brandMove.sourceLineId)).toBe(after(seed.moves, brandMove.sourceLineId) - brandMove.amount);
    });

    it('needs a reason to reject, and a rejected move changes nothing', () => {
      mount('/finance?tab=reallocation', 'Executive');
      fireEvent.click(screen.getByRole('button', { name: `Reject ${cfoMove.id} as CFO` }));
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Reject move' }));
      expect(within(dialog()).getByText('Give the reason for rejecting this.')).toBeInTheDocument();
      expect(view.moves.find((m) => m.id === cfoMove.id)?.status).toBe('In approval');
      type('Reason', 'Not this quarter.');
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Reject move' }));
      expect(view.moves.find((m) => m.id === cfoMove.id)?.status).toBe('Rejected');
      expect(after(view.moves, cfoMove.sourceLineId)).toBe(after(seed.moves, cfoMove.sourceLineId));
    });

    it('blocks a move out of the test reserve, naming the rule, and writes nothing', () => {
      const reserve = lines.find((l) => l.category === 'Reserve') as BudgetLine;
      const target = lines.find((l) => l.brandId === reserve.brandId && l.category !== 'Reserve' && l.status === 'Approved') as BudgetLine;
      mount('/finance?tab=reallocation');
      click('Propose move');
      pick('From line', lineLabel(reserve));
      pick('To line', lineLabel(target));
      type(`Amount (${currency(reserve.brandId)})`, '100');
      type('Reason', 'Trying to take reserve money.');
      expect(screen.getByTestId('move-rule-error')).toHaveTextContent('Reserve stays with tests');
      expect(screen.queryByTestId('move-route')).toBeNull();
      click('Send move');
      expect(view.moves).toHaveLength(seed.moves.length);
      expect(dialog()).toBeInTheDocument();
    });

    it('lets the CFO add and turn off a rule, and the CMO neither', () => {
      mount('/finance?tab=reallocation');
      expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull();
      remount('/finance?tab=reallocation', 'Executive');
      click('Add rule');
      click('Save rule');
      expect(within(dialog()).getByRole('alert')).toBeInTheDocument();
      type('Rule name', 'Performance to brand');
      type('Approval limit (USD)', '20000');
      type('What this rule is for', 'A tighter limit.');
      click('Save rule');
      const added = view.rules.find((r) => r.name === 'Performance to brand') as ReallocationRule;
      expect(added).toMatchObject({ id: 'RUL-004', limit: 20_000, active: true });
      click('Turn off Performance to brand');
      /* Report R20: turning a rule off says why, in the shared confirm. */
      const confirm = screen.getByTestId('decision-confirm');
      fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Replaced by a tighter rule.' } });
      fireEvent.click(within(confirm).getByRole('button', { name: 'Turn off' }));
      expect(view.rules.find((r) => r.id === added.id)?.active).toBe(false);
    });

    it('SC-04: masks the far side of a move on a brand the owner does not hold, in the export too', () => {
      expect(held).toContain(brandMove.sourceBrandId);
      expect(held).not.toContain(brandMove.targetBrandId);
      const hiddenName = lines.find((l) => l.id === brandMove.targetLineId)?.name as string;
      mount('/finance?tab=reallocation', 'Campaign Manager');
      const cells = row('finance-moves', brandMove.id);
      expect(within(cells).getByText('Restricted')).toBeInTheDocument();
      expect(cells).not.toHaveTextContent(hiddenName);
      fireEvent.click(screen.getAllByRole('button', { name: /Export CSV/ })[0]);
      const [, rows] = exportCsv.mock.calls[0] as [string, Record<string, unknown>[]];
      expect(rows.find((r) => r.Move === brandMove.id)?.To).toBe('Restricted');
      expect(JSON.stringify(rows)).not.toContain(hiddenName);
    });
  });

  describe('FR-X8.05 spend tracking', () => {
    const flagged = lines.find((l) => lineFlags(l, sources).unreconciledMonths.length > 0) as BudgetLine;
    const month = lineFlags(flagged, sources).unreconciledMonths[0];

    it('flags the difference on the budget line itself', () => {
      mount('/finance');
      expect(within(row('finance-lines', flagged.id)).getByRole('button', { name: new RegExp(`SAP difference in ${month}`) })).toHaveTextContent('Unreconciled');
      const clean = lines.find((l) => !lineFlags(l, sources).flagged) as BudgetLine;
      expect(within(row('finance-lines', clean.id)).queryByText('Unreconciled')).toBeNull();
      expect(within(tile('Approved lines')).getByText('Off track')).toBeInTheDocument();
    });

    it('shows committed and actual spend, the SAP figure and the difference, labelled simulated', () => {
      mount('/finance?tab=spend');
      const r = spendRow(flagged, month, sources);
      const shown = row('finance-spend', flagged.id);
      expect(shown).toHaveTextContent('Unreconciled');
      expect(shown).toHaveTextContent(fmtAmount(r.reconciliation.sap, currency(flagged.brandId)));
      expect(screen.getByText('SAP and media feeds')).toBeInTheDocument();
      expect(within(screen.getByTestId('month-strip')).getAllByText('Reconciled').length).toBeGreaterThan(0);
      expect(within(screen.getByTestId('month-strip')).getAllByText('Unreconciled')).toHaveLength(1);
    });

    it('FIN-009: shows every draft at nothing committed, with no unapproved-PO flag', () => {
      mount('/finance?tab=spend');
      for (const draft of lines.filter((l) => l.status === 'Draft')) {
        const cells = within(row('finance-spend', draft.id)).getAllByRole('cell').map((c) => c.textContent);
        expect(cells.filter((c) => c === fmtAmount(0, currency(draft.brandId))).length, draft.id).toBeGreaterThanOrEqual(2);
      }
      expect(screen.queryByText(/PO raised against an unapproved line/)).toBeNull();
    });

    it('clears the flag when the actuals match SAP, as a reload in Planning would', () => {
      const put = sources.extract.filter((r) => r.planLineId === flagged.planLineId && r.period === month);
      const fixed = planning.planLines.map((p) => (p.id === flagged.planLineId ? { ...p, actuals: { ...p.actuals, [month]: sum(put.map((r) => r.amount)) } } : p));
      expect(lineFlags(flagged, { ...sources, planLines: fixed }).unreconciledMonths).toEqual([]);
    });

    it('runs the month for finance only, and the flag survives the run', () => {
      mount('/finance?tab=spend', 'CMO');
      expect(screen.queryByRole('button', { name: /Run reconciliation/ })).toBeNull();
      remount('/finance?tab=spend', 'Executive');
      click(/Run reconciliation/);
      const run = view.runs.find((r) => r.period === month) as ReconciliationRun;
      expect(run.flaggedLineIds).toEqual([flagged.id]);
      expect(run.runByStakeholderId).toBe(db.stakeholders.find((s) => s.role === 'Executive')?.id);
      expect(screen.queryByRole('button', { name: /Run reconciliation/ })).toBeNull();
      expect(within(screen.getByTestId('month-strip')).getAllByText('Unreconciled')).toHaveLength(1);
    });

    it('moves between months and the year to date', () => {
      mount('/finance?tab=spend');
      pick('Period', 'Year to date');
      expect(row('finance-spend', flagged.id)).toHaveTextContent(fmtAmount(spendRow(flagged, 'YTD', sources).reconciliation.actual, currency(flagged.brandId)));
    });

    it('shows the high invoice above tolerance', () => {
      const high = invoiceRows(lines, sources).find((r) => r.flagged);
      mount('/finance?tab=spend');
      expect(row('finance-invoices', high?.id as string)).toHaveTextContent('Above tolerance');
    });
  });

  describe('FR-X8.06 reserve tracking', () => {
    const input = reserveInputFor(pack, seed);
    const brand = db.brands.find((b) => b.id === blocked.brandId) as (typeof db.brands)[number];
    const c = currency(blocked.brandId);
    const openTest = reserveTestOptions(blocked.brandId, loop.tests, seed.reserveSpends)[0];

    it('shows used, committed, remaining and the hit rate', () => {
      mount('/finance?tab=reserve');
      const position = reservePosition(blocked.brandId, input);
      const shown = row('finance-reserve', blocked.brandId);
      for (const value of [position.budget, position.used, position.committed, position.remaining]) {
        expect(shown).toHaveTextContent(fmtAmount(value, c));
      }
      expect(shown).toHaveTextContent(position.hitRatePct === null ? 'No data' : `${position.hitRatePct.toFixed(1)}%`);
      const totals = reserveTotals(db.brands.map((b) => reservePosition(b.id, input)), loop.tests, input.directionOf);
      expect(screen.getByTestId('reserve-Hit rate')).toHaveTextContent(`${totals.hitRatePct?.toFixed(1)}%`);
      expect(screen.getByTestId('reserve-Used')).toHaveTextContent(fmtAmount(totals.used, 'USD'));
    });

    it('blocks spend with no linked test: nothing posts and no figure moves', () => {
      mount('/finance?tab=reserve');
      const used = screen.getByTestId('reserve-Used').textContent;
      click('Record spend');
      pick('Brand', brand.name);
      type(`Amount (${c})`, '500');
      type('What it pays for', 'Agency fieldwork');
      click('Post spend');
      expect(within(dialog()).getByRole('alert')).toHaveTextContent(NO_TEST_ERROR);
      expect(view.spends).toHaveLength(seed.reserveSpends.length);
      expect(screen.getByLabelText('What it pays for')).toHaveValue('Agency fieldwork');
      expect(screen.getByTestId('reserve-Used').textContent).toBe(used);
    });

    it('posts spend with a linked test, and the money moves from committed to used', () => {
      const before = reservePosition(blocked.brandId, input);
      mount('/finance?tab=reserve');
      click('Record spend');
      pick('Brand', brand.name);
      pick('Linked test', new RegExp(openTest.name));
      type(`Amount (${c})`, '100');
      type('What it pays for', 'Agency fieldwork');
      click('Post spend');
      const made = view.spends.find((s) => s.description === 'Agency fieldwork') as ReserveSpend;
      expect(made).toMatchObject({ status: 'Posted', testId: openTest.id });
      const after = reservePosition(blocked.brandId, { ...input, spends: view.spends });
      expect(after.used).toBe(before.used + made.amount);
      expect(after.committed).toBe(before.committed - made.amount);
      expect(after.remaining).toBe(before.remaining);
    });

    it('holds the seeded posting back until a test is linked', () => {
      const before = reservePosition(blocked.brandId, input);
      mount('/finance?tab=reserve');
      expect(row('finance-reserve-spends', blocked.id)).toHaveTextContent('No linked test');
      expect(row('finance-reserve-spends', blocked.id)).toHaveTextContent('Blocked');
      click(`Link a test to ${blocked.id}`);
      click('Link and post');
      expect(within(dialog()).getByText(NO_TEST_ERROR)).toBeInTheDocument();
      expect(view.spends.find((s) => s.id === blocked.id)?.status).toBe('Blocked');
      pick('Linked test', new RegExp(openTest.name));
      click('Link and post');
      expect(view.spends.find((s) => s.id === blocked.id)).toMatchObject({ status: 'Posted', testId: openTest.id });
      expect(reservePosition(blocked.brandId, { ...input, spends: view.spends }).used).toBe(before.used + blocked.amount);
    });

    it('offers the owner the reserve of held brands only', () => {
      mount('/finance?tab=reserve', 'Campaign Manager');
      expect(rowIds('finance-reserve').sort()).toEqual([...held].sort());
    });
  });

  describe('SC-04 data isolation', () => {
    it('shows a brand-scoped owner no figure that spans other brands', () => {
      mount('/finance?tab=total', 'Campaign Manager');
      expect(within(tile('Total budget')).getByText('Restricted')).toBeInTheDocument();
      expect(screen.queryByTestId('total-amount')).toBeNull();
      expect(screen.queryByTestId('total-impact')).toBeNull();
      expect(rowIds('finance-allocations').sort()).toEqual([...held].sort());
      expect(within(screen.getByTestId('enterprise-pool')).getAllByText('Restricted')).toHaveLength(2);
      expect(document.body).not.toHaveTextContent(hiddenBrand?.name as string);
    });
  });
});
