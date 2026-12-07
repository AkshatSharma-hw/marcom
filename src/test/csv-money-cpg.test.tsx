/**
 * XC-006 (CSV money) on Meridian. A money column exports plain numbers in the company's
 * reporting currency, and its heading names the currency: "Budget (EUR)" over 1830, never a
 * held USD figure under a bare "Budget".
 */

import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ComponentType } from 'react';

import { getAdtechSeed } from '@/data/enterprise/adtech';
import { getAgenciesSeed } from '@/data/enterprise/agencies';
import { getCreativeSeed } from '@/data/enterprise/creative';
import type { AppRole } from '@/data/types';
import { usdPerUnit } from '@/lib/money';
import AdtechPage from '@/pages/AdtechPage';
import AgenciesPage from '@/pages/AgenciesPage';
import ChannelsPage from '@/pages/ChannelsPage';
import CommercePage from '@/pages/CommercePage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import CreativePage from '@/pages/CreativePage';
import ExecutionPage from '@/pages/ExecutionPage';
import FinancePage from '@/pages/FinancePage';
import LearningPage from '@/pages/LearningPage';
import PlanningPage from '@/pages/PlanningPage';
import ProgramsPage from '@/pages/ProgramsPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const exported = () => {
  const [, rows] = exportCsv.mock.calls[exportCsv.mock.calls.length - 1] as [string, Record<string, unknown>[]];
  return rows;
};

type Rows = Record<string, unknown>[];

/**
 * Mounts a page tab and presses every "Export CSV" on it; one set of rows per list. `tab`
 * opens a tab the URL does not name; `show` turns on columns a list hides by default.
 */
async function exportAll(
  Page: ComponentType, path: string, { role = 'CMO', tab, show = [] }: { role?: AppRole; tab?: string; show?: string[] } = {},
): Promise<Rows[]> {
  mountPage(Page, path, role);
  if (tab) fireEvent.mouseDown(await screen.findByRole('tab', { name: tab }), { button: 0 });
  for (const column of show) {
    fireEvent.keyDown(await screen.findByRole('button', { name: /^Columns/ }), { key: 'Enter' });
    const item = await screen.findByRole('menuitemcheckbox', { name: column });
    fireEvent.click(item);
    if (item.isConnected) fireEvent.keyDown(item, { key: 'Escape' });
  }
  const buttons = await screen.findAllByRole('button', { name: 'Export CSV' });
  const sets: Rows[] = [];
  for (const button of buttons) {
    if ((button as HTMLButtonElement).disabled) continue;
    exportCsv.mockClear();
    fireEvent.click(button);
    if (exportCsv.mock.calls.length > 0) sets.push(exported());
  }
  return sets;
}

/** A held USD figure as Meridian states it: whole euros at the company's rate. */
const eur = (held: number): number => Math.round(held / usdPerUnit('EUR'));

/**
 * Every money heading is exported as "<name> (EUR)" holding plain numbers, the bare heading
 * is gone, and no heading names dollars.
 */
function expectEurColumns(sets: Rows[], labels: string[]): void {
  const keys = new Set(sets.flatMap((rows) => rows.flatMap((r) => Object.keys(r))));
  for (const label of labels) {
    expect(keys, `"${label} (EUR)"`).toContain(`${label} (EUR)`);
    expect(keys, `bare "${label}"`).not.toContain(label);
    const values = sets.flatMap((rows) => rows.map((r) => r[`${label} (EUR)`])).filter((v) => v !== undefined && v !== '');
    expect(values.length, `"${label} (EUR)" has values`).toBeGreaterThan(0);
    expect(values.some((v) => typeof v === 'number'), `"${label} (EUR)" holds numbers`).toBe(true);
    expect(values.every((v) => typeof v === 'number' || v === 'Restricted' || v === 'No price'), `"${label} (EUR)" holds no formatted money`).toBe(true);
  }
  expect([...keys].some((k) => /USD|\$/.test(k))).toBe(false);
}

const rowWith = (sets: Rows[], key: string, value: unknown) => sets.flat().find((r) => r[key] === value);

describe('XC-006: CSV money columns on Meridian', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
    exportCsv.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('AdTech Budget set-up exports each line\'s money under "(EUR)" headings, in euros', async () => {
    mountPage(AdtechPage, '/adtech?tab=budgets', 'CMO');
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    const rows = exported();
    const line = getAdtechSeed('cpg').lines.find((l) => l.name === 'Silk Hair Repair Ritual — India programmatic');
    const row = rows.find((r) => r.Line === line?.name);
    expect(row).toBeDefined();
    expect(Object.keys(row ?? {})).toEqual(expect.arrayContaining(['Budget (EUR)', 'Approved maximum (EUR)', 'Left on channel (EUR)']));
    expect(Object.keys(row ?? {})).not.toContain('Budget');
    /* The line's budget is stated in its brand's currency, which at Meridian is the euro. */
    expect(row?.['Budget (EUR)']).toBe(line?.budget);
    expect(Object.keys(row ?? {}).some((k) => /USD|\$/.test(k))).toBe(false);
  });

  it('Channel strategy\'s planner exports its budgets under "(EUR)"', async () => {
    mountPage(ChannelsPage, '/channels?tab=lines', 'CMO');
    fireEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    const rows = exported();
    expect(rows.length).toBeGreaterThan(0);
    expect(Object.keys(rows[0])).toContain('Budget (EUR)');
    expect(typeof rows[0]['Budget (EUR)']).toBe('number');
  });

  it('Programs exports program budgets and pool amounts under "(EUR)"', async () => {
    expectEurColumns(await exportAll(ProgramsPage, '/programs?tab=register', { show: ['Approved budget'] }), ['Budget', 'Approved budget']);
    cleanup();
    expectEurColumns(await exportAll(ProgramsPage, '/programs?tab=reallocation'), ['Amount']);
  });

  it('Campaign execution exports the budget link in euros ($520,000 reads 485528)', async () => {
    const sets = await exportAll(ExecutionPage, '/execution?tab=campaigns');
    expectEurColumns(sets, ['Budget link']);
    const india = rowWith(sets, 'Campaign', 'Sparkle Dish Multi-buy Season — India');
    expect(india?.['Budget link (EUR)']).toBe(eur(520_000));
  });

  it('Learning base exports the budget a stop released under "(EUR)"', async () => {
    expectEurColumns(await exportAll(LearningPage, '/learning?tab=stops'), ['Budget released']);
  });

  it('Briefs & testing exports a test\'s estimated cost as a plain euro number', async () => {
    const sets = await exportAll(CreativePage, '/creative?tab=tests');
    expectEurColumns(sets, ['Estimated cost']);
    const tests = getCreativeSeed('cpg').tests;
    const test = tests.find((t) => rowWith(sets, 'Test', t.id));
    expect(test).toBeDefined();
    expect(rowWith(sets, 'Test', test?.id)?.['Estimated cost (EUR)']).toBe(eur(test?.estimatedCost ?? NaN));
  });

  it('Connectors export retail cost and channel budgets under "(EUR)"', async () => {
    expectEurColumns(await exportAll(ConnectorsPage, '/connectors?tab=retail'), ['Cost']);
    cleanup();
    expectEurColumns(await exportAll(ConnectorsPage, '/connectors?tab=channels'), ['Budget']);
  });

  it('Agency fees export the fee amount as a plain euro number', async () => {
    const sets = await exportAll(AgenciesPage, '/agencies?tab=fees');
    expectEurColumns(sets, ['Amount']);
    const fee = getAgenciesSeed('cpg').fees[0];
    expect(rowWith(sets, 'Fee', fee.label)?.['Amount (EUR)']).toBe(eur(fee.amount));
  });

  describe('every /finance tab', () => {
    it('Budget structure: "Budget (EUR)" equals the screen (FIN-019: 534000 held reads 498599)', async () => {
      const sets = await exportAll(FinancePage, '/finance?tab=structure', { show: ['Channel approved maximum'] });
      expectEurColumns(sets, ['Budget', 'Channel approved maximum']);
      expect(rowWith(sets, 'Name', 'Sparkle Dish Multi-buy Season — India')?.['Budget (EUR)']).toBe(eur(534_000));
    });
    it('Total and allocation', async () => {
      expectEurColumns(await exportAll(FinancePage, '/finance?tab=total'), ['Allocated', 'Approved lines', 'Draft lines', 'Headroom', 'Budget']);
    });
    it('Forecast', async () => {
      expectEurColumns(await exportAll(FinancePage, '/finance?tab=forecast'), ['Outlook', 'Budget', 'Variance']);
    });
    it('Reallocation, with the approval limit in euros', async () => {
      const sets = await exportAll(FinancePage, '/finance?tab=reallocation');
      expectEurColumns(sets, ['Amount', 'Approval limit']);
    });
    it('Spend tracking', async () => {
      expectEurColumns(await exportAll(FinancePage, '/finance?tab=spend'), ['Committed, SAP', 'Committed, media', 'Actual', 'SAP extract', 'Billed', 'Delivered']);
    });
    it('Test reserve', async () => {
      expectEurColumns(await exportAll(FinancePage, '/finance?tab=reserve'), ['Reserve', 'From the pool', 'Channel plan split', 'Used', 'Committed', 'Remaining', 'Amount']);
    });
  });

  it('Planning exports request budgets, plan lines and the budget book under "(EUR)"', async () => {
    expectEurColumns(await exportAll(PlanningPage, '/planning'), ['Budget']);
    cleanup();
    expectEurColumns(await exportAll(PlanningPage, '/planning', { tab: 'Annual plan' }), ['Planned']);
    cleanup();
    expectEurColumns(await exportAll(PlanningPage, '/planning', { tab: 'Budget' }), ['Planned', 'Committed', 'Actual', 'SAP extract', 'Forecast', 'Variance to plan']);
  });

  it('Commerce exports SKU prices (two decimals), orders and reconciliation in euros', async () => {
    const sets = await exportAll(CommercePage, '/commerce?tab=catalogue');
    expectEurColumns(sets, ['Price']);
    const priced = sets.flat().find((r) => typeof r['Price (EUR)'] === 'number');
    expect(String(priced?.['Price (EUR)'])).toMatch(/^\d+(\.\d{1,2})?$/);
    cleanup();
    expectEurColumns(await exportAll(CommercePage, '/commerce?tab=orders'), ['Amount']);
    cleanup();
    expectEurColumns(await exportAll(CommercePage, '/commerce?tab=reconciliation'), ['Warehouse']);
  });
});
