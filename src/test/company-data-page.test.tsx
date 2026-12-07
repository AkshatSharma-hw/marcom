/**
 * The Company data page, on a small fixture data set: the header, a tab per department,
 * each table through DataList, the "also shown in" links a role can reach, and the
 * budget and personal masks on screen, in search and in the CSV.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  columnOpenTo, csvValue, isMasked, reachableLinks, rowsOf, searchText, sortValue,
} from '@/components/companydata/companyDataRules';
import type { CompanyColumn, CompanyDataset } from '@/data/companies';
import { MASK } from '@/data/enterprise/accessMasking';
import type { AppRole } from '@/data/types';
import { canDo, canSeeNav } from '@/lib/rbac';
import { installPageStubs, mountPage } from './sweep/orgMount';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const datasetHolder = vi.hoisted(() => ({ current: null as CompanyDataset | null }));
vi.mock('@/data/companies', () => ({ getCompanyDataset: () => datasetHolder.current }));

const BUDGET: CompanyColumn = { key: 'spend', label: 'Spend', numeric: true, unit: 'EUR thousands', restricted: 'budget' };
const PERSONAL: CompanyColumn = { key: 'contact', label: 'Contact', restricted: 'personal' };
const OPEN: CompanyColumn = { key: 'brand', label: 'Brand' };

const FIXTURE: CompanyDataset = {
  pack: 'default',
  company: 'Fixture Holdings',
  asOf: '2026-10-31',
  syntheticNote: 'All figures are synthetic, made for the demo.',
  departments: [
    {
      id: 'finance',
      name: 'Finance',
      summary: 'Profit and loss by brand.',
      usedIn: [
        { label: 'Budget governance', to: '/finance' },
        { label: 'Campaigns', to: '/campaigns' },
      ],
      tables: [
        {
          id: 'finance-spend',
          title: 'Spend by brand',
          description: 'Marketing spend per brand, year to date.',
          columns: [OPEN, BUDGET, PERSONAL],
          rows: [
            { brand: 'Alpha', spend: 1200, contact: 'ana@alpha.example' },
            { brand: 'Beta', spend: 800, contact: 'ben@beta.example' },
            { brand: 'Gamma', spend: 2500, contact: null },
          ],
        },
      ],
    },
    {
      id: 'sales',
      name: 'Sales & Commercial',
      summary: 'Sell-in by channel.',
      usedIn: [{ label: 'Commerce', to: '/commerce' }],
      tables: [
        {
          id: 'sales-channel',
          title: 'Sell-in by channel',
          columns: [{ key: 'channel', label: 'Channel' }, { key: 'share', label: 'Share', numeric: true, unit: '%' }],
          rows: [{ channel: 'Grocery', share: 61.5 }, { channel: 'Pharmacy', share: 38.5 }],
        },
      ],
    },
  ],
};

beforeAll(() => installPageStubs());

afterEach(() => {
  cleanup();
  localStorage.clear();
  exportCsv.mockClear();
  datasetHolder.current = null;
});

async function mountAs(role: AppRole, path = '/company-data') {
  const { default: CompanyDataPage } = await import('@/pages/CompanyDataPage');
  mountPage(CompanyDataPage, path, role);
}

describe('the rules', () => {
  it('opens a budget column to budget-line roles and a personal column to customer contact roles', () => {
    expect(columnOpenTo('CMO', BUDGET)).toBe(true);
    expect(columnOpenTo('Store Manager', BUDGET)).toBe(false);
    expect(columnOpenTo('Platform Admin', PERSONAL)).toBe(true);
    expect(columnOpenTo('CMO', PERSONAL)).toBe(false);
    expect(columnOpenTo('VP of Brand', PERSONAL)).toBe(false);
    expect(columnOpenTo('Store Manager', OPEN)).toBe(true);
  });

  it('masks a closed cell in the CSV and in search, and leaves an empty one empty', () => {
    expect(csvValue('CMO', PERSONAL, 'ana@alpha.example')).toBe(MASK);
    expect(csvValue('Platform Admin', PERSONAL, 'ana@alpha.example')).toBe('ana@alpha.example');
    expect(csvValue('Store Manager', BUDGET, 1200)).toBe(MASK);
    expect(csvValue('CMO', BUDGET, 1200)).toBe(1200);
    expect(isMasked('CMO', PERSONAL, null)).toBe(false);
    const [row] = rowsOf(FIXTURE.departments[0].tables[0]);
    expect(row.id).toBe('finance-spend-1');
    expect(searchText('CMO', [OPEN, BUDGET, PERSONAL], row)).not.toContain('ana@alpha.example');
    expect(searchText('Platform Admin', [OPEN, BUDGET, PERSONAL], row)).toContain('ana@alpha.example');
    expect(searchText('Store Manager', [OPEN, BUDGET, PERSONAL], row)).not.toContain('1,200');
    expect(sortValue(BUDGET, 1200)).toBe(1200);
  });

  it('keeps only the links the role can reach', () => {
    const links = FIXTURE.departments[0].usedIn;
    expect(reachableLinks('CMO', links).map((l) => l.to)).toEqual(['/finance', '/campaigns']);
    expect(reachableLinks('VP of Brand', links).map((l) => l.to)).toEqual(['/campaigns']);
  });

  it('is open to the leadership and the VPs, who also export', () => {
    for (const role of ['CMO', 'Executive', 'Platform Admin', 'VP of Retail', 'VP of Brand', 'VP of Digital Marketing'] as const) {
      expect(canSeeNav(role, 'companydata'), role).toBe(true);
      expect(canDo(role, 'companydata', 'export'), role).toBe(true);
    }
    for (const role of ['Brand Manager', 'Campaign Manager', 'Store Manager', 'Agency User'] as const) {
      expect(canSeeNav(role, 'companydata'), role).toBe(false);
    }
  });
});

describe('the page', () => {
  it('says so in one line when the pack has no data set', async () => {
    await mountAs('CMO');
    expect((await screen.findByTestId('company-data-none')).textContent).toMatch(/has no company data set/);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('shows the company, its as-of date and the synthetic note, and a tab per department', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('CMO');
    const header = await screen.findByRole('region', { name: 'Company' });
    expect(header.textContent).toContain('Fixture Holdings');
    expect(header.textContent).toContain('Oct 31, 2026');
    expect(header.textContent).toContain('All figures are synthetic, made for the demo.');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Finance', 'Sales & Commercial']);
    expect(screen.getByText('Profit and loss by brand.')).toBeInTheDocument();
  });

  it('lists the table with its units, sorts it, and masks the personal column for the CMO', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('CMO');
    const table = await screen.findByRole('region', { name: 'Spend by brand' });
    expect(within(table).getByRole('columnheader', { name: /Spend \(EUR thousands\)/ })).toBeInTheDocument();
    const rows = () => within(table).getAllByTestId('default-finance-spend-row');
    expect(rows()).toHaveLength(3);
    expect(table.textContent).toContain('1,200');
    expect(table.textContent).not.toContain('ana@alpha.example');
    expect(table.querySelectorAll('[data-masked="true"]')).toHaveLength(2);
    /* The masked column offers no sort; the budget column does. */
    expect(within(table).queryByRole('button', { name: /^Contact$/ })).toBeNull();
    fireEvent.click(within(table).getByRole('button', { name: /Spend/ }));
    expect(rows().map((r) => r.getAttribute('data-row-id'))).toEqual(['finance-spend-2', 'finance-spend-1', 'finance-spend-3']);
  });

  it('exports what the CMO sees, with the personal column masked', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('CMO');
    const table = await screen.findByRole('region', { name: 'Spend by brand' });
    fireEvent.click(within(table).getByRole('button', { name: /Export CSV/ }));
    expect(exportCsv).toHaveBeenCalledTimes(1);
    const [filename, csvRows] = exportCsv.mock.calls[0];
    expect(filename).toBe('default-finance-spend.csv');
    expect(csvRows[0]).toEqual({ Brand: 'Alpha', 'Spend (EUR thousands)': 1200, Contact: MASK });
    expect(JSON.stringify(csvRows)).not.toContain('@alpha.example');
  });

  it('shows the personal column to the Platform Admin, on screen and in the CSV', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('Platform Admin');
    const table = await screen.findByRole('region', { name: 'Spend by brand' });
    expect(table.textContent).toContain('ana@alpha.example');
    fireEvent.click(within(table).getByRole('button', { name: /Export CSV/ }));
    expect(exportCsv.mock.calls[0][1][0].Contact).toBe('ana@alpha.example');
  });

  it('masks the budget column for a role without budget lines, and gives no export to a role without it', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('Store Manager');
    const table = await screen.findByRole('region', { name: 'Spend by brand' });
    expect(table.textContent).not.toContain('1,200');
    expect(within(table).queryByRole('button', { name: /Spend/ })).toBeNull();
    expect(within(table).queryByRole('button', { name: /Export CSV/ })).toBeNull();
  });

  it('links to the modules that use the data, only where the role can go', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('VP of Brand');
    const links = await screen.findByRole('region', { name: 'Also shown in' });
    expect(within(links).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/campaigns']);
    expect(within(links).queryByText('Budget governance')).toBeNull();
    /* A VP exports. */
    expect(screen.getAllByRole('button', { name: /Export CSV/ }).length).toBeGreaterThan(0);
  });

  it('opens the department the URL names', async () => {
    datasetHolder.current = FIXTURE;
    await mountAs('Executive', '/company-data?dept=sales');
    expect(await screen.findByRole('region', { name: 'Sell-in by channel' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sales & Commercial' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Sell-in by channel' }).textContent).toContain('61.5');
  });
});
