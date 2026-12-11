/**
 * XC-007, BUDG-001, BUDG-002 and SCORE-002 on Meridian (EUR at the company's configured
 * rate). One budget book, read from the finance lines after applied moves, gives /finance,
 * /budget, the Command center utilization tile and the Scorecard the same figures.
 */

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import {
  REFORECAST_REFUSAL, bookLinesIn, brandAllocated, brandCommitted, budgetBook, campaignAllocation, campaignCommitted,
  canReforecast, decideReforecast, decideReforecastRequest, reforecastNotices, scopeTotal, unitPlan, type BookScope, type UnitPlan,
} from '@/data/enterprise/budgetBook';
import {
  FINANCE_COLLECTIONS, getFinanceSeed, liveLines, planningRevenue, standingPct, totalFromPct, type BudgetMove,
} from '@/data/enterprise/finance';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { getPackDB } from '@/data/seed';
import type { AppRole, Budget, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency } from '@/lib/format';
import { currencySymbol, shownToHeld, HELD_CURRENCY } from '@/lib/money';
import { MODULE_RIGHTS } from '@/lib/roleMatrix';
import { orgRoleHas } from '@/lib/orgRoles';
import BudgetPage from '@/pages/BudgetPage';
import CommandCenter from '@/pages/CommandCenter';
import ScorecardPage from '@/pages/ScorecardPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getFinanceSeed(PACK);
const planning = getPlanningSeed(PACK);
const lines = liveLines(seed.lines, planning.planLines);
const financeTotal = totalFromPct(planningRevenue(getEnterpriseDB().cascadeNodes, new Map()), standingPct(seed.totalChanges));
const bookWith = (moves: readonly BudgetMove[] = seed.moves, budgets: readonly Pick<Budget, 'businessUnitId' | 'reforecast'>[] = db.budgets) =>
  budgetBook({ lines, moves, commitments: planning.commitments, total: financeTotal, budgets });
const UNITS = db.businessUnits.map((u) => u.id);
const WHOLE: BookScope = {};
/** A euro amount typed on screen, as held. */
const held = (euros: number) => shownToHeld(euros, HELD_CURRENCY);

const applied = (id: string, sourceLineId: string, targetLineId: string, amount: number): BudgetMove => {
  const source = lines.find((l) => l.id === sourceLineId)!;
  const target = lines.find((l) => l.id === targetLineId)!;
  return {
    id, sourceLineId, targetLineId, sourceBrandId: source.brandId, targetBrandId: target.brandId, amount,
    reason: 'Test', ruleId: seed.rules[0].id, status: 'Applied', approvals: [], proposedOn: '2026-10-01',
    proposedByStakeholderId: 'STK-001', appliedOn: '2026-10-02',
  };
};
/* MOV-004: €50,000 from Sparkle Dish Multi-buy Season — India (Home Care) to Glow Pure
   Lightweight Serum Launch — India (Beauty & Personal Care). */
const MOV_004 = applied('MOV-904', 'BGL-001', 'BGL-007', held(50_000));

/**
 * Report R26: a reforecast carries a reason, and beyond the limit the CFO approves it. The
 * patch the plan ends on, whichever path it took.
 */
const reforecastPatch = (plan: UnitPlan, amount: number): Partial<Budget> => {
  const decision = decideReforecast({ role: 'CMO', plan, amount, actorId: 'STK-001', at: '2026-10-31T23:59:59Z', reason: 'Home Care relaunch needs more media.' });
  if (decision.ok === false) throw new Error(decision.error);
  if (!decision.pending) return decision.patch;
  const approved = decideReforecastRequest({
    role: 'Executive', request: decision.patch.reforecastRequest!, decision: 'Approved', actorId: 'STK-005', at: '2026-10-31T23:59:59Z',
  });
  if (approved.ok === false) throw new Error(approved.error);
  return approved.patch;
};
/* €60,000 from Hearth Tea (Foods & Refreshment) to Glow Pure (Beauty & Personal Care). */
const CROSS_BU = applied('MOV-960', 'BGL-014', 'BGL-007', held(60_000));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('XC-007 / BUDG-001: one book, read from the finance lines after moves', () => {
  it('reads the company total budget /finance shows, in euros', () => {
    expect(activeDemoPackId()).toBe(PACK);
    const total = scopeTotal(bookWith(), WHOLE, UNITS);
    expect(total.isCompanyTotal).toBe(true);
    expect(total.planned).toBe(financeTotal);
    expect(fmtCurrency(total.planned)).toBe('€3,876,751');
  });

  it('defines committed once: purchase orders plus media bookings on the line', () => {
    const book = bookWith();
    const festive = lines.find((l) => l.campaignId === 'CMP-015')!;
    const expected = planning.commitments.filter((c) => c.planLineId === festive.planLineId).reduce((s, c) => s + c.amount, 0);
    expect(campaignCommitted(book, 'CMP-015')).toBe(expected);
    expect(fmtCurrency(campaignCommitted(book, 'CMP-015'))).toBe('€154,062');
    expect(fmtCurrency(campaignAllocation(book, 'CMP-015') ?? 0)).toBe('€168,067');
    expect(Math.round(((campaignCommitted(book, 'CMP-015') / (campaignAllocation(book, 'CMP-015') ?? 1)) * 1000)) / 10).toBe(91.7);
  });

  it('moves BU plans by the amount of an applied cross-BU move, and keeps the company total', () => {
    const before = bookWith();
    const after = bookWith([...seed.moves, CROSS_BU]);
    expect(unitPlan(after, 'BU-BPC', WHOLE).planned - unitPlan(before, 'BU-BPC', WHOLE).planned).toBeCloseTo(held(60_000));
    expect(unitPlan(after, 'BU-FR', WHOLE).planned - unitPlan(before, 'BU-FR', WHOLE).planned).toBeCloseTo(-held(60_000));
    expect(scopeTotal(after, WHOLE, UNITS).planned).toBe(financeTotal);
  });

  it('reads MOV-004 on the campaign lines and the BU plans; a move waiting on a person changes nothing', () => {
    const before = bookWith();
    const after = bookWith([...seed.moves, MOV_004]);
    expect(campaignAllocation(after, 'CMP-001')! - campaignAllocation(before, 'CMP-001')!).toBeCloseTo(-held(50_000));
    expect(campaignAllocation(after, 'CMP-002')! - campaignAllocation(before, 'CMP-002')!).toBeCloseTo(held(50_000));
    expect(unitPlan(after, 'BU-HC', WHOLE).planned - unitPlan(before, 'BU-HC', WHOLE).planned).toBeCloseTo(-held(50_000));
    const pending = bookWith([...seed.moves, { ...MOV_004, status: 'In approval' }]);
    expect(campaignAllocation(pending, 'CMP-001')).toBe(campaignAllocation(before, 'CMP-001'));
  });

  it('gives a region view its campaign and request lines, not the brand-wide test reserve, and names no company total', () => {
    const book = bookWith();
    const india: BookScope = { limited: true, regionLimited: true };
    const inScope = bookLinesIn(book, india);
    expect(inScope.some((l) => l.kind === 'Reserve')).toBe(false);
    expect(inScope.some((l) => l.kind === 'Request')).toBe(true);
    const total = scopeTotal(book, { ...india, regionId: 'REG-IN' }, UNITS);
    expect(total.isCompanyTotal).toBe(false);
    expect(total.planned).toBe(total.summary.amount.Campaign + total.summary.amount.Request);
    /* Report R59 (merged): a request carries its idea's market, so the India request lines
       (BGL-017, BGL-018) now name REG-IN too. They count under Request, not Campaign. */
    const indiaLines = lines.filter((l) => l.regionIds.includes('REG-IN'));
    expect(total.summary.amount.Request).toBe(
      indiaLines.filter((l) => !l.campaignId && l.source !== 'Reserve').reduce((s, l) => s + l.amount, 0),
    );
    expect(total.summary.amount.Campaign).toBe(
      indiaLines.filter((l) => l.campaignId).reduce((s, l) => s + l.amount, 0) + seed.moves.filter((m) => m.status === 'Applied' && m.targetLineId === 'BGL-001').reduce((s, m) => s + m.amount, 0) - seed.moves.filter((m) => m.status === 'Applied' && m.sourceLineId === 'BGL-001').reduce((s, m) => s + m.amount, 0),
    );
  });
});

describe('BUDG-002: only the CMO reforecasts, and the figure shows', () => {
  const plan = unitPlan(bookWith(), 'BU-HC', WHOLE);

  it('refuses every role but the CMO in the rule, the matrix and the org rights', () => {
    for (const role of ['Regional Retail Manager', 'Platform Admin', 'Finance Analyst', 'VP of Retail', 'Executive'] as AppRole[]) {
      expect(canReforecast(role)).toBe(false);
      expect(decideReforecast({ role, plan, amount: held(1_000_000), actorId: 'X', at: '2026-10-31T23:59:59Z' })).toEqual({ ok: false, error: REFORECAST_REFUSAL });
    }
    expect(canReforecast('CMO')).toBe(true);
    expect(MODULE_RIGHTS.budget.edit).toEqual(['CMO']);
    expect(orgRoleHas('Regional Retail Manager', 'budget', 'E')).toBe(false);
  });

  it('holds the reforecast over the lines, so the plan reads it and a later move still moves it', () => {
    const patch = reforecastPatch(plan, held(1_000_000));
    const decision = { patch };
    const budgets = db.budgets.map((b) => (b.businessUnitId === 'BU-HC' ? { ...b, ...patch } : b));
    const book = bookWith(seed.moves, budgets);
    expect(fmtCurrency(unitPlan(book, 'BU-HC', WHOLE).planned)).toBe('€1,000,000');
    expect(scopeTotal(book, WHOLE, UNITS).planned - financeTotal).toBeCloseTo(held(1_000_000) - plan.planned);
    const moved = bookWith([...seed.moves, MOV_004], budgets);
    expect(unitPlan(moved, 'BU-HC', WHOLE).planned).toBeCloseTo(held(1_000_000) - held(50_000));
    expect(decision.patch.reforecast?.previous).toBe(plan.planned);
  });

  it('tells the finance analyst and the Home Care brand manager, never the CMO', () => {
    const notices = reforecastNotices({
      budget: { id: 'BUD-001', businessUnitId: 'BU-HC' },
      unitBrandIds: [...new Set(db.campaigns.filter((c) => c.businessUnitId === 'BU-HC').map((c) => c.brandId))],
      message: 'm', people: routablePeople(), actorId: 'STK-001', at: '2026-10-31T23:59:59Z',
    });
    const names = notices.map((n) => routablePeople().find((p) => p.id === n.recipientStakeholderId)?.name);
    expect(names).toContain('Marketing Finance Analyst, Meridian');
    expect(names).toContain('Brand Manager, Home Care');
    expect(names).not.toContain('Brand Manager, Beauty & Personal Care');
    expect(names).not.toContain('Chief Marketing Officer, Meridian');
    expect(names).not.toContain('Head of Brand, Meridian');
  });
});

describe('/budget on Meridian', () => {
  it('shows the CMO the /finance total budget and a Reforecast per business unit', async () => {
    mountPage(BudgetPage, '/budget', 'CMO');
    expect((await screen.findByTestId('budget-total', {}, { timeout: 5000 })).textContent).toBe('€3,876,751');
    expect(screen.getByText('Total budget')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Reforecast/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\$/)).toBeNull();
  });

  it('gives the Regional Retail Manager no Reforecast, and a planned figure that names India', async () => {
    mountPage(BudgetPage, '/budget', 'Regional Retail Manager');
    await screen.findByTestId('budget-total', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Reforecast/ })).toBeNull();
    expect(screen.getByText('Total planned')).toBeInTheDocument();
    expect(screen.getByText(/^India: /)).toBeInTheDocument();
  });

  it('moves the BU cards by an applied cross-BU move, and the total stays the /finance total', async () => {
    const before = bookWith();
    storeRows(FINANCE_COLLECTIONS.moves, [...seed.moves, CROSS_BU]);
    mountPage(BudgetPage, '/budget', 'CMO');
    expect((await screen.findByTestId('budget-total', {}, { timeout: 5000 })).textContent).toBe(fmtCurrency(financeTotal));
    expect(screen.getByTestId('planned-BU-BPC').textContent).toBe(fmtCurrency(unitPlan(before, 'BU-BPC', WHOLE).planned + held(60_000)));
    expect(screen.getByTestId('planned-BU-FR').textContent).toBe(fmtCurrency(unitPlan(before, 'BU-FR', WHOLE).planned - held(60_000)));
  });

  it('saves the CMO reforecast of Home Care to €1,000,000: the card and total change once decided and after reload, logged and notified', async () => {
    mountPage(BudgetPage, '/budget', 'CMO');
    await screen.findByTestId('budget-total', {}, { timeout: 5000 });
    const before = unitPlan(bookWith(), 'BU-HC', WHOLE).planned;
    const card = screen.getByTestId('planned-BU-HC').closest('.rounded-xl') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: /Reforecast/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`New planned amount (EUR)`, { exact: false })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '1000000' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: /Save reforecast/ }));
    });
    /* Report R26: confirmed with a reason; beyond the limit the CFO approves it before the plan moves. */
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Home Care relaunch needs more media.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Reforecast' }));
    const waiting = storedRows<Budget>('budgets').find((b) => b.businessUnitId === 'BU-HC')?.reforecastRequest;
    if (waiting) {
      expect(screen.getByTestId('planned-BU-HC').textContent).not.toBe('€1,000,000');
      cleanup();
      localStorage.setItem('marcomm-user', 'STK-005');
      mountPage(BudgetPage, '/budget', 'Executive');
      await screen.findByTestId('budget-total', {}, { timeout: 5000 });
      fireEvent.click(screen.getByRole('button', { name: 'Approve reforecast' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    }
    await waitFor(() => expect(screen.getByTestId('planned-BU-HC').textContent).toBe('€1,000,000'));
    const total = screen.getByTestId('budget-total');
    expect(total.textContent).toBe(fmtCurrency(financeTotal + held(1_000_000) - before));
    expect(screen.getByTestId('reforecast-log-BU-HC').textContent).toMatch(/^Reforecast by Chief Marketing Officer, Meridian on Oct 31, 2026: Home Care €[\d,]+ → €1,000,000/);

    const notified = storedRows<Notification>('notifications').filter((n) => n.subjectId === 'BUD-001');
    const recipients = notified.map((n) => routablePeople().find((p) => p.id === n.recipientStakeholderId)?.name);
    expect(recipients).toEqual(expect.arrayContaining(['Marketing Finance Analyst, Meridian', 'Brand Manager, Home Care']));

    cleanup();
    localStorage.removeItem('marcomm-user');
    mountPage(BudgetPage, '/budget', 'CMO');
    await screen.findByTestId('budget-total', {}, { timeout: 5000 });
    expect(screen.getByTestId('planned-BU-HC').textContent).toBe('€1,000,000');
  });
});

describe('XC-007: the Command center utilization tile reads the same book as /budget', () => {
  it('shows the CMO committed against the total budget, as the Budget page does, after a reforecast too', async () => {
    const plan = unitPlan(bookWith(), 'BU-HC', WHOLE);
    const patch = reforecastPatch(plan, held(1_000_000));
    const budgets = db.budgets.map((b) => (b.businessUnitId === 'BU-HC' ? { ...b, ...patch } : b));
    storeRows('budgets', budgets);
    mountPage(CommandCenter, '/dashboard', 'CMO');
    const expected = `${(scopeTotal(bookWith(seed.moves, budgets), WHOLE, UNITS).utilization * 100).toFixed(0)}%`;
    const sub = await screen.findByText('Committed vs total budget, All brands · All business units · All regions', {}, { timeout: 10_000 });
    const tile = sub.closest('[class*="rounded"]') as HTMLElement;
    expect(within(tile.parentElement ?? tile).getByText(expected)).toBeInTheDocument();
  });
});

describe('SCORE-002: the Scorecard shows committed and allocated money in euros', () => {
  it('reads Committed (€) and Allocated (€) from the book for each brand', async () => {
    mountPage(ScorecardPage, '/scorecard', 'CMO');
    const book = bookWith();
    expect(currencySymbol()).toBe('€');
    expect(await screen.findByRole('columnheader', { name: 'Committed (€)' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Allocated (€)' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Budget' })).toBeNull();
    /* The fix list gives €1,056,956. Since ADT-003 the plan also carries Sparkle Dish's programmatic,
       retail-media and social lines, and the brand's test reserve (part of its allocation) follows the
       plan, so it read €1,065,359; since WF-010 approved more programmatic and retail media for the
       plan's media bookings, €1,064,426; since CHAN-007 dropped account-based marketing from the
       Meridian register, €1,063,492. Recorded in docs/FIX_TRACKER.md. */
    expect(screen.getByTestId('allocated-BRD-001').textContent).toBe('€1,063,492');
    expect(screen.getByTestId('allocated-BRD-001').textContent).toBe(fmtCurrency(brandAllocated('BRD-001', seed.allocations, seed.moves, WHOLE) ?? 0));
    expect(screen.getByTestId('committed-BRD-001').textContent).toBe(fmtCurrency(brandCommitted(book, 'BRD-001', WHOLE)));
    /* The brand's committed figure is the sum of its campaign lines' committed on /budget. */
    const sparkle = db.campaigns.filter((c) => c.brandId === 'BRD-001').reduce((s, c) => s + campaignCommitted(book, c.id), 0);
    expect(brandCommitted(book, 'BRD-001', WHOLE)).toBe(sparkle);
  });
});
