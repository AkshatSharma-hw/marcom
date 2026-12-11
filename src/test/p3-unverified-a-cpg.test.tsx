/**
 * Unverified checks U-01 to U-12 (Coverage appendix, Table C) on Meridian (cpg), each run
 * as its persona with the row's "How to check" steps.
 *  - U-01: the CMO drags Home Care onto the Head of Brand; the drop targets are the eight
 *    owners the picker offers (fixed: they were whoever owned a row, the Campaign Manager too).
 *  - U-02, U-04, U-05, U-06: Brand to Demand counts and stage records follow each role's scope.
 *  - U-03: Customer data > Sources for the Customer Relationship Specialist: the row carries
 *    owner, schedule and last error, and no source links to Integrations, which the role
 *    cannot open (fixed).
 *  - U-07: a play the Distributor Account Lead assigns leaves the CDP activation pairs alone.
 *  - U-08, U-09: a Meridian trade account has no Pipeline tab, Create opportunity or Lost pipeline tile.
 *  - U-10: an audience record's Targeting and Consent tabs for the Regional Marketing Lead, India
 *    hold India records only (fixed: a Brazil page communication showed) and no raw ids.
 *  - U-11: the Internal Communications Manager's audiences page holds the employee audience.
 *  - U-12: the agency's Ideation hub holds its assigned campaigns' ideas and offers no create or promote.
 */

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AccountRoute } from '@/components/accounts/AccountRoute';
import { TooltipProvider } from '@/components/ui/tooltip';
import { routablePeople } from '@/data/enterprise/access';
import { getEnterpriseDB } from '@/data/enterprise';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { targetOwnerOptions } from '@/data/enterprise/strategyPack';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AccountsPage from '@/pages/AccountsPage';
import AudienceDetail from '@/pages/AudienceDetail';
import AudiencesPage from '@/pages/AudiencesPage';
import CustomersPage from '@/pages/CustomersPage';
import IdeationHub from '@/pages/IdeationHub';
import LifecyclePage from '@/pages/LifecyclePage';
import StrategyPage from '@/pages/StrategyPage';
import { DataProvider } from '@/store/DataProvider';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const campaign = (id: string) => db.campaigns.find((c) => c.id === id)!;

const CMO = 'STK-001';
const HEAD_OF_BRAND = 'STK-006';
const CAMPAIGN_MANAGER = 'STK-007';
const INTERNAL_COMMS = 'STK-009';
const AGENCY = 'STK-010';
const RML_INDIA = 'STK-G03';
const CARE = 'STK-O08';
const EVENT_EXEC = 'STK-O10';
const DISTRIBUTOR_LEAD = 'STK-O12';
const SALES_EXEC = 'STK-G01';
const CONTENT_STRATEGIST = 'STK-O29';
const MARTECH = 'STK-O34';

function signIn(userId: string): AppRole {
  const role = person(userId).role as AppRole;
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  localStorage.setItem('marcomm-role', role);
  return role;
}

const mountAs = (Page: () => JSX.Element | null, path: string, userId: string) => mountPage(Page as never, path, signIn(userId));

function mountRoute(path: string, route: string, element: JSX.Element, userId: string) {
  signIn(userId);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                <Route path={route} element={element} />
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

const auditOf = (entityId: string) =>
  ((JSON.parse(localStorage.getItem(`marcomm-store:${activeDemoPackId()}`) ?? '{}').audit ?? []) as { entityId: string; action: string; actorStakeholderId: string }[])
    .filter((a) => a.entityId === entityId);

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
  Object.values(toasts).forEach((t) => t.mockClear());
});

/* ------------------------------------------------------------------ */

describe('U-01: Strategy & goals cascade, drag a row onto an owner (CMO)', () => {
  it('drag reassignment exists; the drop targets are the eight owners the picker offers', async () => {
    mountAs(StrategyPage, '/strategy', CMO);
    const zones = await screen.findAllByTestId(/^owner-drop-/);
    const expected = targetOwnerOptions(people, undefined, PACK).map((p) => p.id);
    expect(zones.map((z) => z.dataset.testid?.replace('owner-drop-', ''))).toEqual(expected);
    /* Before the fix the Campaign Manager was a drop target because a channel row is theirs. */
    expect(screen.queryByTestId(`owner-drop-${CAMPAIGN_MANAGER}`)).toBeNull();
    expect(screen.getByText('Drag a row onto an owner to reassign it')).toBeInTheDocument();
  });

  it('dragging Home Care onto the Head of Brand asks, then changes the owner, writes the audit row and tells them', async () => {
    mountAs(StrategyPage, '/strategy', CMO);
    const row = (await screen.findAllByRole('row')).find((r) => r.getAttribute('draggable') === 'true' && within(r).queryByText('Home Care'))!;
    expect(row).toBeTruthy();
    fireEvent.dragStart(row);
    fireEvent.drop(screen.getByTestId(`owner-drop-${HEAD_OF_BRAND}`));
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Change owner of Home Care?');
    expect(confirm).toHaveTextContent('Head of Brand, Meridian will own this target. The change is written to the audit log and they are notified.');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Change owner' }));

    expect(toasts.success).toHaveBeenCalledWith('Owner of Home Care changed');
    expect(storedRows<{ id: string; ownerStakeholderId: string }>('strategy.cascadeOwners')).toContainEqual(
      expect.objectContaining({ id: 'CAS-BU-HC', ownerStakeholderId: HEAD_OF_BRAND }),
    );
    expect(auditOf('CAS-BU-HC')).toEqual([expect.objectContaining({ actorStakeholderId: CMO })]);
    expect(storedRows<{ recipientStakeholderId: string; message: string }>('notifications')).toContainEqual(
      expect.objectContaining({ recipientStakeholderId: HEAD_OF_BRAND, message: 'You now own the Home Care target.' }),
    );
    expect(screen.getByRole('combobox', { name: 'Owner of Home Care' })).toHaveTextContent('Head of Brand, Meridian');
  });

  it('the cascade owners in the seed are all among the eight, except the channel rows the Campaign Manager runs', () => {
    const allowed = new Set(targetOwnerOptions(people, undefined, PACK).map((p) => p.id));
    const outside = getEnterpriseDB(PACK).cascadeNodes.filter((n) => !allowed.has(n.ownerStakeholderId));
    expect(new Set(outside.map((n) => n.ownerStakeholderId))).toEqual(new Set([CAMPAIGN_MANAGER]));
    expect(outside.every((n) => n.level === 'region' || n.level === 'channel')).toBe(true);
  });
});

/* ------------------------------------------------------------------ */

const stageIds = () => [...document.querySelectorAll('li span.font-mono')].map((s) => s.textContent ?? '');
const placedTotal = () => Number(/(\d+) records? placed across 8 stages/.exec(document.body.textContent ?? '')?.[1]);
const tileCount = (label: string) =>
  Number(new RegExp(`^${label} — show the (\\d+) records? at this stage$`).exec(
    [...document.querySelectorAll('a[title]')].map((a) => a.getAttribute('title') ?? '').find((t) => t.startsWith(`${label} — `)) ?? '',
  )?.[1]);
const STAGES = ['Govern', 'Understand', 'Plan', 'Create', 'Comply', 'Activate', 'Measure', 'Learn'];

async function activateCampaigns(userId: string): Promise<string[]> {
  mountAs(LifecyclePage, '/lifecycle?stage=activate', userId);
  await screen.findByText(/^Records at Activate/);
  const ids = stageIds().filter((id) => id.startsWith('CMP-'));
  cleanup();
  return ids;
}

describe('U-02, U-04, U-05, U-06: Brand to Demand follows each role\'s scope', () => {
  it('U-02: the Customer Relationship Specialist\'s Activate drill-down lists India campaigns only; the CMO\'s holds others', async () => {
    const care = await activateCampaigns(CARE);
    expect(care.length).toBeGreaterThan(0);
    for (const id of care) expect(campaign(id).regionIds, id).toContain('REG-IN');
    const cmo = await activateCampaigns(CMO);
    const elsewhere = cmo.filter((id) => !(campaign(id).regionIds ?? []).includes('REG-IN'));
    expect(elsewhere.length).toBeGreaterThan(0);
    for (const id of elsewhere) expect(care).not.toContain(id);
  });

  it('U-02: the specialist opens on its own stages (Activate, Measure) and each drill-down row of an unreachable page is not a link', async () => {
    mountAs(LifecyclePage, '/lifecycle?stage=measure', CARE);
    await screen.findByText(/^Records at Measure/);
    /* The specialist reaches no campaign page, so a campaign row is plain text. */
    const panel = screen.getByText(/^Records at Measure/).closest('.rounded-xl') as HTMLElement;
    expect(within(panel).queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/campaigns'))).toEqual([]);
  });

  it('U-04: the Content Strategist reads "n records placed across 8 stages", the tiles add up to it, and Govern holds 0', async () => {
    mountAs(LifecyclePage, '/lifecycle', CONTENT_STRATEGIST);
    await screen.findByText(/records placed across 8 stages/);
    fireEvent.click(screen.getByTestId('own-stages'));
    const total = placedTotal();
    expect(total).toBeGreaterThan(0);
    expect(STAGES.reduce((sum, s) => sum + tileCount(s), 0)).toBe(total);
    expect(tileCount('Govern')).toBe(0);
    /* Two brands, not five: fewer records than the CMO reads. */
    cleanup();
    mountAs(LifecyclePage, '/lifecycle', CMO);
    await screen.findByText(/records placed across 8 stages/);
    expect(placedTotal()).toBeGreaterThan(total);
  });

  it('U-05: the Event Executive (India) reads India campaigns only, the same count as the other India specialist', async () => {
    const event = await activateCampaigns(EVENT_EXEC);
    for (const id of event) expect(campaign(id).regionIds, id).toContain('REG-IN');
    mountAs(LifecyclePage, '/lifecycle', EVENT_EXEC);
    await screen.findByText(/records placed across 8 stages/);
    const eventTotal = placedTotal();
    cleanup();
    mountAs(LifecyclePage, '/lifecycle', CARE);
    await screen.findByText(/records placed across 8 stages/);
    expect(placedTotal()).toBe(eventTotal);
  });

  it('U-06: the Distributor Account Lead reads Sparkle Dish records only', async () => {
    const lead = await activateCampaigns(DISTRIBUTOR_LEAD);
    expect(lead.length).toBeGreaterThan(0);
    for (const id of lead) expect(campaign(id).brandId, id).toBe('BRD-001');
    mountAs(LifecyclePage, '/lifecycle?stage=activate', DISTRIBUTOR_LEAD);
    await screen.findByText(/^Records at Activate/);
    const text = document.body.textContent ?? '';
    for (const other of db.campaigns.filter((c) => c.brandId !== 'BRD-001')) expect(text).not.toContain(other.name);
  });
});

/* ------------------------------------------------------------------ */

describe('U-03: Customer data > Sources, source detail (Customer Relationship Specialist)', () => {
  const connectors = getCustomerDataSeed(PACK).connectors;

  it('each row shows the owner, schedule and last error, and no source links to Integrations, which the role cannot open', async () => {
    mountAs(CustomersPage, '/customers?tab=sources', CARE);
    const failed = connectors.find((c) => c.status === 'Failed')!;
    const row = (await screen.findByText(failed.name)).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent(failed.lastError as string);
    expect(row).toHaveTextContent(failed.schedule);
    expect(row).toHaveTextContent(person(failed.ownerStakeholderId as string).name);
    expect(row).toHaveTextContent(`Retried in Integrations by ${person(failed.ownerStakeholderId as string).name}.`);
    expect(screen.queryAllByRole('link', { name: /Open field mapping for/ })).toEqual([]);
    expect(screen.queryByRole('link', { name: 'Retry in integrations' })).toBeNull();
    expect(screen.getByText(/made in Integrations by each source's data owner/)).toBeInTheDocument();
  });

  it('the Marketing Automation Specialist, who holds Integrations, still opens a source there', async () => {
    mountAs(CustomersPage, '/customers?tab=sources', MARTECH);
    const link = await screen.findByRole('link', { name: `Open field mapping for ${connectors[0].name}` });
    expect(link).toHaveAttribute('href', `/integrations?connector=${connectors[0].id}`);
  });
});

/* ------------------------------------------------------------------ */

describe('U-07: Activation pairs after the Distributor Account Lead assigns a play', () => {
  const pairs = async () => {
    mountAs(CustomersPage, '/customers?tab=activation', CARE);
    const line = await screen.findByText(/audience and destination pairs? ·/);
    const count = Number(/(\d+) audience and destination pair/.exec(line.textContent ?? '')?.[1]);
    cleanup();
    return count;
  };

  it('an account play syncs the account audience, not a CDP audience, so the count stays', async () => {
    const before = await pairs();
    expect(before).toBeGreaterThan(0);

    const distributor = getAccountsSeed(PACK).accounts.find((a) => a.name === 'Shree Ganesh Distributors')!;
    mountRoute(`/accounts/${distributor.id}`, '/accounts/:id', <AccountRoute><AccountsPage /></AccountRoute>, DISTRIBUTOR_LEAD);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Plays' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign play' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/ assigned$/), expect.anything()));
    expect(storedRows('accounts.playAssignments').length).toBe(getAccountsSeed(PACK).assignments.length + 1);
    cleanup();

    expect(await pairs()).toBe(before);
  });
});

/* ------------------------------------------------------------------ */

describe('U-08, U-09: no B2B pipeline on a Meridian trade account', () => {
  const accounts = getAccountsSeed(PACK).accounts;

  it('U-08: the Distributor Account Lead\'s account has no Pipeline tab and no Create opportunity (ACC-001)', async () => {
    const distributor = accounts.find((a) => a.name === 'Shree Ganesh Distributors')!;
    mountRoute(`/accounts/${distributor.id}`, '/accounts/:id', <AccountRoute><AccountsPage /></AccountRoute>, DISTRIBUTOR_LEAD);
    const tabs = (await screen.findAllByRole('tab')).map((t) => t.textContent);
    expect(tabs).toEqual(['Overview', 'Customer contacts', 'Joint business plan', 'Listings', 'Promotions', 'Plays', 'Trade terms', 'Orders', 'History']);
    expect(screen.queryByRole('button', { name: /Create opportunity/ })).toBeNull();
  });

  it('U-09: the Sales Executive\'s Bazaar Square reads no "Lost pipeline" tile in any case', async () => {
    const account = accounts.find((a) => a.name === 'Bazaar Square')!;
    mountRoute(`/accounts/${account.id}`, '/accounts/:id', <AccountRoute><AccountsPage /></AccountRoute>, SALES_EXEC);
    await screen.findAllByRole('tab');
    expect(screen.queryByRole('tab', { name: 'Pipeline' })).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(/lost pipeline/i);
  });
});

/* ------------------------------------------------------------------ */

describe('U-10: audience record tabs for the Regional Marketing Lead, India', () => {
  const RAW_ID = /\b(STK|SEG|AUD|CNT|CMP)-[A-Z0-9]+\b/;
  const openTab = (name: RegExp | string) => {
    fireEvent.mouseDown(screen.getByRole('tab', { name }));
    return document.querySelector('[role=tabpanel][data-state=active]') as HTMLElement;
  };
  const indiaCampaign = (id: string) => (campaign(id).regionIds ?? []).includes('REG-IN');

  it('an India and Brazil audience lists India communications only; the Brazil page is not the role\'s (fixed)', async () => {
    mountRoute('/audiences/AUD-002', '/audiences/:id', <AudienceDetail />, RML_INDIA);
    const targeting = openTab('Targeting');
    expect(targeting).toHaveTextContent('Glow Pure serum: be first to hear');
    /* COM-031 is the Brazil daily cream page; its only version is pt-BR for Brazil. */
    expect(targeting).not.toHaveTextContent('Glow Pure daily cream page, Brazil');
    const campaignLinks = within(targeting).queryAllByRole('link').map((a) => a.getAttribute('href') ?? '').filter((h) => h.startsWith('/campaigns/'));
    for (const href of campaignLinks) expect(indiaCampaign(href.split('/')[2])).toBe(true);
  });

  it('the Targeting and Consent & suppression tabs show names, not raw ids, on every India audience', async () => {
    for (const audience of db.audiences.filter((a) => a.regionIds.includes('REG-IN'))) {
      mountRoute(`/audiences/${audience.id}`, '/audiences/:id', <AudienceDetail />, RML_INDIA);
      const targeting = openTab('Targeting');
      /* A communication shows its own id under its subject, as every list does; no other raw id. */
      expect((targeting.textContent ?? '').replace(/COM-\d+/g, ''), audience.id).not.toMatch(RAW_ID);
      const consent = openTab(/Consent/);
      expect(consent.textContent ?? '', audience.id).not.toMatch(RAW_ID);
      cleanup();
    }
  });

  it('a UK-only audience is out of the role\'s scope', async () => {
    mountRoute('/audiences/AUD-004', '/audiences/:id', <AudienceDetail />, RML_INDIA);
    expect(await screen.findByText(/This audience is outside your brands and regions \(India\)/)).toBeInTheDocument();
  });

  it('the Campaign Manager, who holds every market, still sees the Brazil page communication', async () => {
    mountRoute('/audiences/AUD-002', '/audiences/:id', <AudienceDetail />, CAMPAIGN_MANAGER);
    expect(openTab('Targeting')).toHaveTextContent('Glow Pure daily cream page, Brazil');
  });
});

/* ------------------------------------------------------------------ */

describe('U-11: Audiences & personas for the Internal Communications Manager', () => {
  it('the page holds the employee audience the role sends to, so it stays in the nav', async () => {
    mountAs(AudiencesPage, '/audiences', INTERNAL_COMMS);
    const employees = db.audiences.find((a) => a.name === 'Meridian employees')!;
    expect(await screen.findByText(employees.name)).toBeInTheDocument();
    expect(screen.getByText(employees.name).closest('tr')).toHaveTextContent('employee');
  });
});

/* ------------------------------------------------------------------ */

describe('U-12: Ideation hub for the Account Director, Saltmarsh Creative', () => {
  it('lists only the ideas behind campaigns assigned to the agency and offers no New idea or Promote', async () => {
    mountAs(IdeationHub, '/ideas', AGENCY);
    expect(await screen.findByText('behind campaigns assigned to Saltmarsh Creative')).toBeInTheDocument();
    const shown = db.ideas.filter((i) => screen.queryAllByText(i.title).length > 0);
    expect(shown.map((i) => i.id)).toEqual(['IDE-002']);
    /* Ideas on the agency's brands but not behind its campaigns stay out. */
    expect(screen.queryByText('Sparkle Dish refill pouch with a subscription')).toBeNull();
    expect(screen.queryByRole('button', { name: /New idea/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Promote to campaign/ })).toBeNull();
  });
});
