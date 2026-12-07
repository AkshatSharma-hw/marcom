/**
 * The screens of the organizational structure, mounted: the sign-in picker and the
 * access page, as the people who use them. The rules behind them are in org-profiles.test.ts.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PERSON_GROUPS, everyone, orgPersonIdOf } from '@/data/enterprise/accessUsers';
import type { AppRole } from '@/data/types';
import type { NEW_ORG_ROLES } from '@/lib/orgRoles';
import { installDomStubs, loadApp } from './sweep/harness';

const RESTRICTED = 'This area is restricted';

describe('the sign-in and access screens, default pack', () => {
  let app: Awaited<ReturnType<typeof loadApp>>;
  const name = (role: (typeof NEW_ORG_ROLES)[number]) => everyone('default').find((p) => p.id === orgPersonIdOf(role))?.name as string;

  const mount = (path: string, role?: AppRole, userId?: string) => {
    localStorage.clear();
    if (role) localStorage.setItem('marcomm-role', role);
    if (userId) localStorage.setItem('marcomm-user', userId);
    window.history.pushState({}, '', `/marcomm${path}`);
    return render(createElement(app.App));
  };

  beforeAll(async () => {
    installDomStubs();
    app = await loadApp('default');
  }, 60_000);

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('groups the picker by function, shows titles, and searches', async () => {
    mount('/login');
    for (const group of PERSON_GROUPS) expect(await screen.findByRole('region', { name: group })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Executive leadership' })).getByText('Chief Marketing Officer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Sign in as ${name('Copywriter')}, Copywriter` })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search identities' }), { target: { value: 'copywriter' } });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Retail strategy' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: `Sign in as ${name('Copywriter')}, Copywriter` })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search identities' }), { target: { value: 'nobody by this name' } });
    expect(await screen.findByText('No identity matches')).toBeInTheDocument();
  }, 45_000);

  it('signs a role with no command center in on its own home', async () => {
    mount('/login');
    fireEvent.click(await screen.findByRole('button', { name: `Sign in as ${name('Store Manager')}, Store Manager` }));
    await waitFor(() => expect(window.location.pathname).toBe('/marcomm/performance'));
    expect(document.body.textContent).not.toContain(RESTRICTED);
    expect(localStorage.getItem('marcomm-role')).toBe('Store Manager');
    expect(localStorage.getItem('marcomm-user')).toBe(orgPersonIdOf('Store Manager'));
  }, 45_000);

  it('opens on Profiles, with the directory, the chart and a person\'s rights', async () => {
    mount('/access', 'CMO');
    expect(await screen.findByRole('tab', { name: 'Profiles', selected: true })).toBeInTheDocument();
    const row = (await screen.findByRole('button', { name: name('Trade Marketing Specialist') })).closest('tr') as HTMLElement;
    expect(within(row).getByText('Retail strategy')).toBeInTheDocument();
    expect(within(row).getByText(everyone('default').find((p) => p.role === 'VP of Retail')?.name as string)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: name('Trade Marketing Specialist') }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Rights by module')).toBeInTheDocument();
    expect(within(sheet).getAllByText('View, Approve').length).toBeGreaterThan(0);
    expect(within(sheet).getByText('Proposed')).toBeInTheDocument();
    expect(within(sheet).getByText('Approves trade spend lines within the trade budget only.')).toBeInTheDocument();
    expect(within(sheet).getByText(/Trade accounts are not records in this demo/)).toBeInTheDocument();
    expect(within(sheet).getByText(/Every other module is denied/)).toBeInTheDocument();
    /* ACCESS-001: the CMO cannot become anyone from a profile. */
    expect(within(sheet).queryByRole('button', { name: /Sign in as|View as/ })).not.toBeInTheDocument();
  }, 45_000);

  it('lets only the Platform Admin view as a person, read only, with a reason (ACCESS-001)', async () => {
    mount('/access', 'Platform Admin');
    fireEvent.click(await screen.findByRole('button', { name: name('AI Ops Lead') }));
    fireEvent.click(await screen.findByRole('button', { name: `View as ${name('AI Ops Lead')}, read only` }));
    fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Checking the AI Ops home' } });
    fireEvent.click(screen.getByRole('button', { name: `View as ${name('AI Ops Lead')}` }));
    await waitFor(() => expect(window.location.pathname).toBe('/marcomm/ai-context'));
    expect(localStorage.getItem('marcomm-role')).toBe('AI Ops Lead');
    expect(JSON.parse(localStorage.getItem('marcomm-view-as') ?? '{}').reason).toBe('Checking the AI Ops home');
    expect(await screen.findByText(new RegExp(`Viewing as ${name('AI Ops Lead')}, read only`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    await waitFor(() => expect(localStorage.getItem('marcomm-role')).toBe('Platform Admin'));
    expect(localStorage.getItem('marcomm-view-as')).toBeNull();
  }, 45_000);

  it('gives a manager their team\'s review and nothing of anyone else\'s', async () => {
    const manager = orgPersonIdOf('SEO Manager');
    mount('/access?tab=review', 'SEO Manager', manager);
    expect(await screen.findByRole('button', { name: `Confirm ${name('SEO Specialist')}` })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Access review (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simulate deadline passing' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'People and scopes' })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(name('Copywriter'));
  }, 45_000);

  it('shows all eight codes for a structure role, marks proposed, and lists no denied module', async () => {
    mount('/access?tab=matrix', 'CMO');
    const picker = await screen.findByRole('combobox', { name: 'Role' });
    fireEvent.keyDown(picker, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Trade Marketing Specialist' }));
    const header = await screen.findByRole('columnheader', { name: 'Configure' });
    const headers = within(header.closest('tr') as HTMLElement).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Module', 'View', 'Create', 'Edit', 'Submit', 'Approve', 'Export', 'Publish', 'Configure']);
    expect(screen.getByTestId('matrix-planning')).toHaveTextContent('Proposed');
    expect(screen.queryByTestId('matrix-budget')).toBeInTheDocument();
    expect(screen.queryByTestId('matrix-campaigns')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matrix-creative')).not.toBeInTheDocument();
  }, 45_000);

  it('keeps five columns for a role outside the structure', async () => {
    mount('/access?tab=matrix', 'Campaign Manager');
    await screen.findByRole('columnheader', { name: 'Approve' });
    expect(screen.queryByRole('columnheader', { name: 'Configure' })).not.toBeInTheDocument();
  }, 45_000);

  it('masks budget figures for a store role and shows them to a VP, on the same list', async () => {
    mount('/campaigns', 'Store Manager');
    await screen.findByRole('heading', { name: /Campaigns/ });
    expect(await waitFor(() => {
      const masked = document.querySelectorAll('main [data-masked="true"]');
      expect(masked.length).toBeGreaterThan(0);
      return masked.length;
    })).toBeGreaterThan(0);
    cleanup();
    mount('/campaigns', 'VP of Retail');
    await screen.findByRole('heading', { name: /Campaigns/ });
    await waitFor(() => expect(document.querySelector('main table')).not.toBeNull());
    expect(document.querySelectorAll('main [data-masked="true"]').length).toBe(0);
  }, 45_000);

  it('opens customer contact details to the specialist, and masks them for a Brand Manager', async () => {
    mount('/customers?tab=profiles', 'Customer Relationship Specialist');
    await waitFor(() => expect(document.querySelector('main table tbody tr')).not.toBeNull());
    expect(document.querySelector('main table tbody')?.textContent).toContain('@');
    cleanup();
    mount('/customers?tab=profiles', 'Brand Manager');
    await waitFor(() => expect(document.querySelector('main table tbody tr')).not.toBeNull());
    expect(document.querySelector('main table tbody')?.textContent).not.toContain('@');
  }, 45_000);
});
