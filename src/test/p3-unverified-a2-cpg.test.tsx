/**
 * Unverified checks U-13 to U-23 (Coverage appendix, Table C) on Meridian (cpg), each run
 * as its persona with the row's "How to check" steps.
 *  - U-13: the Social Media Manager and Specialist rights split (decided: both run queries and
 *    rules on their brands; the Manager stewards shared queries and publishes the summary).
 *  - U-14: the Customer Success Manager edits the account it owns (ACC-003) and assigns a play.
 *  - U-15: the Marketing Finance Analyst does not open Market intelligence.
 *  - U-16: corporate communications answers escalations; the PR Manager reads them; listening
 *    edits follow the signed-in Brand Manager's own brands.
 *  - U-17: Ask MarCom opens a side panel (not a dialog) that takes a question.
 *  - U-18: the two business-unit Brand Managers each read their own brand on the Command center.
 *  - U-19: the Key Account Executive sees no other account's contacts on Lifecycle automation.
 *  - U-20: trade promotions and retail panel data (decided: carried by the existing feeds).
 *  - U-21: the Chief Executive edits, turns off and adds a reallocation rule (fixed: turning a
 *    rule off said nothing), and the next move follows the rules.
 *  - U-22: "Model a change" is not saved, as the page says.
 *  - U-23: the CMO's reforecast shows on the business unit card; an India reader sees why not.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountRoute } from '@/components/accounts/AccountRoute';
import { CopilotPanel } from '@/components/marcomm/CopilotPanel';
import { TooltipProvider } from '@/components/ui/tooltip';
import { accountOwnerOf, accountsForViewer, routablePeople } from '@/data/enterprise/access';
import { getAccountsSeed } from '@/data/enterprise/accounts';
import { TOOL_IDS } from '@/data/enterprise/externalSources/types';
import { packFeeds } from '@/data/enterprise/externalSources';
import { FINANCE_COLLECTIONS, getFinanceSeed, ruleForMove, type ReallocationRule } from '@/data/enterprise/finance';
import { approvalsRequired } from '@/data/enterprise/programs';
import {
  SHARED_QUERY_STEWARD_ROLES, SUMMARY_PUBLISHER_ROLES, canEditListening, canManageQuery, getListeningSeed,
} from '@/data/enterprise/listening';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { canDo, canReachPath, canSeeNav, RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AccountsPage from '@/pages/AccountsPage';
import AutomationPage from '@/pages/AutomationPage';
import BudgetPage from '@/pages/BudgetPage';
import CommandCenter from '@/pages/CommandCenter';
import FinancePage from '@/pages/FinancePage';
import LifecyclePage from '@/pages/LifecyclePage';
import ListeningPage from '@/pages/ListeningPage';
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

const CMO = 'STK-001';
const CORP_COMMS = 'STK-004';
const CEO = 'STK-005';
const PR_MANAGER = 'STK-008';
const KEY_ACCOUNT = 'STK-G02';
const FINANCE_ANALYST = 'STK-G06';
const CSM = 'STK-G07';
const BM_BPC = 'STK-G08';
const BM_HOME = 'STK-G09';
const RRM_INDIA = 'STK-O04';
const SOCIAL_MANAGER = 'STK-O27';
const SOCIAL_SPECIALIST = 'STK-O28';

function signIn(userId: string): AppRole {
  const role = person(userId).role as AppRole;
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  localStorage.setItem('marcomm-role', role);
  return role;
}

const mountAs = (Page: () => JSX.Element | null, path: string, userId: string, extra?: JSX.Element) =>
  mountPage(Page as never, path, signIn(userId), extra);

function mountAccount(accountId: string, userId: string) {
  signIn(userId);
  return render(
    <MemoryRouter initialEntries={[`/accounts/${accountId}`]}>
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
}

const auditOf = (entityId: string) =>
  ((JSON.parse(localStorage.getItem(`marcomm-store:${PACK}`) ?? '{}').audit ?? []) as { entityId: string; actorStakeholderId: string }[])
    .filter((a) => a.entityId === entityId);

beforeAll(() => installPageStubs());
beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  Object.values(toasts).forEach((t) => t.mockClear());
});

/* ------------------------------------------------------------------ */

describe('U-13: Social listening, Social Media Manager and Specialist (decided)', () => {
  const queries = getListeningSeed(PACK).queries;
  const shared = queries.find((q) => q.kind === 'category')!;
  const own = queries.find((q) => q.id === 'LQ-001')!;

  it('both create and edit on their brands; only the Manager changes a shared query and publishes the summary', () => {
    for (const id of [SOCIAL_MANAGER, SOCIAL_SPECIALIST]) {
      const p = person(id);
      expect(canEditListening(p.role as AppRole, p.brandIds), p.name).toBe(true);
      expect(canManageQuery(p.role as AppRole, p.brandIds, own), p.name).toBe(true);
    }
    expect(canManageQuery('Social Media Manager', person(SOCIAL_MANAGER).brandIds, shared)).toBe(true);
    expect(canManageQuery('Social Media Specialist', person(SOCIAL_SPECIALIST).brandIds, shared)).toBe(false);
    expect(SHARED_QUERY_STEWARD_ROLES).toContain('Social Media Manager');
    expect(SUMMARY_PUBLISHER_ROLES).toEqual(['CMO', 'Social Media Manager']);
  });

  it('on the page: both have New query; the Specialist sends the summary to the Manager, the Manager publishes', async () => {
    mountAs(ListeningPage, '/listening?tab=queries', SOCIAL_SPECIALIST);
    expect((await screen.findAllByRole('button', { name: /New query/ })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: `Edit ${shared.name}` })).toBeNull();
    cleanup();
    mountAs(ListeningPage, '/listening?tab=summary', SOCIAL_SPECIALIST);
    expect(await screen.findByRole('button', { name: 'Send to the Social Media Manager for publishing' })).toBeInTheDocument();
    cleanup();
    mountAs(ListeningPage, '/listening?tab=queries', SOCIAL_MANAGER);
    expect((await screen.findAllByRole('button', { name: /New query/ })).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: `Edit ${shared.name}` })).toBeInTheDocument();
    cleanup();
    mountAs(ListeningPage, '/listening?tab=summary', SOCIAL_MANAGER);
    expect(await screen.findByRole('button', { name: 'Publish to market intelligence' })).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */

describe('U-14: the Customer Success Manager on Accounts, Research, Market and Listening', () => {
  const accounts = getAccountsSeed(PACK).accounts;
  const owned = accounts.find((a) => accountOwnerOf(a, PACK) === CSM)!;

  it('owns ValuePoint Discount, reads no "Read only" on it, and assigns a play there (ACC-003)', async () => {
    expect(owned.name).toBe('ValuePoint Discount');
    expect(accountsForViewer(accounts, 'Customer Success Manager', CSM, PACK).map((a) => a.id)).toEqual([owned.id]);
    mountAccount(owned.id, CSM);
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Plays' }));
    expect(screen.queryByText(/^Read only\. Account plans are edited by/)).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    const dialog = await screen.findByRole('dialog');
    /* A non-paid play, so no budget route is needed. */
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Play library' }), { key: 'ArrowDown' });
    const option = screen.getAllByRole('option').find((o) => !(o.textContent ?? '').startsWith('Ads'))!;
    fireEvent.click(option);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Assign play' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(expect.stringMatching(/ assigned$/), expect.anything()));
    expect(storedRows<{ accountId: string }>('accounts.playAssignments').filter((a) => a.accountId === owned.id).length)
      .toBe(getAccountsSeed(PACK).assignments.filter((a) => a.accountId === owned.id).length + 1);
  });

  it('research, market intelligence and listening stay read-only for the role (no create right in the matrix)', () => {
    for (const navKey of ['research', 'market', 'listening'] as const) {
      expect(canSeeNav('Customer Success Manager', navKey), navKey).toBe(true);
      expect(canDo('Customer Success Manager', navKey, 'create'), navKey).toBe(false);
    }
    expect(canEditListening('Customer Success Manager', person(CSM).brandIds)).toBe(false);
  });
});

/* ------------------------------------------------------------------ */

describe('U-15: Market intelligence for the Marketing Finance Analyst', () => {
  it('the page is not the role\'s: not in its nav and not reachable, so no tab text to review', () => {
    expect(canSeeNav('Finance Analyst', 'market')).toBe(false);
    expect(canReachPath('Finance Analyst', '/market')).toBe(false);
  });
});

/* ------------------------------------------------------------------ */

describe('U-16: Social listening escalations (PR Manager, Corporate Communications Lead)', () => {
  it('the Corporate Communications Lead has Record response and records one; the escalation reads answered', async () => {
    mountAs(ListeningPage, '/listening?tab=escalations', CORP_COMMS);
    const cards = await screen.findAllByTestId('escalation-card');
    expect(cards.length).toBeGreaterThan(0);
    const card = cards[0];
    fireEvent.click(within(card).getByRole('button', { name: 'Record response' }));
    fireEvent.change(await screen.findByLabelText('Response text (required)'), { target: { value: 'Holding statement issued to club members and press.' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record response' }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Response recorded'));
    const id = card.dataset.rowId as string;
    expect(storedRows<{ id: string; respondedAt?: string; response?: { byStakeholderId?: string } }>('listening.escalations').find((e) => e.id === id)?.respondedAt).toBeTruthy();
  });

  it('the PR Manager, who is not routed the escalation, has no Record response', async () => {
    mountAs(ListeningPage, '/listening?tab=escalations', PR_MANAGER);
    expect((await screen.findAllByTestId('escalation-card')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Record response' })).toBeNull();
  });

  it('listening reads the signed-in Brand Manager: Home Care edits a query only when it holds every brand on it', async () => {
    /* R19 (merged): Brand Manager, Home Care holds Sparkle Dish and Brightwash, so the
       two-brand Home Care competitor watch (LQ-014) is now theirs to edit. */
    const held = person(BM_HOME).brandIds;
    const queries = getListeningSeed(PACK).queries.filter((q) => q.kind !== 'category');
    mountAs(ListeningPage, '/listening?tab=queries', BM_HOME);
    expect(await screen.findByRole('button', { name: 'Edit Sparkle Dish brand mentions' })).toBeInTheDocument();
    let checked = 0;
    for (const q of queries) {
      if (screen.queryAllByText(q.name).length === 0) continue;
      checked += 1;
      const mayEdit = q.brandIds.every((id) => held.includes(id));
      expect(Boolean(screen.queryByRole('button', { name: `Edit ${q.name}` })), q.id).toBe(mayEdit);
    }
    expect(checked).toBeGreaterThan(1);
  });
});

/* ------------------------------------------------------------------ */

describe('U-17: Ask MarCom in the header', () => {
  it('opens a side panel (complementary, not a dialog) that takes a question and answers it', async () => {
    mountAs(LifecyclePage, '/lifecycle', BM_HOME, <CopilotPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask MarCom copilot' }));
    const panel = screen.getByRole('complementary', { name: 'MarCom copilot' });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => {
      fireEvent.change(within(panel).getByLabelText('Ask the MarCom copilot a question'), { target: { value: 'What is launching this month?' } });
      fireEvent.click(within(panel).getByRole('button', { name: 'Send question' }));
    });
    const log = within(panel).getByRole('log');
    await waitFor(() => expect(within(log).getByText('What is launching this month?')).toBeInTheDocument());
    /* The answer follows the question in the same log. */
    expect((log.textContent ?? '').length).toBeGreaterThan('What is launching this month?'.length + 20);
  });
});

/* ------------------------------------------------------------------ */

describe('U-18: Command center for the two business-unit Brand Managers', () => {
  /* R19 (merged): Brand Manager, Home Care holds both Home Care brands (Sparkle Dish, Brightwash). */
  for (const id of [BM_HOME, BM_BPC]) {
    it(`${person(id).name} reads their own brands' campaigns and no other brand's`, async () => {
      const held = person(id).brandIds;
      mountAs(CommandCenter, '/dashboard', id);
      await waitFor(() => expect(document.body.textContent ?? '').toMatch(/\w/));
      await new Promise((r) => setTimeout(r, 400));
      const text = document.body.textContent ?? '';
      const own = db.campaigns.filter((c) => held.includes(c.brandId));
      expect(own.some((c) => text.includes(c.name))).toBe(true);
      for (const other of db.campaigns.filter((c) => !held.includes(c.brandId))) expect(text, other.name).not.toContain(other.name);
    });
  }
});

/* ------------------------------------------------------------------ */

describe('U-19: Lifecycle automation for the Key Account Executive, Retailer Accounts', () => {
  const accounts = getAccountsSeed(PACK).accounts;

  it('the role\'s book is its two accounts, and Accounts lists only those', async () => {
    const book = accountsForViewer(accounts, 'Account Executive', KEY_ACCOUNT, PACK).map((a) => a.name);
    expect(book).toEqual(['Daily Fresh Grocers', 'Daily Fresh Express']);
    signIn(KEY_ACCOUNT);
    render(
      <MemoryRouter initialEntries={['/accounts']}>
        <RoleProvider><ScopeProvider><DataProvider><TooltipProvider>
          <Routes><Route path="/accounts" element={<AccountsPage />} /></Routes>
        </TooltipProvider></DataProvider></ScopeProvider></RoleProvider>
      </MemoryRouter>,
    );
    await screen.findByText('Daily Fresh Grocers');
    for (const other of accounts.filter((a) => !book.includes(a.name))) expect(screen.queryByText(other.name), other.name).toBeNull();
  });

  it('/automation runs the consumer lifecycle: no lead, account or other account\'s contact is listed', async () => {
    mountAs(AutomationPage, '/automation', KEY_ACCOUNT);
    const tabs = (await screen.findAllByRole('tab')).map((t) => t.textContent ?? '');
    expect(tabs.some((t) => /SLA|Routing|Lead/i.test(t))).toBe(false);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Lifecycle stages' }));
    expect(screen.queryByRole('columnheader', { name: 'Account' })).toBeNull();
    const text = document.body.textContent ?? '';
    for (const account of accounts) expect(text, account.name).not.toContain(account.name);
  });
});

/* ------------------------------------------------------------------ */

describe('U-20: trade promotion and retail panel data (decided)', () => {
  it('no new tool: trade promotions come from the retail CRM on Accounts, panel data from market data providers', () => {
    const feeds = packFeeds(PACK);
    expect(feeds.find((f) => f.id === 'm2.3-retail-crm-promotions')?.data).toEqual(['Trade promotions with mechanic, dates and spend']);
    expect(feeds.filter((f) => f.tool === 'market-data').map((f) => f.id)).toEqual(
      expect.arrayContaining(['m3.1-market-sizing', 'm3.1-share-of-voice', 'm8.1-distribution']),
    );
    expect(TOOL_IDS).not.toContain('trade-promotion-management' as never);
    expect(TOOL_IDS).not.toContain('retail-panel' as never);
  });
});

/* ------------------------------------------------------------------ */

describe('U-21: Budget governance > Reallocation rules as the Chief Executive', () => {
  const rules = getFinanceSeed(PACK).rules;
  const within1 = rules.find((r) => r.name === 'Within a brand')!;
  const lines = getFinanceSeed(PACK).lines;
  const a = lines.find((l) => l.id === 'BGL-001')!;
  const b = lines.find((l) => l.id === 'BGL-003')!;

  it('edits the approval limit, turns a rule off and adds one: toasts, audit, and the next move follows', async () => {
    mountAs(FinancePage, '/finance?tab=reallocation', CEO);
    fireEvent.click(await screen.findByRole('button', { name: `Edit ${within1.name}` }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Approval limit/), { target: { value: '20000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(toasts.success).toHaveBeenCalledWith('Rule saved');
    let stored = storedRows<ReallocationRule>(FINANCE_COLLECTIONS.rules);
    const edited = stored.find((r) => r.id === within1.id)!;
    expect(edited.limit).toBeLessThan(within1.limit);
    expect(auditOf(within1.id)).toEqual([expect.objectContaining({ actorStakeholderId: CEO })]);
    /* A same-brand move of 30,000 (held) went through under 55,000; now it waits on the CFO. */
    expect(approvalsRequired({ amount: 30_000, sourceBrandId: a.brandId, targetBrandId: b.brandId }, within1.limit)).toEqual([]);
    expect(approvalsRequired({ amount: 30_000, sourceBrandId: a.brandId, targetBrandId: b.brandId }, ruleForMove(a, b, stored)!.limit)).toEqual(['CFO']);

    /* R20 (merged): turning a rule off goes through the shared confirm, with a reason. */
    fireEvent.click(screen.getByRole('button', { name: `Turn off ${within1.name}` }));
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Year-end freeze starts early this year.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Turn off' }));
    expect(toasts.success).toHaveBeenCalledWith(`${within1.name} turned off`, expect.objectContaining({
      description: expect.stringMatching(/most specific active rule|can no longer be applied/),
    }));
    stored = storedRows<ReallocationRule>(FINANCE_COLLECTIONS.rules);
    expect(stored.find((r) => r.id === within1.id)?.active).toBe(false);
    expect(auditOf(within1.id)).toHaveLength(2);
    /* No active rule now covers a move inside one brand. */
    expect(ruleForMove(a, b, stored)).toBeUndefined();

    fireEvent.click(screen.getAllByRole('button', { name: /Add rule/ })[0]);
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Rule name'), { target: { value: 'Performance inside a brand' } });
    fireEvent.change(within(dialog).getByLabelText(/Approval limit/), { target: { value: '40000' } });
    fireEvent.change(within(dialog).getByLabelText('What this rule is for'), { target: { value: 'Performance money moves inside one brand.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    stored = storedRows<ReallocationRule>(FINANCE_COLLECTIONS.rules);
    const added = stored.find((r) => r.name === 'Performance inside a brand')!;
    expect(added).toMatchObject({ active: true, scope: 'Within a brand', allowed: true });
    expect(ruleForMove(a, b, stored)?.id).toBe(added.id);
    expect(screen.getByText('Performance inside a brand')).toBeInTheDocument();
  });

  it('nobody but the Chief Executive gets the controls (the CMO reads)', async () => {
    mountAs(FinancePage, '/finance?tab=reallocation', CMO);
    await screen.findByText('Reallocation rules');
    expect(screen.queryByRole('button', { name: /Turn off|Edit Within a brand|Add rule/ })).toBeNull();
  });
});

/* ------------------------------------------------------------------ */

describe('U-22: Budget governance > Total and allocation, "Model a change" (Marketing Finance Analyst)', () => {
  it('a modelled value is not saved: after a reload the field reads the current percentage again', async () => {
    mountAs(FinancePage, '/finance?tab=total', FINANCE_ANALYST);
    expect(await screen.findByText('Model a change')).toBeInTheDocument();
    expect(screen.getByText(/Nothing is saved\./)).toBeInTheDocument();
    const field = screen.getByLabelText('Percentage of revenue') as HTMLInputElement;
    const current = field.value;
    fireEvent.change(field, { target: { value: '12.5' } });
    expect(field.value).toBe('12.5');
    cleanup();
    mountAs(FinancePage, '/finance?tab=total', FINANCE_ANALYST);
    expect(((await screen.findByLabelText('Percentage of revenue')) as HTMLInputElement).value).toBe(current);
    expect(storedRows(FINANCE_COLLECTIONS.totalChanges)).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */

describe('U-23: Budget > Reforecast, the business unit card', () => {
  it('the CMO\'s reforecast shows on the Home Care card once decided; the Regional Retail Manager, India reads the log and why its card shows India lines', async () => {
    /* R26 (merged): a reforecast carries a reason, cannot go below committed (so €700,000 is
       refused now) and beyond ±10% waits on the CFO. */
    mountAs(BudgetPage, '/budget', CMO);
    await screen.findByTestId('budget-total', {}, { timeout: 5000 });
    const card = screen.getByTestId('planned-BU-HC').closest('.rounded-xl') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: /Reforecast/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('spinbutton'), { target: { value: '1000000' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: /Save reforecast/ }));
    });
    const confirm = screen.getByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByRole('textbox'), { target: { value: 'Home Care relaunch needs more media.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Reforecast' }));
    if (storedRows<{ businessUnitId: string; reforecastRequest?: object }>('budgets').find((b) => b.businessUnitId === 'BU-HC')?.reforecastRequest) {
      expect(screen.getByTestId('planned-BU-HC').textContent).not.toBe('€1,000,000');
      cleanup();
      mountAs(BudgetPage, '/budget', CEO);
      await screen.findByTestId('budget-total', {}, { timeout: 5000 });
      fireEvent.click(screen.getByRole('button', { name: 'Approve reforecast' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    }
    await waitFor(() => expect(screen.getByTestId('planned-BU-HC').textContent).toBe('€1,000,000'));
    expect(storedRows<{ businessUnitId: string; reforecast?: object }>('budgets').find((b) => b.businessUnitId === 'BU-HC')?.reforecast).toBeTruthy();
    expect(storedRows<Notification>('notifications').some((n) => n.recipientStakeholderId === FINANCE_ANALYST)).toBe(true);
    cleanup();

    mountAs(BudgetPage, '/budget', RRM_INDIA);
    await screen.findByTestId('budget-total', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Reforecast/ })).toBeNull();
    expect(screen.getByTestId('reforecast-log-BU-HC').textContent).toMatch(/→ €1,000,000 \(the whole business unit; this view shows its lines in scope\)$/);
    expect(screen.getByTestId('planned-BU-HC').textContent).not.toBe('€1,000,000');
  });
});
