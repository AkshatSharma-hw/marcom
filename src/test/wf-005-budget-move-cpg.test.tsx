/**
 * WF-005 on Meridian: a budget move between lines and brands, walked as the fix list's chain
 * table. The CMO proposes €50,000 from Sparkle Dish to Glow Pure; it waits on the CFO, whose
 * bell has it; the CFO approves; the CMO, both brands' Brand Managers, the line owner and the
 * Finance Analyst are told; and Planning reads the moved amounts, as /finance and /budget do.
 * A move sent back for changes moves nothing, shows the note and is resubmitted by its
 * proposer; a change to the total reaches the CFO and the note comes back to the CMO.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  FINANCE_COLLECTIONS, getFinanceSeed, lineBudget, liveLines, moveDecidedNotices, moveProposedNotices,
  type BudgetLine, type BudgetMove, type TotalChange,
} from '@/data/enterprise/finance';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { approvalsRequired, getProgramsSeed, programDecisionNotice } from '@/data/enterprise/programs';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency, fmtDate } from '@/lib/format';
import { HELD_CURRENCY, shownToHeld } from '@/lib/money';
import FinancePage from '@/pages/FinancePage';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const seed = getFinanceSeed(PACK);
const planning = getPlanningSeed(PACK);
const people = routablePeople(PACK);
const lines = liveLines(seed.lines, planning.planLines);
const limit = getProgramsSeed(PACK).approvalLimit;
const idOf = (name: string) => people.find((p) => p.name === name)?.id as string;
const CMO = idOf('Chief Marketing Officer, Meridian');
const CFO = idOf('Chief Executive, Meridian Consumer Group');
const ANALYST = idOf('Marketing Finance Analyst, Meridian');
const HOME_CARE_BM = idOf('Brand Manager, Home Care');
const HEAD_OF_BRAND = idOf('Head of Brand, Meridian');
const held = (euros: number) => shownToHeld(euros, HELD_CURRENCY);

const SPARKLE = lines.find((l) => l.id === 'BGL-001') as BudgetLine;
const GLOW = lines.find((l) => l.id === 'BGL-007') as BudgetLine;
const BRANDS: Record<string, string> = { 'BRD-001': 'Sparkle Dish', 'BRD-002': 'Glow Pure' };
const label = (line: BudgetLine) => `${line.name}, ${BRANDS[line.brandId]}`;
const pick = (name: string, option: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const moveRow = (id: string) =>
  screen.getAllByTestId('finance-moves-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const signInAs = (role: AppRole, personId?: string) => {
  if (personId) localStorage.setItem('marcomm-user', personId);
  else localStorage.removeItem('marcomm-user');
  return role;
};
const noticesFor = (prefix: string) => storedRows<Notification>('notifications').filter((n) => n.id.startsWith(prefix));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WF-005: the rule and its wording', () => {
  const proposed: BudgetMove = {
    id: 'MOV-004', sourceLineId: SPARKLE.id, targetLineId: GLOW.id, sourceBrandId: SPARKLE.brandId, targetBrandId: GLOW.brandId,
    amount: held(50_000), reason: 'Back the serum launch.', ruleId: 'RUL-003', status: 'In approval',
    approvals: [{ gate: 'CFO', status: 'Pending' }], proposedOn: '2026-10-31', proposedByStakeholderId: CMO,
  };
  const context = { people, lines, money: (h: number) => fmtCurrency(h), limit, existingIds: new Set<string>() };

  it('runs on Meridian: between brands needs the CFO, a €51,000 move inside one brand does not', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(approvalsRequired({ amount: held(50_000), sourceBrandId: 'BRD-001', targetBrandId: 'BRD-002' }, limit)).toEqual(['CFO']);
    expect(approvalsRequired({ amount: held(51_000), sourceBrandId: 'BRD-003', targetBrandId: 'BRD-003' }, limit)).toEqual([]);
  });

  it('asks the CFO in the chain table’s words', () => {
    expect(moveProposedNotices(proposed, context).map((n) => [n.recipientStakeholderId, n.message])).toEqual([[
      CFO,
      `Chief Marketing Officer, Meridian asks you to approve move MOV-004: €50,000 from ${SPARKLE.name} to ${GLOW.name} (CFO approval: between brands).`,
    ]]);
  });

  it('tells the proposer, both brands’ Brand Managers, the line owner and the Finance Analyst of each outcome', () => {
    const applied = moveDecidedNotices({ ...proposed, status: 'Applied' }, CFO, context);
    expect(new Set(applied.map((n) => n.recipientStakeholderId))).toEqual(new Set([CMO, SPARKLE.ownerStakeholderId, GLOW.ownerStakeholderId, HOME_CARE_BM, HEAD_OF_BRAND, ANALYST]));
    expect(applied[0].message).toBe('MOV-004 was approved by Chief Executive, Meridian Consumer Group and applied: €50,000 moved.');
    expect(moveDecidedNotices({ ...proposed, status: 'Changes requested', decisionNote: 'Take it from the UK line.' }, CFO, context)[0].message)
      .toBe('MOV-004 needs changes: Take it from the UK line. Nothing moved.');
    expect(moveDecidedNotices({ ...proposed, status: 'Rejected', decisionNote: 'Glow Pure is already over plan.' }, CFO, context)[0].message)
      .toBe('MOV-004 was rejected by Chief Executive, Meridian Consumer Group: Glow Pure is already over plan. Nothing moved.');
  });

  it('tells a program’s owner what a decision released and when it is followed up', () => {
    const notice = programDecisionNotice({
      decision: { id: 'DEC-099', decision: 'Stop', nextReviewDate: '2027-01-20', ownerStakeholderId: CMO },
      program: { id: 'PRG-009', name: 'Brightwash seasonal programme', ownerStakeholderId: 'STK-007' },
      released: held(23_343),
      at: '2026-10-31T12:00:00Z',
    });
    expect(notice?.message).toBe(`Stop decision recorded for Brightwash seasonal programme; €23,343 released to the pool. Follow-up due ${fmtDate('2027-01-20')}.`);
  });
});

describe('WF-005: a move through the pages', () => {
  it('waits on the CFO, is applied by the CFO, tells everyone it touches, and Planning reads the moved amounts', () => {
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('CMO'));
    fireEvent.click(screen.getByRole('button', { name: 'Propose move' }));
    pick('From line', label(SPARKLE));
    pick('To line', label(GLOW));
    fireEvent.change(screen.getByLabelText('Amount (EUR)'), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Back the serum launch in India.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send move' }));
    const move = storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.reason === 'Back the serum launch in India.') as BudgetMove;
    expect(move).toMatchObject({ status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }], proposedByStakeholderId: CMO });
    expect(moveRow(move.id)).toHaveTextContent('CFO approval: pending');
    expect(noticesFor(`NTF-MOV-ASK-${move.id}-${CFO}`).map((n) => n.message)).toEqual([
      `Chief Marketing Officer, Meridian asks you to approve move ${move.id}: €50,000 from ${SPARKLE.name} to ${GLOW.name} (CFO approval: between brands).`,
    ]);

    cleanup();
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('Executive'));
    fireEvent.click(within(moveRow(move.id)).getByRole('button', { name: `Approve ${move.id} as CFO` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve as CFO' }));
    expect(storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.id === move.id)?.status).toBe('Applied');
    const told = noticesFor(`NTF-MOV-DEC-${move.id}-`);
    expect(new Set(told.map((n) => n.recipientStakeholderId))).toEqual(new Set([CMO, SPARKLE.ownerStakeholderId, GLOW.ownerStakeholderId, HOME_CARE_BM, HEAD_OF_BRAND, ANALYST]));
    expect(told.every((n) => n.message === `${move.id} was approved by Chief Executive, Meridian Consumer Group and applied: €50,000 moved.`)).toBe(true);

    /* XC-007: Planning reads both lines as they stand after the move. */
    const after = storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves);
    const standing = (line: BudgetLine) => lineBudget(line, after).current;
    expect(standing(SPARKLE)).toBeCloseTo(lineBudget(SPARKLE, seed.moves).current - move.amount);
    cleanup();
    mountPage(PlanningPage, '/planning', signInAs('CMO'));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Annual plan' }), { button: 0 });
    const planRow = (name: string) => screen.getAllByText(name).map((e) => e.closest('tr')).find(Boolean) as HTMLElement;
    expect(planRow(SPARKLE.name)).toHaveTextContent(fmtCurrency(standing(SPARKLE)));
    expect(planRow(GLOW.name)).toHaveTextContent(fmtCurrency(standing(GLOW)));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Budget' }), { button: 0 });
    expect(planRow(SPARKLE.name)).toHaveTextContent(fmtCurrency(standing(SPARKLE)));
  });

  it('sends a move back for changes: nothing moves, the note shows, and the proposer resubmits it to the CFO', () => {
    const between = seed.moves.find((m) => m.id === 'MOV-003') as BudgetMove;
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('Executive'));
    fireEvent.click(within(moveRow(between.id)).getByRole('button', { name: `Request changes on ${between.id}` }));
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Request changes' }));
    expect(confirm).toHaveTextContent('Give a reason');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Take half of it from the UK pilot line.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Request changes' }));
    expect(storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.id === between.id))
      .toMatchObject({ status: 'Changes requested', decisionNote: 'Take half of it from the UK pilot line.', approvals: [{ gate: 'CFO', status: 'Pending' }] });
    expect(within(moveRow(between.id)).getByTestId('move-decision-note'))
      .toHaveTextContent('Changes requested by Chief Executive, Meridian Consumer Group: Take half of it from the UK pilot line.');
    expect(noticesFor(`NTF-MOV-DEC-${between.id}-${between.proposedByStakeholderId}`).map((n) => n.message))
      .toEqual([`${between.id} needs changes: Take half of it from the UK pilot line. Nothing moved.`]);

    cleanup();
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('Campaign Manager'));
    fireEvent.click(within(moveRow(between.id)).getByRole('button', { name: `Resubmit ${between.id}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Resubmit move' }));
    expect(storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.id === between.id))
      .toMatchObject({ status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }] });
    expect(noticesFor(`NTF-MOV-ASK-${between.id}-${CFO}`)).toHaveLength(1);
  });

  it('asks the CFO to change the total, and shows the CFO’s note to the CMO in the row', () => {
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO'));
    const standingPct = seed.totalChanges[0].toPct;
    fireEvent.change(screen.getByLabelText('Percentage of revenue'), { target: { value: String(standingPct + 0.5) } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Fund the Glow Pure launch at full weight.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send to the CFO' }));
    const change = storedRows<TotalChange>(FINANCE_COLLECTIONS.totalChanges).find((c) => c.status === 'In approval') as TotalChange;
    expect(noticesFor(`NTF-TCH-${change.id}-${CFO}`)[0].message).toMatch(
      new RegExp(`^Chief Marketing Officer, Meridian asks you to raise the marketing budget from ${standingPct.toFixed(1)}% to ${(standingPct + 0.5).toFixed(1)}% of revenue \\(€[\\d,]+ to €[\\d,]+\\)\\.$`),
    );

    cleanup();
    mountPage(FinancePage, '/finance?tab=total', signInAs('Executive'));
    fireEvent.click(screen.getByRole('button', { name: 'Reject change' }));
    /* XC-004: the rejection is confirmed with its reason. */
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText('Reason (required)'), { target: { value: 'Hold at the current share until Q1 results.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Reject change' }));
    expect(noticesFor(`NTF-TCH-${change.id}-${CMO}`)[0].message)
      .toBe(`Your budget change ${change.id} was rejected by Chief Executive, Meridian Consumer Group: Hold at the current share until Q1 results.`);

    cleanup();
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO'));
    expect(screen.getAllByTestId('total-decision-note').map((e) => e.textContent))
      .toContain('Rejected by Chief Executive, Meridian Consumer Group: Hold at the current share until Q1 results.');
  });
});

