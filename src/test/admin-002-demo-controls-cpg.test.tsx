/**
 * ADMIN-002, XC-013 (Simulate controls) and CONN-008 (simulated redemption) on Meridian.
 * Check: as Brand Manager, Home Care, no page shows a Simulate button; as Platform Admin,
 * Administration > Demo controls lists them, each with a confirm dialog. Each control calls
 * the action its page used to call; the per-page tests (access-jobs-cpg, integrations,
 * adtech, market, automation, execution, p1-execution-cpg, accounts, connectors) drive them.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DemoControls } from '@/components/admin/DemoControls';
import { ADTECH_COLLECTIONS } from '@/data/enterprise/adtech';
import { accessPeople } from '@/data/enterprise/access';
import { feedProviderLabel } from '@/data/enterprise/market';
import type { AppRole } from '@/data/types';
import AccessPage from '@/pages/AccessPage';
import AccountsPage from '@/pages/AccountsPage';
import AdminPage from '@/pages/AdminPage';
import AdtechPage from '@/pages/AdtechPage';
import AutomationPage from '@/pages/AutomationPage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import ExecutionPage from '@/pages/ExecutionPage';
import IntegrationsPage from '@/pages/IntegrationsPage';
import MarketIntelligencePage from '@/pages/MarketIntelligencePage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const people = accessPeople('cpg');
const byName = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const ADMIN = byName('Marketing Technology Admin, Meridian');
const BRAND_MANAGER = byName('Brand Manager, Home Care');

/** Every control that moved, by its button name. */
const MOVED = [
  'Simulate deadline passing', 'Simulate hourly sync', 'Simulate a failed run', 'Simulate next day',
  `Simulate ${feedProviderLabel('Klue', 'cpg')} sync`, `Simulate ${feedProviderLabel('Crayon', 'cpg')} sync`, 'Simulate 1 hour passing', 'Simulate 24 hours passing', 'Miss next milestone', 'Run sync cycle',
  'Simulate a redemption',
];
const movedOnScreen = () =>
  screen.queryAllByRole('button').filter((b) => {
    const text = b.textContent?.trim() ?? '';
    const label = b.getAttribute('aria-label') ?? '';
    return MOVED.some((m) => text.startsWith(m)) || /^(Simulate: miss next milestone|Record a use of)/.test(label) || text === 'Record use'
      || text.startsWith('Run sync cycle');
  });

const signIn = (person: { id: string; role: AppRole }) => localStorage.setItem('marcomm-user', person.id);

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ADMIN-002: one Platform Admin demo panel', () => {
  it('as Marketing Technology Admin, Administration > Demo controls lists every control by page', async () => {
    signIn(ADMIN);
    mountPage(AdminPage, '/admin', ADMIN.role);
    const panel = await screen.findByTestId('demo-controls');
    for (const page of ['Roles & access', 'Integrations', 'AdTech & paid media', 'Market intelligence', 'Lifecycle automation', 'Campaign execution', 'Accounts & ABM', 'Channel connectors']) {
      expect(within(panel).getByRole('group', { name: page })).toBeInTheDocument();
    }
    for (const name of MOVED) expect(within(panel).getByRole('button', { name })).toBeInTheDocument();
    /* The approval clock (AGOV-001) and Restore shipped data stay beside it. */
    expect(screen.getByTestId('demo-clock-control')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restore shipped data/ })).toBeInTheDocument();
  });

  it('each control asks first and says what changes for everyone; Cancel changes nothing', async () => {
    signIn(ADMIN);
    mountPage(DemoControls, '/admin', ADMIN.role);
    const before = storedRows(ADTECH_COLLECTIONS.dailyFacts).length;
    fireEvent.click(within(await screen.findByRole('group', { name: 'AdTech & paid media' })).getByRole('button', { name: 'Simulate next day' }));
    const dialog = await screen.findByTestId('decision-confirm');
    expect(within(dialog).getByRole('heading', { name: 'Simulate the next day of delivery?' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Every active media line delivers one more day, for every persona.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(storedRows(ADTECH_COLLECTIONS.dailyFacts).length).toBe(before);
    /* Confirmed, it delivers. */
    fireEvent.click(within(screen.getByRole('group', { name: 'AdTech & paid media' })).getByRole('button', { name: 'Simulate next day' }));
    fireEvent.click(within(await screen.findByTestId('decision-confirm')).getByRole('button', { name: 'Simulate' }));
    await waitFor(() => expect(storedRows(ADTECH_COLLECTIONS.dailyFacts).length).toBeGreaterThan(before));

    fireEvent.click(within(screen.getByRole('group', { name: 'Roles & access' })).getByRole('button', { name: 'Simulate deadline passing' }));
    expect(await screen.findByTestId('decision-confirm')).toHaveTextContent(/unconfirmed lines lapse and those people lose every grant, for every persona/);
  });

  it('CONN-008: the simulated redemption opens the use dialog for the chosen code', async () => {
    signIn(ADMIN);
    mountPage(DemoControls, '/admin', ADMIN.role);
    const group = within(await screen.findByRole('group', { name: 'Channel connectors' }));
    expect(group.getByRole('button', { name: 'Simulate a redemption' })).toBeDisabled();
    fireEvent.keyDown(group.getByRole('combobox', { name: 'Code' }), { key: 'ArrowDown' });
    fireEvent.click((await screen.findAllByRole('option'))[0]);
    fireEvent.click(group.getByRole('button', { name: 'Simulate a redemption' }));
    expect(await screen.findByRole('dialog', { name: /^Record a use of / })).toBeInTheDocument();
  });

  it('renders nothing for anyone but the Platform Admin', () => {
    signIn(BRAND_MANAGER);
    mountPage(DemoControls, '/admin', BRAND_MANAGER.role);
    expect(screen.queryByTestId('demo-controls')).not.toBeInTheDocument();
  });
});

describe('ADMIN-002 Check: as Brand Manager, Home Care, no page shows a Simulate button', () => {
  const pages: [string, ComponentType, string][] = [
    ['Roles & access review', AccessPage, '/access?tab=review'],
    ['Roles & access role changes', AccessPage, '/access?tab=changes'],
    ['AdTech daily monitor', AdtechPage, '/adtech?tab=monitor'],
    ['Market intelligence competitors', MarketIntelligencePage, '/market?tab=competitors'],
    ['Lifecycle automation SLA', AutomationPage, '/automation?tab=sla'],
    ['Campaign execution health', ExecutionPage, '/execution?tab=health'],
    ['Channel connectors codes', ConnectorsPage, '/connectors?tab=codes'],
    ['Integrations monitoring', IntegrationsPage, '/integrations?tab=monitoring'],
    ['Accounts', AccountsPage, '/accounts'],
  ];

  it.each(pages)('%s', async (_label, Page, path) => {
    signIn(BRAND_MANAGER);
    mountPage(Page, path, BRAND_MANAGER.role);
    await screen.findAllByRole('heading');
    expect(movedOnScreen().map((b) => b.textContent)).toEqual([]);
  });

  it('nor for the Platform Admin, who uses the panel instead', async () => {
    signIn(ADMIN);
    mountPage(IntegrationsPage, '/integrations?tab=monitoring', ADMIN.role);
    await screen.findAllByRole('heading');
    expect(movedOnScreen()).toEqual([]);
  });
});
