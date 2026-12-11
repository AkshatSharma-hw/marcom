/**
 * P1/P2 wave, finance, budget and programs on Meridian (cpg): FIN-005, FIN-006, FIN-008,
 * FIN-011, FIN-012, FIN-014, FIN-015, FIN-016, FIN-017, FIN-020, FIN-021, BUDG-004 and PROG-005. The entries closed in earlier rounds keep their own tests (see the report).
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReservePostingWatcher } from '@/components/finance/ReservePostingWatcher';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { selectableChannels, getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import { percentShares } from '@/data/enterprise/channels';
import {
  FINANCE_COLLECTIONS, NO_BENCHMARK, OWN_LINE_REFUSAL, basisSummary, canManageActuals, canRunReconciliation, categoryTotals, draftBasis,
  financeModel, financeRoleNote, fmtAmount, getFinanceSeed, liveLines, recodeReservePosting, recodeTargets, reservePostingNotices,
  type BudgetLine, type ReserveSpend,
} from '@/data/enterprise/finance';
import { getPlanningSeed, type PlanningSettings, type SapSync } from '@/data/enterprise/planning';
import { buildReviewPack, getProgramsSeed, measureQualifier, personaOf, poolBalances, poolTotals } from '@/data/enterprise/programs';
import { getLoopSeed } from '@/data/enterprise/loop';
import { currencyOf } from '@/data/enterprise/scorecard';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency } from '@/lib/format';
import BudgetPage from '@/pages/BudgetPage';
import FinancePage from '@/pages/FinancePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const seed = getFinanceSeed(PACK);
const planning = getPlanningSeed(PACK);
const people = routablePeople(PACK);
const person = (name: string) => people.find((p) => p.name === name) as (typeof people)[number];
const financeAnalyst = person('Marketing Finance Analyst, Meridian');
const bmBeauty = person('Brand Manager, Beauty & Personal Care');
const LIMIT = getProgramsSeed(PACK).approvalLimit;
const SPARKLE = 'BRD-001';
const SILK = 'BRD-005';

const signInAs = (role: AppRole, personId?: string) => {
  if (personId) localStorage.setItem('marcomm-user', personId);
  else localStorage.removeItem('marcomm-user');
  return role;
};
const bell = (who: { id: string }, prefix: string) =>
  storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === who.id && n.id.startsWith(prefix));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FIN-006: the page role note matches the rules', () => {
  const NOTE =
    'The CFO is the Chief Executive, Meridian Consumer Group, who approves totals, lines and moves above €51,354 or between brands. The CMO proposes. A Campaign Manager raises lines on their brands; another budget owner of the brand or the CFO approves them. The Marketing Finance Analyst reconciles spend, reviews invoices and approves lines awaiting finance.';

  it('reads the exact sentence from the rules', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(financeRoleNote(LIMIT, db.stakeholders)).toBe(NOTE);
  });

  it('as Campaign Manager, the own draft line shows a disabled Approve with the inline reason; the header reads the note', async () => {
    const owner = db.stakeholders.find((s) => s.role === 'Campaign Manager') as (typeof db.stakeholders)[number];
    const brandId = owner.brandIds[0];
    const own: BudgetLine = {
      id: 'BGL-901', name: 'Own draft line', source: 'Manual', brandId, productId: '', businessUnitId: 'BU-HC', regionIds: [],
      channelId: seed.lines.find((l) => l.brandId === brandId && l.channelId)?.channelId ?? '', category: 'Performance', basis: 'Promotion',
      amount: 1000, status: 'Draft', ownerStakeholderId: owner.id, raisedByStakeholderId: owner.id, approverStakeholderId: '', approvedOn: '',
    };
    storeRows(FINANCE_COLLECTIONS.lines, [...seed.lines, own]);
    mountPage(FinancePage, '/finance?tab=structure', signInAs('Campaign Manager', owner.id));
    expect((await screen.findByTestId('finance-role-note')).textContent).toBe(NOTE);
    const row = screen.getAllByTestId('finance-lines-row').find((r) => r.getAttribute('data-row-id') === own.id) as HTMLElement;
    expect(within(row).getByRole('button', { name: `Approve ${own.name}` })).toBeDisabled();
    expect(within(row).getByText(OWN_LINE_REFUSAL)).toBeInTheDocument();
    expect(OWN_LINE_REFUSAL).toBe('You raised this line, so another approver must decide it.');
  });
});

describe('FIN-008 and FIN-017: the Finance Analyst reconciles and manages actuals on Spend tracking', () => {
  it('grants reconciliation and actuals to the Finance Analyst, not to the CMO', () => {
    expect(canRunReconciliation('Finance Analyst')).toBe(true);
    expect(canManageActuals('Finance Analyst')).toBe(true);
    expect(canRunReconciliation('CMO')).toBe(false);
    expect(canManageActuals('CMO')).toBe(false);
  });

  it('shows Run reconciliation, sets the tolerance and reloads actuals, with no link to /planning', async () => {
    mountPage(FinancePage, '/finance?tab=spend', signInAs('Finance Analyst', financeAnalyst.id));
    expect(await screen.findByRole('button', { name: 'Run reconciliation' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Reload actuals in Planning/ })).toBeNull();
    expect(document.querySelector('a[href="/planning"]')).toBeNull();

    fireEvent.change(screen.getByLabelText('Tolerance (%)'), { target: { value: '2.5' } });
    fireEvent.click(within(screen.getByTestId('spend-actuals-controls')).getByRole('button', { name: 'Set' }));
    /* Report R27: a tolerance change carries a reason and waits for a second finance person. */
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Retailer feeds settle a week late.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Send for approval' }));
    await waitFor(() => expect(storedRows<PlanningSettings>('planning.settings')[0]?.toleranceChanges?.[0]).toMatchObject({ pct: 2.5, status: 'Pending' }));
    expect(storedRows<PlanningSettings>('planning.settings')[0]?.tolerancePct).toBe(1);
    expect(screen.getByTestId('tolerance-pending')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reload actuals' }));
    await waitFor(() => expect(storedRows<SapSync>('planning.sapSyncs').some((s) => s.kind === 'Manual' && s.actorStakeholderId)).toBe(true));
  });

  it('shows the CMO the tolerance read-only, with no controls', async () => {
    mountPage(FinancePage, '/finance?tab=spend', signInAs('CMO'));
    expect(await screen.findByText(/Tolerance \d+\.\d%, set by finance\./)).toBeInTheDocument();
    expect(screen.queryByTestId('spend-actuals-controls')).toBeNull();
  });

  it('FIN-008: a plan line awaiting finance shows the Finance Analyst "Approve line" on Budget structure', async () => {
    mountPage(FinancePage, '/finance?tab=structure', signInAs('Finance Analyst', financeAnalyst.id));
    await screen.findAllByTestId('finance-lines-row');
    expect(screen.getAllByRole('button', { name: /^Approve / }).some((b) => b.textContent === 'Approve line')).toBe(true);
  });
});

describe('FIN-005: the pool tile shows what is available, of what was released', () => {
  it('reads both figures as Program review does, in €', async () => {
    const totals = poolTotals(poolBalances(getProgramsSeed(PACK).pool));
    expect(totals.released).toBeGreaterThan(totals.available);
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO'));
    const tile = await screen.findByTestId('pool-available');
    expect(screen.getByText('Available in the pool')).toBeInTheDocument();
    expect(tile.textContent).toContain(`${fmtCurrency(totals.available)} (of ${fmtCurrency(totals.released)} released by stopped programs and cancelled campaigns)`);
    expect(tile.textContent).toMatch(/^€/);
  });
});

describe('FIN-014: each tile says what it covers', () => {
  it('Approved lines names the test reserve and the drafts in it, and its target as the brand allocation', async () => {
    const lines = liveLines(seed.lines, planning.planLines);
    const reserve = categoryTotals(lines, seed.moves).Reserve;
    const drafts = lines.filter((l) => l.status !== 'Approved').length;
    mountPage(FinancePage, '/finance?tab=structure', signInAs('CMO'));
    const text = await screen.findByText(new RegExp(`^includes ${fmtCurrency(reserve).replace(/[.$]/g, '\\$&')} test reserve; ${drafts} requests? in draft`));
    expect(text.textContent).toMatch(/, of €[\d,]+ allocated to brands$/);
  });
});

describe('FIN-015 and FIN-016: Total and allocation', () => {
  it('claims no benchmark: no benchmark points and no benchmark feed', async () => {
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO'));
    expect((await screen.findByTestId('benchmark-source')).textContent).toBe(`${NO_BENCHMARK}. The share is set in the planning model.`);
    expect(screen.getByText('Benchmark').parentElement).toHaveTextContent(NO_BENCHMARK);
    expect(screen.queryByText('Against benchmark')).toBeNull();
    expect(screen.queryByText(/M1\.1/)).toBeNull();
    expect(screen.queryByText(/Marketing budget benchmark/)).toBeNull();
  });

  it('as VP of Retail the form area says who proposes', async () => {
    mountPage(FinancePage, '/finance?tab=total', signInAs('VP of Retail'));
    expect((await screen.findByTestId('total-proposer-note')).textContent).toMatch(/^Only the CMO proposes a change to the total\./);
    expect(screen.queryByRole('button', { name: 'Send to the CFO' })).toBeNull();
  });
});

describe('FIN-020: one rounding for a category share', () => {
  it('the Budget structure tile reads the Total model table’s share', async () => {
    const lines = liveLines(seed.lines, planning.planLines);
    const totals = categoryTotals(lines, seed.moves);
    const shares = percentShares([totals.Brand, totals.Performance, totals.Reserve]);
    mountPage(FinancePage, '/finance?tab=structure', signInAs('CMO'));
    const tile = await screen.findByTestId('category-Performance');
    expect(tile).toHaveTextContent(`${shares[1].toFixed(1)}% of approved lines in this scope`);
    cleanup();
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO'));
    fireEvent.change(await screen.findByLabelText('Percentage of revenue'), { target: { value: '9' } });
    const row = (await screen.findAllByTestId('impact-row')).find((r) => r.getAttribute('data-category') === 'Performance') as HTMLElement;
    expect(row).toHaveTextContent(`${shares[1].toFixed(1)}%`);
  });
});

describe('FIN-011 and FIN-012: CPG budget terms', () => {
  const model = businessModelOf(SPARKLE, edb);

  it('Sparkle Dish is "mixed" in the data set, but Meridian sells through retailers, so finance reads it as a consumer brand', () => {
    expect(model).toBe('mixed');
    expect(financeModel(model)).toBe('B2C');
    expect(financeModel('mixed', 'default')).toBe('mixed');
  });

  it('the add-line channel list holds no account-based or webinar channel, and the basis follows the category', () => {
    const offered = selectableChannels(getChannelCreativeSeed(PACK).channels, financeModel(model)).map((c) => c.name);
    expect(offered.length).toBeGreaterThan(0);
    /* CHAN-007 keeps Trade shows as a trade channel; FIN-011 allows the brand's trade channels. */
    expect(offered.filter((n) => /Account-based|Webinar|Analyst relations/i.test(n))).toEqual([]);
    expect(offered).toContain("Retail media");
    expect(draftBasis(model, 'Performance')).toBe('Promotion');
    expect(draftBasis(model, 'Brand')).toBe('Revenue share');
    expect(draftBasis(model, '')).toBe('Revenue share');
  });

  it('Add line for Sparkle Dish asks for the amount in EUR', async () => {
    mountPage(FinancePage, '/finance?tab=structure', signInAs('CMO'));
    fireEvent.click((await screen.findAllByRole('button', { name: /Add line/ }))[0]);
    expect(await screen.findByLabelText('Amount (EUR)')).toBeInTheDocument();
  });

  it('no seeded line has a Pipeline basis, and the basis summary has no pipeline', () => {
    expect(seed.lines.filter((l) => l.basis === 'Pipeline').map((l) => l.name)).toEqual([]);
    expect(seed.lines.find((l) => l.name === 'Test reserve, Sparkle Dish')?.basis).toBe('Revenue share');
    const summary = basisSummary(model, 1_000_000, 10_000_000, seed.lines.filter((l) => l.brandId === SPARKLE), seed.moves);
    expect(summary).toMatch(/^Revenue share: \d+\.\d% of revenue, \d+\.\d% of it on promotions$/);
  });

  it('nothing on /finance says Pipeline or Account-based', async () => {
    for (const tab of ['structure', 'total', 'spend', 'reserve']) {
      mountPage(FinancePage, `/finance?tab=${tab}`, signInAs('CMO'));
      await screen.findByTestId('finance-role-note');
      await waitFor(() => expect(document.body.textContent?.length).toBeGreaterThan(500));
      expect(document.body.textContent, tab).not.toMatch(/Pipeline|Account-based/);
      cleanup();
    }
  });
});

describe('FIN-021: a blocked reserve posting gets an owner and actions', () => {
  const blocked = seed.reserveSpends.find((s) => s.status === 'Blocked') as ReserveSpend;
  const money = (held: number, brandId: string) => fmtAmount(held, currencyOf([brandId], edb));
  const amount = money(blocked.amount, blocked.brandId);

  it('RSP-006 is Silk Hair’s, and only finance recodes it, to an approved Silk Hair line', () => {
    expect(blocked).toMatchObject({ id: 'RSP-006', brandId: SILK, testId: '' });
    const target = recodeTargets(blocked, seed.lines)[0];
    expect(target.brandId).toBe(SILK);
    expect(recodeReservePosting(blocked, target.id, { role: 'Campaign Manager', actorId: 'X', lines: seed.lines, note: 'n' }).ok).toBe(false);
    expect(recodeReservePosting(blocked, 'BGL-023', { role: 'Finance Analyst', actorId: 'X', lines: seed.lines, note: 'n' }).ok).toBe(false);
    const done = recodeReservePosting(blocked, target.id, { role: 'Finance Analyst', actorId: financeAnalyst.id, lines: seed.lines, note: 'Agency fee' });
    expect(done).toMatchObject({ ok: true, patch: { status: 'Recoded', lineId: target.id, settledByStakeholderId: financeAnalyst.id } });
  });

  it('tells the Silk Hair Brand Manager once that it was blocked', () => {
    const notices = reservePostingNotices([blocked], { people, money, lines: seed.lines, existingIds: new Set() });
    expect(notices.map((n) => [n.recipientStakeholderId, n.message])).toEqual([
      [bmBeauty.id, `RSP-006 ${amount} was blocked: no linked test; finance needs the test or a line.`],
    ]);
    expect(reservePostingNotices([blocked], { people, money, lines: seed.lines, existingIds: new Set(notices.map((n) => n.id)) })).toEqual([]);
  });

  it('as Finance Analyst, recode RSP-006: the status changes and the Brand Manager’s bell shows both lines', async () => {
    mountPage(FinancePage, '/finance?tab=reserve', signInAs('Finance Analyst', financeAnalyst.id), <ReservePostingWatcher />);
    await waitFor(() => expect(bell(bmBeauty, 'NTF-RSP-BLK-').map((n) => n.message)).toEqual([
      `RSP-006 ${amount} was blocked: no linked test; finance needs the test or a line.`,
    ]));
    const row = () => screen.getAllByTestId('finance-reserve-spends-row').find((r) => r.getAttribute('data-row-id') === 'RSP-006') as HTMLElement;
    expect(within(row()).getByRole('button', { name: 'Link a test to RSP-006' })).toBeInTheDocument();
    fireEvent.click(within(row()).getByRole('button', { name: 'Recode RSP-006 to a budget line' }));
    const dialog = await screen.findByRole('dialog');
    const target = recodeTargets(blocked, liveLines(seed.lines, planning.planLines))[0];
    fireEvent.click(within(dialog).getByRole('combobox'));
    fireEvent.click(screen.getAllByRole('option').find((o) => o.textContent === target.name) as HTMLElement);
    fireEvent.change(within(dialog).getByLabelText('Why it is recoded'), { target: { value: 'Agency fee for the Silk Hair launch' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recode' }));
    await waitFor(() => expect(storedRows<ReserveSpend>(FINANCE_COLLECTIONS.reserveSpends).find((s) => s.id === 'RSP-006')?.status).toBe('Recoded'));
    expect(within(row()).getByText('Recoded')).toBeInTheDocument();
    expect(bell(bmBeauty, 'NTF-RSP-SET-').map((n) => n.message)).toEqual([
      `RSP-006 ${amount} was recoded to ${target.name} by Marketing Finance Analyst, Meridian: Agency fee for the Silk Hair launch.`,
    ]);
  });
});

describe('BUDG-004: scenario comparison in one currency', () => {
  it('states the base plan in € at the company rate', () => {
    const base = db.budgetScenarios.find((s) => s.id === 'BSC-002');
    expect(base?.assumptions).toContain('Uplift 12.6%, spend below the €168,067 plan');
    expect(db.campaigns.find((c) => c.id === 'CMP-015')?.budgetAllocation).toBe(180000);
  });

  it('shows it on /budget with no $ anywhere', async () => {
    mountPage(BudgetPage, '/budget', signInAs('CMO'));
    expect(await screen.findByText('Uplift 12.6%, spend below the €168,067 plan', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).toBeNull();
  });
});

describe('PROG-005: the Review pack qualifies a measure by audience and market', () => {
  it('reads "Trial rate, everyday kitchen shoppers (US)", never the persona name', () => {
    const programs = getLoopSeed(PACK).programs;
    const programsSeed = getProgramsSeed(PACK);
    const program = programs.find((p) => p.criteria.some((c) => personaOf(c, programsSeed))) as (typeof programs)[number];
    const personaId = program.criteria.map((c) => personaOf(c, programsSeed)).find(Boolean) as string;
    const persona = db.customerPersonas.find((p) => p.id === personaId);
    const pack = buildReviewPack({
      program, tests: getLoopSeed(PACK).tests, decisions: [], entries: programsSeed.pool, readings: programsSeed.readings,
      seed: programsSeed, edb, personaName: (id) => measureQualifier(id, program, db),
    });
    const labels = pack.figures.map((f) => f.label);
    expect(labels.some((l) => l.startsWith('Trial rate, everyday kitchen shoppers (US)'))).toBe(true);
    expect(labels.some((l) => persona && l.includes(persona.name))).toBe(false);
  });
});
