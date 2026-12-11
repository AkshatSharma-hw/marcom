/**
 * ACC-001 and ACC-002 at Meridian (the cpg pack).
 *
 * ACC-001: Meridian's accounts are retailer and distributor trade accounts. The page is
 * "Trade accounts", lists channel, listings, distribution, trade terms, next promotion,
 * last order and owner, and has no fit, intent, pipeline, buying committee or opportunity.
 * Its Brand Managers and Chief Executive do not have it in the menu.
 *
 * ACC-002: a distributor account offers no paid play. A paid play needs a budget line, and
 * its creative goes to the brand's Brand Manager, then Claims Counsel, never to the person
 * who started it; the Trade Marketing Specialist is told.
 *
 * The other companies keep their B2B accounts: checked here on the default pack's data.
 */

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountRoute } from '@/components/accounts/AccountRoute';
import { TooltipProvider } from '@/components/ui/tooltip';
import { accountOwnerOf, accountsForViewer, routablePeople } from '@/data/enterprise/access';
import {
  ACCOUNT_COLUMNS, PAID_PLAY_BUDGET_REFUSAL, PAID_PLAY_DISTRIBUTOR_REFUSAL, PLAY_TASK_WAITS_ON_BRAND,
  accountColumns, accountCsvRows, accountsFlavour, accountsWords, assertAccountLinks, canEditAccount, completePlayTask,
  defaultAccountView, getAccountsSeed, holdsOpenPlayTask, isPaidPlay, paidPlayNotices, paidPlayRoute, playNoticeAccountId,
  playTaskBlock, playsForAccount, queryAccounts, startPlay, tradeFactsOf, tradeListTiles,
  type AccountListContext, type PlayLedger, type PlayTask,
} from '@/data/enterprise/accounts';
import { getEnterpriseDB } from '@/data/enterprise';
import { feedReaches, feedsOfModule, packFeeds } from '@/data/enterprise/externalSources';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import { NOT_ROUTED_TO_YOU, OWN_DECISION_REFUSAL, canDecideStep, stepDecisionRefusal, stepWaitingLine } from '@/data/enterprise/orgApproval';
import { canSeeNav, RoleProvider, type AppRole } from '@/lib/rbac';
import { NAV_LABELS, navLabelsFor } from '@/lib/navLabels';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AccountsPage from '@/pages/AccountsPage';
import { DataProvider } from '@/store/DataProvider';
import { installPageStubs, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));

const PACK = 'cpg';
const seed = getAccountsSeed(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};
const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
const accountNamed = (name: string) => seed.accounts.find((a) => a.name === name)!;

const homeCare = byName('Brand Manager, Home Care');
const counsel = byName('Claims Counsel');
const tradeLead = byName('Trade Marketing Specialist');
const distributorLead = byName('Distributor Account Lead');
const keyAccount = byName('Key Account Executive');
const headOfBrand = byName('Head of Brand');
const campaignManager = byName('Campaign Manager, Meridian Marketing');

const distributor = accountNamed('Shree Ganesh Distributors');
const retailer = accountNamed('Daily Fresh Grocers');
const shopperAds = seed.playLibrary.find((p) => p.id === 'PLY-001')!;

/** Words the fix says a trade account page must not carry. */
const B2B_WORDS = /\bfit\b|intent|pipeline|buying committee|opportunit/i;

const emptyLedger = (): PlayLedger => ({ assignments: [], tasks: [], syncs: [] });

beforeAll(() => installPageStubs());
beforeEach(() => {
  localStorage.clear();
  toasts.success.mockClear();
  toasts.error.mockClear();
});
afterEach(() => cleanup());

function signIn(role: AppRole, userId: string): void {
  localStorage.setItem('marcomm-role', role);
  localStorage.setItem('marcomm-user', userId);
}

function mount(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RoleProvider>
        <ScopeProvider>
          <DataProvider>
            <TooltipProvider>
              <Routes>
                <Route path="/accounts" element={<AccountsPage />} />
                <Route path="/accounts/:id" element={<AccountRoute><AccountsPage /></AccountRoute>} />
              </Routes>
            </TooltipProvider>
          </DataProvider>
        </ScopeProvider>
      </RoleProvider>
    </MemoryRouter>,
  );
}

const openTab = (name: string): void => {
  fireEvent.mouseDown(screen.getByRole('tab', { name }));
};

function playOptions(): string[] {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Play library' }), { key: 'ArrowDown' });
  const options = screen.getAllByRole('option').map((o) => o.textContent ?? '');
  fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
  return options;
}

/* ------------------------------------------------------------------ */
/* ACC-001                                                             */
/* ------------------------------------------------------------------ */

describe('ACC-001: trade accounts at Meridian, B2B accounts elsewhere', () => {
  it('runs Meridian as trade accounts and keeps the other companies B2B', () => {
    expect(accountsFlavour(PACK)).toBe('trade');
    for (const pack of ['default', 'renewable', 'cloud', 'lifesciences', 'hospitality', 'itservices'] as const) {
      expect(accountsFlavour(pack), pack).toBe('b2b');
      expect(getAccountsSeed(pack).trade, pack).toEqual([]);
      expect(navLabelsFor(pack).accounts, pack).toBe('Accounts & ABM');
      expect(accountColumns(accountsFlavour(pack))).toBe(ACCOUNT_COLUMNS);
    }
    expect(NAV_LABELS.accounts).toBe('Trade accounts');
  });

  it('keeps a trade row for every account, from the data set, with every link resolved', () => {
    expect(seed.trade).toHaveLength(seed.accounts.length);
    expect(assertAccountLinks(seed, getPackDB(PACK), edb)).toEqual([]);
    const facts = tradeFactsOf(seed.trade, distributor.id)!;
    expect(facts).toMatchObject({ partnerRef: 'DS-IN-001', distributor: true, numericDistributionPct: 75 });
    expect(facts.terms.contractRef).toBe('CT-2026-0105');
    expect(tradeFactsOf(seed.trade, retailer.id)!.orders.map((o) => o.period)).toEqual(['2026-08', '2026-09', '2026-10']);
  });

  it('lists channel, listing status, distribution, trade terms, next promotion, last order and owner', () => {
    const view = defaultAccountView('trade');
    const labels = accountColumns('trade').filter((c) => view.columns.includes(c.key)).map((c) => c.label);
    expect(labels).toEqual([
      'Channel', 'Listing status', 'Numeric distribution (%)', 'Trade terms', 'Next promotion', 'Last order', 'Owner',
    ]);
    expect(accountColumns('trade').map((c) => c.label).join(' ')).not.toMatch(B2B_WORDS);
    expect(accountColumns('trade').some((c) => c.label === 'Size')).toBe(false);

    const ctx: AccountListContext = {
      ownerName: nameOf, brandName: (id) => id, regionName: (id) => id, openPipelineUsd: () => 0,
      suggestedIds: new Set(), trade: (id) => tradeFactsOf(seed.trade, id),
    };
    const csv = accountCsvRows(queryAccounts(seed.accounts, view, ctx), view.columns, ctx);
    const row = csv.find((r) => r.Account === distributor.name)!;
    expect(row).toMatchObject({ Channel: 'Traditional trade (distributor)', 'Listing status': '1 of 1', 'Numeric distribution (%)': 75 });
    expect(String(row['Trade terms'])).toMatch(/^Expired/);
  });

  it('shows sell-in, listings, distribution and promo compliance tiles, money in the company currency', () => {
    const tiles = tradeListTiles(seed.accounts, (id) => tradeFactsOf(seed.trade, id));
    expect(tiles.map((t) => t.label)).toEqual(['Accounts', 'Sell-in value', 'Listings', 'Distribution', 'Promo compliance']);
    const sellIn = tiles.find((t) => t.label === 'Sell-in value')!;
    expect(String(sellIn.value)).toMatch(/^€/);
    expect(sellIn.unit).toMatch(/^EUR, Aug 2026 to Oct 2026/);
    expect(tiles.find((t) => t.label === 'Listings')!.value).toBe('6 of 9');
    expect(tiles.find((t) => t.label === 'Promo compliance')!.value).toBe('100%');
    expect(tiles.map((t) => `${t.label} ${t.unit} ${t.definition}`).join(' ')).not.toMatch(B2B_WORDS);
  });

  it('names contact roles and plan milestones in trade words', () => {
    const words = accountsWords(PACK);
    expect(words.roleOrder.map((r) => words.roles[r])).toEqual([
      'Category buyer', 'Category head', 'Replenishment manager', 'Store operations',
    ]);
    expect(words.otherRole).toBe('Trade finance');
    expect(seed.plans[0].milestones.map((m) => m.title)).toEqual([
      'Range review agreed', 'Promotion calendar agreed', 'Joint business plan signed', 'New SKU listing approved',
    ]);
    expect(getAccountsSeed('default').plans[0].milestones[0].title).toBe('Buying committee mapped and sponsor confirmed');
  });

  it('feeds the page from the retail CRM, retailer portals and SAP, not Salesforce', () => {
    const tools = new Set(feedsOfModule('M2.3', PACK).map((f) => f.tool));
    expect([...tools].sort()).toEqual(['retail-crm', 'retailer-portals', 'sap']);
    expect(feedsOfModule('M2.3', PACK).flatMap((f) => f.data).join(' ')).not.toMatch(B2B_WORDS);
    expect(feedsOfModule('M2.3', 'default').every((f) => !feedReaches(f, PACK))).toBe(true);
    expect(feedsOfModule('M2.3', 'default').some((f) => f.tool === 'salesforce')).toBe(true);
    expect(packFeeds('default').some((f) => f.id === 'm2.3-retail-crm-accounts')).toBe(false);
  });

  it('keeps the page out of the menu for the Brand Managers and the Chief Executive, here only', () => {
    expect(canSeeNav('Brand Manager', 'accounts', PACK)).toBe(false);
    expect(canSeeNav('Executive', 'accounts', PACK)).toBe(false);
    expect(canSeeNav('Brand Manager', 'accounts', 'default')).toBe(true);
    expect(canSeeNav('Executive', 'accounts', 'default')).toBe(true);
    for (const role of ['CMO', 'Campaign Manager', 'Account Executive', 'Trade Marketing Specialist', 'Distributor Account Lead'] as AppRole[]) {
      expect(canSeeNav(role, 'accounts', PACK), role).toBe(true);
    }
    /* The rule, not only the menu: a role kept off the page edits none of it. */
    expect(canEditAccount('Brand Manager', retailer, homeCare, PACK)).toBe(false);
    expect(canEditAccount('Brand Manager', retailer, homeCare, 'default')).toBe(true);
  });

  it('gives the distributor account to the Distributor Account Lead, and the retailers to the sales roles', () => {
    expect(accountOwnerOf(distributor, PACK)).toBe(distributorLead.id);
    const book = accountsForViewer(seed.accounts, 'Distributor Account Lead', distributorLead.id, PACK);
    expect(book.map((a) => a.name)).toEqual([distributor.name]);
    expect(accountsForViewer(seed.accounts, 'Account Executive', keyAccount.id, PACK).length).toBeGreaterThan(0);
  });

  it('mounts as "Trade accounts" with no B2B wording on the list or any record tab', () => {
    signIn('CMO', byName('Chief Marketing Officer').id);
    const { unmount } = mount('/accounts');
    expect(screen.getByRole('heading', { level: 1, name: 'Trade accounts' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent).filter(Boolean)).toEqual([
      'Account', 'Channel', 'Listing status', 'Numeric distribution (%)', 'Trade terms', 'Next promotion', 'Last order', 'Owner', 'Open account',
    ]);
    expect(screen.getByText('Sell-in value')).toBeInTheDocument();
    expect(screen.getByText('Promo compliance')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(B2B_WORDS);
    expect(screen.queryByText(/Enterprise ·/)).toBeNull();
    unmount();

    mount(`/accounts/${retailer.id}`);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual([
      'Overview', 'Customer contacts', 'Joint business plan', 'Listings', 'Promotions', 'Plays', 'Trade terms', 'Orders', 'History',
    ]);
    for (const tab of tabs) {
      openTab(tab as string);
      expect(document.body.textContent, tab as string).not.toMatch(B2B_WORDS);
    }
    openTab('Customer contacts');
    for (const role of ['Category buyer', 'Category head', 'Replenishment manager', 'Store operations', 'Trade finance']) {
      expect(screen.getAllByText(role).length, role).toBeGreaterThan(0);
    }
    openTab('Trade terms');
    expect(screen.getByText('Sell-in and trade terms')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create opportunity/ })).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* ACC-002                                                             */
/* ------------------------------------------------------------------ */

describe('ACC-002: paid plays need a budget and the brand and legal route', () => {
  const base = (account = retailer) => ({
    account,
    play: shopperAds,
    brandId: account.brandIds[0],
    ownerStakeholderId: accountOwnerOf(account, PACK),
    memberCount: 4,
    assignedOn: TODAY,
    people,
  });

  it('offers no paid play on a distributor account, and refuses one in the rule', () => {
    const offered = playsForAccount(seed.playLibrary, tradeFactsOf(seed.trade, distributor.id));
    expect(offered.some(isPaidPlay)).toBe(false);
    expect(offered.length).toBeGreaterThan(0);
    expect(playsForAccount(seed.playLibrary, tradeFactsOf(seed.trade, retailer.id)).some(isPaidPlay)).toBe(true);

    const refused = startPlay(
      { ...base(distributor), starterId: distributorLead.id, budgetUsd: 10_000, facts: tradeFactsOf(seed.trade, distributor.id) },
      emptyLedger(), edb, PACK,
    );
    expect(refused.ok === false && refused.reason).toBe(PAID_PLAY_DISTRIBUTOR_REFUSAL);
  });

  it('refuses a paid play without a budget line', () => {
    const result = startPlay(
      { ...base(), starterId: keyAccount.id, budgetUsd: null, facts: tradeFactsOf(seed.trade, retailer.id) },
      emptyLedger(), edb, PACK,
    );
    expect(result.ok === false && result.reason).toBe(PAID_PLAY_BUDGET_REFUSAL);
  });

  it('routes the creative to the Brand Manager, Home Care, then Claims Counsel, and tells the trade lead', () => {
    const result = startPlay(
      { ...base(), starterId: keyAccount.id, budgetUsd: 25_000, facts: tradeFactsOf(seed.trade, retailer.id) },
      emptyLedger(), edb, PACK,
    );
    if (result.ok === false) throw new Error(result.reason);
    const { made, route } = result;
    expect(made.assignment).toMatchObject({ startedBy: keyAccount.id, budgetUsd: 25_000 });
    const approve = made.tasks.find((t) => t.title === 'Approve the ad creative')!;
    const clear = made.tasks.find((t) => t.title === 'Clear the ad claims')!;
    expect(approve).toMatchObject({ ownerStakeholderId: homeCare.id, approvalStep: 1 });
    expect(clear).toMatchObject({ ownerStakeholderId: counsel.id, approvalStep: 2 });
    expect(made.tasks.every((t) => !t.approvalStep || t.ownerStakeholderId !== keyAccount.id)).toBe(true);

    const notices = paidPlayNotices({
      accountId: retailer.id, accountName: retailer.name, assignment: made.assignment, playName: shopperAds.name,
      route: route!, starterId: keyAccount.id, name: nameOf, budgetText: '€23,343', at: `${TODAY}T10:00:00Z`,
    });
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([counsel.id, homeCare.id, tradeLead.id].sort());
    expect(notices.every((n) => playNoticeAccountId(n.id) === retailer.id)).toBe(true);
    expect(notices.find((n) => n.recipientStakeholderId === tradeLead.id)!.message).toContain('Brand Manager, Home Care, then Claims Counsel');
  });

  it('never routes the approval to the person who started the play', () => {
    expect(paidPlayRoute(retailer.brandIds[0], homeCare.id, people)?.brand).toBe(headOfBrand.id);
    expect(paidPlayRoute(retailer.brandIds[0], keyAccount.id, people)?.brand).toBe(homeCare.id);
  });

  it('lets Claims Counsel clear only after the Brand Manager, and never the starter', () => {
    const result = startPlay(
      { ...base(), starterId: keyAccount.id, budgetUsd: 25_000, facts: tradeFactsOf(seed.trade, retailer.id) },
      emptyLedger(), edb, PACK,
    );
    if (result.ok === false) throw new Error(result.reason);
    const tasks = result.made.tasks;
    const approve = tasks.find((t) => t.approvalStep === 1)!;
    const clear = tasks.find((t) => t.approvalStep === 2)!;
    expect(playTaskBlock(clear, result.made.assignment, tasks, counsel.id)).toBe(PLAY_TASK_WAITS_ON_BRAND);
    expect(playTaskBlock(approve, result.made.assignment, tasks, keyAccount.id)).not.toBeNull();
    /* Even a task routed to its starter (a stale or hand-made row) cannot be decided by them. */
    expect(playTaskBlock({ ...approve, ownerStakeholderId: keyAccount.id }, result.made.assignment, tasks, keyAccount.id)).toBe(OWN_DECISION_REFUSAL);

    const done = completePlayTask(approve, result.made.assignment, tasks, homeCare.id, '');
    if (done.ok === false) throw new Error(done.reason);
    const after: PlayTask[] = tasks.map((t) => (t.id === approve.id ? { ...t, ...done.patch } : t));
    expect(playTaskBlock(clear, result.made.assignment, after, counsel.id)).toBeNull();
    expect(holdsOpenPlayTask(after, retailer.id, counsel.id)).toBe(true);
    expect(holdsOpenPlayTask(after, retailer.id, homeCare.id)).toBe(false);
  });

  it('XC-002: one step rule: only the routed person decides, never the person who raised it', () => {
    const step = { routedTo: homeCare.id, raisedBy: keyAccount.id };
    expect(canDecideStep(step, homeCare.id)).toBe(true);
    expect(stepDecisionRefusal(step, keyAccount.id)).toBe(OWN_DECISION_REFUSAL);
    expect(stepDecisionRefusal(step, counsel.id)).toBe(NOT_ROUTED_TO_YOU);
    /* A step routed to its own raiser is still not theirs to decide. */
    expect(canDecideStep({ routedTo: keyAccount.id, raisedBy: keyAccount.id }, keyAccount.id)).toBe(false);
    expect(stepWaitingLine(step, homeCare.id, homeCare.name)).toBeNull();
    expect(stepWaitingLine(step, keyAccount.id, homeCare.name)).toBe(`You raised this, so ${homeCare.name} decides it.`);
    expect(stepWaitingLine(step, counsel.id, homeCare.name)).toBe(`Waiting on ${homeCare.name}`);
  });

  it('seeds no paid play at Meridian, and leaves the other companies\' plays as they were', () => {
    const paid = new Set(seed.playLibrary.filter(isPaidPlay).map((p) => p.id));
    expect(seed.assignments.some((a) => paid.has(a.playId))).toBe(false);
    expect(getAccountsSeed('default').playLibrary[0].name).toBe('Buying committee ads');
    expect(getAccountsSeed('default').tasks.every((t) => t.approvalStep === undefined)).toBe(true);
  });

  it('as the Distributor Account Lead, "Assign play" on the distributor account lists no Ads play', () => {
    signIn('Distributor Account Lead', distributorLead.id);
    mount(`/accounts/${distributor.id}`);
    openTab('Plays');
    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    const options = playOptions();
    expect(options.length).toBeGreaterThan(0);
    expect(options.some((o) => o.startsWith('Ads'))).toBe(false);
  });

  it('on a retailer account a paid play shows "Approve the ad creative" for the Brand Manager, Home Care', () => {
    signIn('Campaign Manager', campaignManager.id);
    mount(`/accounts/${retailer.id}`);
    openTab('Plays');
    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/The ad creative goes to Brand Manager, Home Care, then Claims Counsel/)).toBeInTheDocument();

    /* No budget: refused, and nothing is written. */
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign play' }));
    expect(screen.getByText(PAID_PLAY_BUDGET_REFUSAL)).toBeInTheDocument();
    expect(storedRows('accounts.playAssignments').length).toBe(0);

    fireEvent.change(within(dialog).getByLabelText('Budget (EUR)'), { target: { value: '20000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign play' }));
    /* XC-004: the spend is confirmed first, with the budget and the route; nothing is written yet. */
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Start ${shopperAds.name} on ${retailer.name}?`);
    expect(confirm).toHaveTextContent('It spends €20,000 on paid media');
    expect(confirm).toHaveTextContent('The ad creative goes to Brand Manager, Home Care, then Claims Counsel, Enterprise Legal.');
    expect(storedRows('accounts.playAssignments').length).toBe(0);
    fireEvent.change(within(confirm).getByLabelText(/Note/), { target: { value: 'Festive end-cap push' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Start' }));
    expect(storedRows<{ startNote?: string; budgetUsd?: number }>('accounts.playAssignments').filter((a) => a.budgetUsd)).toEqual([
      expect.objectContaining({ startNote: 'Festive end-cap push' }),
    ]);
    const row = screen.getByText('Approve the ad creative').closest('li')!;
    expect(row).toHaveTextContent('Brand Manager, Home Care');
    expect(screen.getByText('Clear the ad claims').closest('li')).toHaveTextContent('Claims Counsel, Enterprise Legal');
    /* The starter has nothing to approve, and reads who decides (XC-002). */
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(within(row).getByTestId('play-task-waiting')).toHaveTextContent('You raised this, so Brand Manager, Home Care decides it.');
    expect(within(screen.getByText('Clear the ad claims').closest('li')!).getByTestId('play-task-waiting')).toHaveTextContent(
      'You raised this, so Claims Counsel, Enterprise Legal decides it.',
    );

    const notices = storedRows<{ id: string; recipientStakeholderId: string }>('notifications').filter((n) =>
      n.id.startsWith('NTF-PLY-'),
    );
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual([counsel.id, homeCare.id, tradeLead.id].sort());
  });

  it('the Brand Manager, Home Care opens the account from the task and approves; Claims Counsel is told', () => {
    signIn('Campaign Manager', campaignManager.id);
    const first = mount(`/accounts/${retailer.id}`);
    openTab('Plays');
    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    fireEvent.change(screen.getByLabelText('Budget (EUR)'), { target: { value: '20000' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Assign play' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Start' }));
    first.unmount();

    signIn('Brand Manager', homeCare.id);
    mount(`/accounts/${retailer.id}`);
    expect(screen.queryByText('This area is restricted')).toBeNull();
    openTab('Plays');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
    expect(storedRows<PlayTask>('accounts.tasks').find((t) => t.title === 'Approve the ad creative')?.status).toBe('Done');
    expect(
      storedRows<{ id: string; recipientStakeholderId: string }>('notifications').some(
        (n) => n.recipientStakeholderId === counsel.id && n.id.endsWith('-approved'),
      ),
    ).toBe(true);
  });

  it('XC-004: Remove asks why, refuses an empty reason and keeps the reason on the play', () => {
    signIn('Campaign Manager', campaignManager.id);
    mount(`/accounts/${retailer.id}`);
    openTab('Plays');
    fireEvent.click(screen.getAllByRole('button', { name: 'Assign play' })[0]);
    fireEvent.change(screen.getByLabelText('Budget (EUR)'), { target: { value: '20000' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Assign play' }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Start' }));

    const remove = screen
      .getAllByRole('button', { name: 'Remove' })
      .find((b) => b.closest('div.rounded-xl')?.textContent?.includes('Budget €20,000'));
    fireEvent.click(remove!);
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Remove ${shopperAds.name}?`);
    expect(confirm).toHaveTextContent('open tasks are cancelled');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    expect(within(confirm).getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<{ status: string; budgetUsd?: number }>('accounts.playAssignments').find((a) => a.budgetUsd)?.status).toBe('Active');

    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Retailer pulled the end-cap slot' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    expect(storedRows<{ status: string; budgetUsd?: number; removedReason?: string; removedBy?: string }>('accounts.playAssignments').find((a) => a.budgetUsd))
      .toMatchObject({ status: 'Removed', removedReason: 'Retailer pulled the end-cap slot', removedBy: campaignManager.id });
    expect(screen.getByText(/Retailer pulled the end-cap slot/)).toBeInTheDocument();
  });

  it('keeps the list closed to the Brand Manager, Home Care', () => {
    signIn('Brand Manager', homeCare.id);
    render(
      <MemoryRouter initialEntries={[`/accounts/${distributor.id}`]}>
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
    expect(screen.getByText('This area is restricted')).toBeInTheDocument();
  });
});
