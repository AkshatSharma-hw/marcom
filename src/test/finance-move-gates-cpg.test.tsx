/**
 * FIN-001 and FIN-002 on Meridian. The CFO gate on a move is the CFO's alone: the VP of
 * Retail and the CMO see who it waits on and no buttons, and only the Chief Executive
 * (acting as CFO) applies it.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FINANCE_COLLECTIONS, canDecideMoveGate, decideMoveGate, getFinanceSeed, liveLines, moveWaitingOn,
  type BudgetLine, type BudgetMove, type SpendSources,
} from '@/data/enterprise/finance';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { approvalsRequired, getProgramsSeed } from '@/data/enterprise/programs';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtCurrency } from '@/lib/format';
import FinancePage from '@/pages/FinancePage';
import ProgramsPage from '@/pages/ProgramsPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getFinanceSeed(PACK);
const CFO = 'Chief Executive, Meridian Consumer Group';
const WAITING = `Waiting on CFO (${CFO})`;
const withinBrand = seed.moves.find((m) => m.id === 'MOV-002') as BudgetMove;
const ceo = db.stakeholders.find((s) => s.name === CFO);

const row = (id: string) =>
  screen.getAllByTestId('finance-moves-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;
const noSources: SpendSources = {
  planLines: [], commitments: [], extract: [], mediaLines: [], dailyFacts: [], invoices: [], reserveSpends: [], tolerancePct: 0, currencyOf: () => 'USD',
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FIN-001: only the CFO decides the CFO gate on a move', () => {
  it('seeds MOV-002 inside one brand, waiting on the CFO, proposed by someone other than the CFO', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(ceo?.role).toBe('Executive');
    expect(withinBrand).toMatchObject({ status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }] });
    expect(withinBrand.sourceBrandId).toBe(withinBrand.targetBrandId);
    expect(withinBrand.proposedByStakeholderId).not.toBe(ceo?.id);
    expect(moveWaitingOn(withinBrand, db.stakeholders)).toBe(WAITING);
  });

  it('refuses the CFO gate to every role but the Executive, in the rule itself', () => {
    for (const role of ['VP of Retail', 'VP of Digital Marketing', 'VP of Brand', 'CMO', 'Campaign Manager'] as AppRole[]) {
      expect(canDecideMoveGate(role, 'CFO')).toBe(false);
      const refused = decideMoveGate(withinBrand, 'CFO', 'Approved', {
        role, actorId: 'STK-X', note: '', lines: seed.lines, moves: seed.moves, sources: noSources,
      });
      expect(refused).toMatchObject({ ok: false, error: 'CFO approval sits with the Executive role.' });
    }
    expect(canDecideMoveGate('Executive', 'CFO')).toBe(true);
  });

  it('shows the VP of Retail who MOV-002 waits on, and no Approve or Reject', () => {
    mountPage(FinancePage, '/finance?tab=reallocation', 'VP of Retail');
    expect(row(withinBrand.id)).toHaveTextContent(WAITING);
    expect(within(row(withinBrand.id)).queryByRole('button', { name: /^(Approve|Reject) MOV-002/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve as CFO/ })).toBeNull();
    expect(screen.queryByText(/VP of its function/)).toBeNull();
  });

  it('lets the Chief Executive approve MOV-002 as CFO, and the sheet names them', () => {
    mountPage(FinancePage, '/finance?tab=reallocation', 'Executive');
    fireEvent.click(screen.getByRole('button', { name: `Approve ${withinBrand.id} as CFO` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: /^Approve/ }));
    const stored = storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.id === withinBrand.id);
    expect(stored).toMatchObject({ status: 'Applied', approvals: [{ gate: 'CFO', status: 'Approved', decidedByStakeholderId: ceo?.id }] });
    fireEvent.click(screen.getByRole('button', { name: `Open details for move ${withinBrand.id}` }));
    expect(screen.getByRole('dialog')).toHaveTextContent(CFO);
  });
});

describe('FIN-002: moves between brands need the CFO, one rule on /finance and /programs', () => {
  const between = seed.moves.find((m) => m.id === 'MOV-003') as BudgetMove;
  const limit = getProgramsSeed(PACK).approvalLimit;
  const SENTENCE = `Above ${fmtCurrency(limit)}, or between brands, a move needs CFO approval (${CFO}, acting as CFO). The CMO proposes.`;
  const lines = liveLines(seed.lines, getPlanningSeed(PACK).planLines);
  const lineLabel = (lineId: string) => {
    const line = lines.find((l) => l.id === lineId) as BudgetLine;
    return `${line.name}, ${db.brands.find((b) => b.id === line.brandId)?.name}`;
  };
  const pick = (label: string, option: string) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };

  it('routes a move between brands under the limit to the CFO, in the rule itself', () => {
    expect(between.sourceBrandId).not.toBe(between.targetBrandId);
    expect(between.amount).toBeLessThan(limit);
    expect(between.approvals).toEqual([{ gate: 'CFO', status: 'Pending' }]);
    expect(approvalsRequired({ amount: 1, sourceBrandId: 'A', targetBrandId: 'B' }, limit)).toEqual(['CFO']);
    expect(canDecideMoveGate('CMO', 'CFO')).toBe(false);
    expect(canDecideMoveGate('CMO', 'Enterprise')).toBe(false);
    expect(fmtCurrency(limit)).toMatch(/^€/);
  });

  it('shows the CMO who MOV-003 waits on, with no approve button', () => {
    mountPage(FinancePage, '/finance?tab=reallocation', 'CMO');
    expect(row(between.id)).toHaveTextContent(WAITING);
    expect(row(between.id)).toHaveTextContent('CFO approval: pending');
    expect(within(row(between.id)).queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve for the enterprise/ })).toBeNull();
    expect(screen.getByTestId('move-approval-rule')).toHaveTextContent(SENTENCE);
  });

  it('reads a move between brands under the limit as needing the CFO, and saves it pending', () => {
    const source = lines.find((l) => l.id === between.sourceLineId) as BudgetLine;
    const target = lines.find((l) => l.id === between.targetLineId) as BudgetLine;
    mountPage(FinancePage, '/finance?tab=reallocation', 'CMO');
    fireEvent.click(screen.getByRole('button', { name: 'Propose move' }));
    pick('From line', lineLabel(source.id));
    pick('To line', lineLabel(target.id));
    fireEvent.change(screen.getByLabelText('Amount (EUR)'), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Back the stronger brand.' } });
    expect(screen.getByTestId('move-route')).toHaveTextContent(
      'Between brands: Needs CFO approval. It is not applied until then, and no figure changes while it waits.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send move' }));
    const made = storedRows<BudgetMove>(FINANCE_COLLECTIONS.moves).find((m) => m.reason === 'Back the stronger brand.');
    expect(made).toMatchObject({ status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }] });
    expect(row(made?.id ?? '')).toHaveTextContent('CFO approval: pending');
  });

  it('states the identical sentence on /programs', () => {
    mountPage(ProgramsPage, '/programs?tab=reallocation', 'CMO');
    expect(screen.getByTestId('move-approval-rule').textContent).toBe(SENTENCE);
    expect(screen.queryByText(/enterprise approval, held by/)).toBeNull();
  });
});
