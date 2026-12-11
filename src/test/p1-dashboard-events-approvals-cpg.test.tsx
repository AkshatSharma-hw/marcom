/**
 * Meridian (CPG) fix list, dashboard, board pack, events, approvals, approval governance and
 * accounts batch: DASH-001 to DASH-004, BOARD-001, BOARD-002, EVT-002, EVT-003, APPR-005,
 * APPR-006, AGOV-003, AGOV-005, ACC-003 and ACC-004. Each check is proved on the data and,
 * where it is about what a role sees, on the mounted page.
 */

import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountRoute } from '@/components/accounts/AccountRoute';
import { TooltipProvider } from '@/components/ui/tooltip';
import { accountsForViewer, plansWithAccountOwner, routablePeople } from '@/data/enterprise/access';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { EXECUTION_COLLECTIONS, getExecutionSeed, type ExecutionTask } from '@/data/enterprise/execution';
import { approvalWithSentence, spentApprovalNotices } from '@/data/enterprise/approvalGov';
import { getPackDB } from '@/data/seed';
import { ownedWork, ownedWorkLine } from '@/data/selectors/ownedWork';
import type { AppRole } from '@/data/types';
import { communicationsInEventWindow, eventSendLabel } from '@/lib/eventWindow';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AccountsPage from '@/pages/AccountsPage';
import ApprovalGovernancePage from '@/pages/ApprovalGovernancePage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import BoardPackPage from '@/pages/BoardPackPage';
import CommandCenter from '@/pages/CommandCenter';
import EventsPage from '@/pages/EventsPage';
import PerformancePage from '@/pages/PerformancePage';
import { DataProvider } from '@/store/DataProvider';
import { installPageStubs, mountPage, storeRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const db = getPackDB('cpg');
const people = routablePeople('cpg');
const person = (name: string) => people.find((p) => p.name === name) as (typeof people)[number];
const TODAY = '2026-10-31';

const mountAs = (Page: Parameters<typeof mountPage>[0], path: string, role: AppRole, userId?: string) => {
  if (userId) localStorage.setItem('marcomm-user', userId);
  return mountPage(Page, path, role);
};
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DASH-001: Work in hand counts the work the person owns', () => {
  it('the Campaign Manager owns the December price-off brief: its sign-off is in the line', () => {
    const items = ownedWork('STK-007', {
      briefs: [{ id: 'BRF-008', title: 'Sparkle Dish festive price-off, UK', ownerStakeholderId: 'STK-007' }],
      openApprovals: [{ id: 'APR-008', subjectEntity: 'Brief', subjectId: 'BRF-008', dueAt: '2026-11-01T10:00:00Z' }],
      tasks: [],
      plans: [],
      accounts: [],
    }, TODAY);
    expect(ownedWorkLine(items)).toBe('1 sign-off due: Sparkle Dish festive price-off, UK, Nov 1');
  });

  it('as Campaign Manager the summary includes the owned brief sign-offs', async () => {
    mountAs(CommandCenter, '/dashboard', 'Campaign Manager');
    const heading = await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    expect(heading.textContent).toMatch(/sign-offs? due/);
    expect(heading.textContent).toMatch(/tasks? due/);
  });

  it('a task assigned to the Content Lead is listed under "My tasks" on the Content Lead\'s home', async () => {
    const task: ExecutionTask = {
      id: 'TSK-900', campaignId: 'CMP-008', title: 'Confirm salon partner list for Brazil launch', ownerStakeholderId: 'STK-002',
      personaId: '', status: 'To do', startDate: '2026-11-01', dueDate: '2026-12-30', dependsOn: [],
    };
    storeRows(EXECUTION_COLLECTIONS.tasks, [...getExecutionSeed('cpg').tasks, task]);
    mountAs(CommandCenter, '/dashboard', 'Content Manager');
    const card = await screen.findByTestId('my-tasks', {}, { timeout: 10_000 });
    expect(within(card).getByText('My tasks')).toBeInTheDocument();
    expect(within(card).getByText('Confirm salon partner list for Brazil launch')).toBeInTheDocument();
  });

  it('the Key Account Executive\'s overdue plan milestone is on their home', async () => {
    const kae = person('Key Account Executive, Retailer Accounts');
    const seed = getAccountsSeed('cpg');
    const plans = plansWithAccountOwner(seed.plans, seed.accounts, 'cpg');
    const items = ownedWork(kae.id, { briefs: [], openApprovals: [], tasks: [], plans, accounts: seed.accounts }, TODAY);
    expect(items.some((i) => i.kind === 'milestone')).toBe(true);
    mountAs(CommandCenter, '/dashboard', 'Account Executive' as AppRole, kae.id);
    const card = await screen.findByTestId('my-tasks', {}, { timeout: 10_000 });
    expect(within(card).getAllByText('Account milestone · past its date').length).toBeGreaterThan(0);
  });
});

describe('DASH-002: a late campaign is on the Brand Manager\'s at-risk card', () => {
  it('as Brand Manager, Home Care, Multi-buy Season — India reads "Late: peak week Oct 14 missed"', async () => {
    mountAs(CommandCenter, '/dashboard', 'Brand Manager', 'STK-G09');
    await screen.findByText('Work in hand', {}, { timeout: 10_000 });
    expect(text()).toContain('Sparkle Dish Multi-buy Season — India');
    expect(text()).toContain('Late: peak week Oct 14 missed');
  });
});

describe('DASH-003 (already fixed in round 7): an agency reads no approver, SLA breach or org count', () => {
  it('as Account Director, Saltmarsh Creative', async () => {
    mountAs(CommandCenter, '/dashboard', 'Agency User');
    await screen.findByText('Work in hand', {}, { timeout: 10_000 });
    expect(text()).not.toContain('SLA breached');
    expect(text()).not.toContain('open across the org');
    expect(text()).not.toContain('Chief Marketing Officer, Meridian');
    expect(text()).toContain('Nothing is assigned to you.');
  });
});

describe('DASH-004: the engagement tile never reads a dash', () => {
  it('as Head of Brand, the tile shows a rate or "No engagement data in scope"', async () => {
    mountAs(CommandCenter, '/dashboard', 'Brand Manager', 'STK-006');
    await screen.findByText('Work in hand', {}, { timeout: 10_000 });
    const tile = screen.queryByText('Avg engagement rate');
    if (tile) expect(tile.parentElement?.textContent).toMatch(/\d+(\.\d+)?%/);
    else expect(screen.getByTestId('engagement-empty')).toHaveTextContent('No engagement data in scope');
    expect(text()).not.toMatch(/Avg engagement rate\s*—/);
  });
});

describe('BOARD-001 (already fixed) and BOARD-002', () => {
  it('the Board pack and Performance give the same "on track" count', async () => {
    mountAs(BoardPackPage, '/reports', 'Executive');
    await screen.findAllByText(/KPI attainment/i, {}, { timeout: 10_000 });
    const board = text().match(/(\d+) of (\d+) KPIs on track · mean across the \2 KPIs with results/);
    expect(board).not.toBeNull();
    /* BOARD-002: no ISO date on the page. */
    expect(text()).not.toMatch(/\b2026-\d\d-\d\d\b/);
    expect(text()).toMatch(/Last updated [A-Z][a-z]{2} \d{1,2}, 2026\./);
    cleanup();
    mountAs(PerformancePage, '/performance', 'Executive');
    await screen.findAllByText(/KPIs on track/i, {}, { timeout: 10_000 });
    const perf = text().match(/KPIs on track(\d+) of \d+/);
    expect(perf?.[1]).toBe(board?.[1]);
  });
});

describe('EVT-002: communications in the event window are counted', () => {
  it('Silk Hair sampling days holds the Repair routine email and social sends', () => {
    const event = db.events.find((e) => e.id === 'EVT-005')!;
    const comms = communicationsInEventWindow(db, event);
    expect(comms.map((c) => c.id).sort()).toEqual(['COM-012', 'COM-013']);
    expect(eventSendLabel(comms[0], event)).toBe('Live series, sending Nov 14 – Nov 15, 2026');
  });

  it('the card reads a count above 0', async () => {
    mountAs(EventsPage, '/events', 'CMO');
    await screen.findAllByText('Silk Hair sampling days', {}, { timeout: 10_000 });
    expect(text()).toContain('Communications in event window (2)');
    expect(text()).toContain('Repair routine email series');
  });
});

describe('EVT-003: the Events page in CPG terms', () => {
  it('subtitle and event types', async () => {
    expect(Object.fromEntries(db.events.map((e) => [e.id, e.eventType]))).toMatchObject({
      'EVT-002': 'activation', 'EVT-003': 'tradeshow', 'EVT-004': 'internal', 'EVT-005': 'sampling', 'EVT-006': 'internal',
    });
    mountAs(EventsPage, '/events', 'CMO');
    expect(await screen.findByText('In-store activations, sampling days and trade events', {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getAllByText('Sampling').length).toBeGreaterThan(0);
    expect(screen.getAllByText('In-store activation').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Trade show').length).toBeGreaterThan(0);
  });
});

describe('APPR-005: the team card and the empty state agree', () => {
  it('with items in the cards above, the queue never reads "No approvals waiting"', async () => {
    /* The Creative Lead has two claim requests waiting on its signature and nothing in My queue. */
    const lead = person('Creative Lead, Enterprise Marketing');
    mountAs(ApprovalsInbox, '/approvals', lead.role as AppRole, lead.id);
    await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    const chips = await screen.findAllByText(/^\d+ waiting$/);
    const cards = chips.reduce((sum, c) => sum + Number((c.textContent ?? '0').split(' ')[0]), 0);
    expect(cards).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByText('No approvals waiting')).toBeNull());
    expect(text()).toContain(`${cards} more waiting on you below`);
  });
});

describe('APPR-006 (already fixed in round 7): a decision clears its reminders', () => {
  it('deciding the shelf talker (APR-025) takes the Content Lead\'s reminder down', () => {
    const reminder = {
      id: 'NTF-GOV-REM-APR-025', notifKind: 'approval-due' as const, subjectEntity: 'Content' as const, subjectId: 'CNT-024',
    };
    expect(spentApprovalNotices('APR-025', { entity: 'Content', id: 'CNT-024' }, [reminder])).toEqual([reminder.id]);
  });
});

describe('AGOV-003 (already fixed with XC-020): no dead "Raise an approval"', () => {
  it('as Brand Manager, Beauty & Personal Care the fast-track empty state has no button', async () => {
    const bm = person('Brand Manager, Beauty & Personal Care');
    mountAs(ApprovalGovernancePage, '/approval-governance?tab=fast-track', 'Brand Manager', bm.id);
    await screen.findAllByText(/Fast track/, {}, { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: /Raise an approval/ })).toBeNull();
  });
});

describe('AGOV-005: queue subjects link only where the record opens', () => {
  it('as Head of Brand, APR-002 is plain text with its approver, and nothing routed elsewhere is a link', async () => {
    mountAs(ApprovalGovernancePage, '/approval-governance?tab=queue', 'Brand Manager', 'STK-006');
    await screen.findAllByText('APR-002', {}, { timeout: 10_000 });
    const plain = screen.getAllByTestId('queue-subject-text').map((n) => n.textContent ?? '');
    expect(plain).toContain('Glow Pure lightweight serum, launch narrative · with Chief Marketing Officer, Meridian');
    expect(plain).toContain('Glow Pure Lightweight Serum Launch — India · with Chief Marketing Officer, Meridian, escalated to Chief Executive, Meridian Consumer Group');
    expect([...document.querySelectorAll('a')].filter((a) => a.getAttribute('href')?.startsWith('/approvals/'))).toHaveLength(0);
  });

  it('an item the viewer decides stays a link that opens its record (Content Lead, APR-025)', async () => {
    mountAs(ApprovalGovernancePage, '/approval-governance?tab=queue', 'Content Manager', 'STK-002');
    await screen.findAllByText('APR-025', {}, { timeout: 10_000 });
    const own = screen.getByText('APR-025').parentElement as HTMLElement;
    expect(within(own).getByRole('link', { name: 'December price-off shelf talker' })).toHaveAttribute('href', '/approvals/APR-025');
  });

  it('the record page names the person it is with, never the base role', () => {
    expect(approvalWithSentence('Chief Marketing Officer, Meridian')).toBe(
      'This approval is with Chief Marketing Officer, Meridian. You can open it once it is assigned to you or you own its subject.',
    );
  });
});

describe('ACC-003: the account owner edits their own plan', () => {
  it('as Customer Success Manager, the owned account has no "Read only" and the plan owner is the CSM', async () => {
    const csm = person('Customer Success Manager, Distributor Accounts');
    const seed = getAccountsSeed('cpg');
    const own = accountsForViewer(seed.accounts, 'Customer Success Manager' as AppRole, csm.id, 'cpg');
    const planned = own.find((a) => seed.plans.some((p) => p.accountId === a.id));
    expect(planned).toBeDefined();
    const plan = plansWithAccountOwner(seed.plans, seed.accounts, 'cpg').find((p) => p.accountId === planned!.id)!;
    expect(plan.ownerStakeholderId).toBe(csm.id);

    localStorage.setItem('marcomm-role', 'Customer Success Manager');
    localStorage.setItem('marcomm-user', csm.id);
    render(
      <MemoryRouter initialEntries={[`/accounts/${planned!.id}`]}>
        <RoleProvider>
          <ScopeProvider>
            <DataProvider>
              <TooltipProvider>
                <Routes>
                  <Route path="/accounts/:id" element={<AccountRoute><AccountsPage /></AccountRoute>} />
                </Routes>
              </TooltipProvider>
            </DataProvider>
          </ScopeProvider>
        </RoleProvider>
      </MemoryRouter>,
    );
    await screen.findAllByText(planned!.name, {}, { timeout: 10_000 });
    expect(text()).not.toContain('Read only.');
  });
});

describe('ACC-004: retailer contacts and sites read like real records', () => {
  it('no account shows a site outside its country; emails are under 40 characters', () => {
    const seed = getAccountsSeed('cpg');
    for (const account of seed.accounts) {
      const home = account.sites[0].country;
      expect(account.sites.every((s) => s.country === home)).toBe(true);
    }
    for (const contact of seed.contacts) expect(contact.email.length).toBeLessThan(40);
    expect(new Set(seed.contacts.map((c) => c.email)).size).toBe(seed.contacts.length);
  });
});
