/**
 * WF-005 leftovers on Meridian: one reallocation ledger for line moves and pool allocations
 * (FIN-004, PROG-002), Request changes on a pool allocation and on a change to the total
 * (XC-015) through the shared confirm (XC-004), an outcome only from the follow-up date
 * (PROG-003) and no program owned by the PR Manager (PROG-004).
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { FINANCE_COLLECTIONS, getFinanceSeed, type TotalChange } from '@/data/enterprise/finance';
import { getLoopSeed, type ProgramDecision } from '@/data/enterprise/loop';
import { POOL_COLLECTION, getProgramsSeed, type PoolAllocation, type PoolEntry } from '@/data/enterprise/programs';
import { TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { fmtCurrency, fmtDate } from '@/lib/format';
import FinancePage from '@/pages/FinancePage';
import ProgramsPage from '@/pages/ProgramsPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const idOf = (name: string) => people.find((p) => p.name === name)?.id as string;
const CMO = idOf('Chief Marketing Officer, Meridian');
const CFO = idOf('Chief Executive, Meridian Consumer Group');
const pool = getProgramsSeed(PACK).pool;
const pending = pool.find((e): e is PoolAllocation => e.kind === 'Allocation' && e.status === 'In approval') as PoolAllocation;
/* The seeded allocation's proposer is not the CMO; the CMO proposes it here, so the CMO resubmits it. */
const mine: PoolAllocation = { ...pending, proposedByStakeholderId: CMO };

const signInAs = (role: AppRole, personId?: string) => {
  if (personId) localStorage.setItem('marcomm-user', personId);
  else localStorage.removeItem('marcomm-user');
  return role;
};
const rowOf = (list: string, id: string) =>
  screen.getAllByTestId(`${list}-row`).find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const confirm = (verb: string, reason?: string) => {
  const dialog = within(screen.getByTestId('decision-confirm'));
  if (reason) fireEvent.change(dialog.getByRole('textbox'), { target: { value: reason } });
  fireEvent.click(dialog.getByRole('button', { name: verb }));
};
const notices = () => storedRows<Notification>('notifications');

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FIN-004 and PROG-002: one ledger', () => {
  it('pool allocations are MOV- records, after the seeded line moves', () => {
    const moveIds = getFinanceSeed(PACK).moves.map((m) => m.id);
    const allocationIds = pool.filter((e) => e.kind === 'Allocation').map((e) => e.id);
    expect(allocationIds.sort()).toEqual(['MOV-004', 'MOV-005']);
    expect(allocationIds.some((id) => moveIds.includes(id))).toBe(false);
  });

  it('/finance Reallocation lists a pool allocation as "Pool allocation" in €, beside the line moves', () => {
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('CMO', CMO));
    const row = rowOf('finance-moves', pending.id);
    expect(row).toHaveTextContent('Pool allocation');
    expect(row).toHaveTextContent('€');
    expect(rowOf('finance-moves', 'MOV-002')).toHaveTextContent('Line move');
  });

  it('/programs lists the same records under one heading, with no SC-14 or local-ledger chip', () => {
    mountPage(ProgramsPage, '/programs?tab=reallocation', signInAs('CMO', CMO));
    expect(screen.getByText('Moves and pool allocations')).toBeInTheDocument();
    expect(rowOf('allocations', 'MOV-002')).toHaveTextContent('Line move');
    expect(rowOf('allocations', pending.id)).toHaveTextContent('Pool allocation');
    expect(screen.queryByText('SC-14')).toBeNull();
    expect(screen.queryByText(/Local ledger/)).toBeNull();
    expect(screen.getByTestId('move-approval-rule')).toHaveTextContent(`Above ${fmtCurrency(getProgramsSeed(PACK).approvalLimit)}`);
    expect(screen.getByTestId('move-approval-rule')).toHaveTextContent('€');
  });

  it('an allocation made on /programs takes the next MOV- number and appears on /finance as a pool allocation', () => {
    mountPage(ProgramsPage, '/programs?tab=reallocation', signInAs('CMO', CMO));
    fireEvent.click(screen.getByRole('button', { name: 'New allocation' }));
    const pick = (name: string, option: RegExp) => {
      fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'ArrowDown' });
      fireEvent.click(screen.getAllByRole('option').find((o) => option.test(o.textContent ?? '')) as HTMLElement);
    };
    pick('Draw on', /available/);
    pick('Allocate to', /test reserve/);
    pick('Reserve brand', /Sparkle Dish/);
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1000' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Fund the next test.' } });
    fireEvent.click(screen.getByRole('button', { name: /Send for approval|Save allocation/ }));
    const made = storedRows<PoolEntry>(POOL_COLLECTION).find((e) => e.id === 'MOV-006');
    expect(made).toMatchObject({ kind: 'Allocation', amount: 1000 });

    cleanup();
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('CMO', CMO));
    expect(rowOf('finance-moves', 'MOV-006')).toHaveTextContent('Pool allocation');
  });
});

describe('XC-015 and XC-004: Request changes on a pool allocation', () => {
  it('the CFO sends it back through the confirm, nothing moves, the CMO is told and resubmits it', () => {
    storeRows(POOL_COLLECTION, pool.map((e) => (e.id === pending.id ? mine : e)));
    mountPage(ProgramsPage, '/programs?tab=reallocation', signInAs('Executive', CFO));
    fireEvent.click(within(rowOf('allocations', pending.id)).getByRole('button', { name: `Request changes on ${pending.id}` }));
    confirm('Request changes', 'short');
    expect(within(screen.getByTestId('decision-confirm')).getByText(/at least 10 characters/)).toBeInTheDocument();
    confirm('Request changes', 'Draw on the Brightwash release instead.');
    const sent = storedRows<PoolEntry>(POOL_COLLECTION).find((e) => e.id === pending.id) as PoolAllocation;
    expect(sent).toMatchObject({ status: 'Changes requested', decisionNote: 'Draw on the Brightwash release instead.', decidedByStakeholderId: CFO });
    expect(notices().find((n) => n.recipientStakeholderId === CMO && n.subjectId === pending.id)?.message)
      .toBe(`${pending.id} needs changes: Draw on the Brightwash release instead. Nothing moved.`);

    cleanup();
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('CMO', CMO));
    expect(rowOf('finance-moves', pending.id)).toHaveTextContent('Changes requested by Chief Executive, Meridian Consumer Group: Draw on the Brightwash release instead.');

    cleanup();
    mountPage(ProgramsPage, '/programs?tab=reallocation', signInAs('CMO', CMO));
    fireEvent.click(within(rowOf('allocations', pending.id)).getByRole('button', { name: `Resubmit ${pending.id}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Resubmit' }));
    const resent = storedRows<PoolEntry>(POOL_COLLECTION).find((e) => e.id === pending.id) as PoolAllocation;
    expect(resent.status).toBe('In approval');
    expect(resent.decisionNote).toBeUndefined();
  });

  it('the CFO approves from /finance through the confirm', () => {
    mountPage(FinancePage, '/finance?tab=reallocation', signInAs('Executive', CFO));
    fireEvent.click(within(rowOf('finance-moves', pending.id)).getByRole('button', { name: `Approve ${pending.id} as CFO` }));
    expect(screen.getByTestId('decision-confirm')).toHaveTextContent(`Approve as CFO ${pending.id}?`);
    confirm('Approve as CFO');
    expect(storedRows<PoolEntry>(POOL_COLLECTION).find((e) => e.id === pending.id)).toMatchObject({ status: 'Approved', appliedOn: TODAY });
  });
});

describe('XC-015 and XC-004: Request changes on a change to the total', () => {
  it('the CFO sends it back with a note, the total stands, and the CMO resubmits the same change', () => {
    const standing = getFinanceSeed(PACK).totalChanges[0].toPct;
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO', CMO));
    fireEvent.change(screen.getByLabelText('Percentage of revenue'), { target: { value: String(standing + 0.5) } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Fund the Glow Pure launch at full weight.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send to the CFO' }));
    const change = storedRows<TotalChange>(FINANCE_COLLECTIONS.totalChanges).find((c) => c.status === 'In approval') as TotalChange;

    cleanup();
    mountPage(FinancePage, '/finance?tab=total', signInAs('Executive', CFO));
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    confirm('Request changes', 'Show the Q1 phasing before I approve.');
    expect(storedRows<TotalChange>(FINANCE_COLLECTIONS.totalChanges).find((c) => c.id === change.id)).toMatchObject({ status: 'Changes requested', note: 'Show the Q1 phasing before I approve.' });
    expect(screen.getByTestId('total-pct')).toHaveTextContent(`${standing.toFixed(1)}%`);
    expect(notices().find((n) => n.recipientStakeholderId === CMO && n.subjectId === change.id)?.message)
      .toBe(`Your budget change ${change.id} needs changes: Show the Q1 phasing before I approve. The total stands.`);

    cleanup();
    mountPage(FinancePage, '/finance?tab=total', signInAs('CMO', CMO));
    expect(screen.getByTestId('total-returned')).toHaveTextContent('Show the Q1 phasing before I approve.');
    fireEvent.change(screen.getByLabelText('Percentage of revenue'), { target: { value: String(standing + 0.4) } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Phased: 0.4 points, most of it in Q1.' } });
    fireEvent.click(screen.getByRole('button', { name: `Resubmit ${change.id} to the CFO` }));
    const resent = storedRows<TotalChange>(FINANCE_COLLECTIONS.totalChanges).filter((c) => c.status === 'In approval');
    expect(resent).toHaveLength(1);
    expect(resent[0]).toMatchObject({ id: change.id, toPct: standing + 0.4 });
    expect(resent[0].note).toBeUndefined();
  });
});

describe('PROG-003 and PROG-004', () => {
  it('an outcome is not offered before the follow-up date: the cell reads "Due <date>"', () => {
    const decisions = getLoopSeed(PACK).decisions;
    const ahead = decisions.find((d) => !d.outcome && d.nextReviewDate > TODAY) as ProgramDecision;
    expect(ahead).toBeDefined();
    mountPage(ProgramsPage, '/programs?tab=history', signInAs('CMO', CMO));
    const row = rowOf('history', ahead.id);
    expect(within(row).getByTestId('outcome-due')).toHaveTextContent(`Due ${fmtDate(ahead.nextReviewDate)}`);
    expect(within(row).queryByRole('button', { name: 'Record outcome' })).toBeNull();
  });

  it('no program is owned by the PR Manager; US programs go to the brand’s Campaign Manager', () => {
    const pr = idOf('PR Manager, United States');
    const programs = getLoopSeed(PACK).programs;
    expect(programs.some((p) => p.ownerStakeholderId === pr)).toBe(false);
    mountPage(ProgramsPage, '/programs', signInAs('CMO', CMO));
    expect(screen.queryAllByText('PR Manager, United States')).toHaveLength(0);
  });
});
