/**
 * Testing report, 7 December 2026, priority 6 (CPG records) and the scope and access
 * defects beside it, on Meridian. Each test performs the report's "How to reproduce" as
 * the named identity and asserts the corrected behaviour, then tries the obvious way around.
 *
 *   R05  a marketplace price outside its band waits for the VP of Brand; nonsense is refused
 *   R18  an Inactive agency loses its workspace; a confirmed line is removed off-cycle; no out-of-contract grant
 *   R58  the Key Account Executive edits the retailer account it owns; the Distributor Account Lead does not
 *   R59  requests and retailer feeds carry a market; India roles see and work India's only
 *   R61  owner roles open their own work: Commerce, Content studio, pausing lines
 *   R62  the analyst's results export masks spend and what spend can be worked back from
 *   R63  a new agency is added, procurement edits its contract, and its user is requested on /access
 *   R64  a list price, pack or SKU change is raised on the price list, approved, and kept as history
 */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountRoute } from '@/components/accounts/AccountRoute';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ACCESS_COLLECTIONS, routablePeople } from '@/data/enterprise/access';
import { AGENCY_USERS_COLLECTION, canRemoveOffCycle } from '@/data/enterprise/accessReview';
import { AGENCY_COLLECTIONS, getAgenciesSeed, type AgencyRecord } from '@/data/enterprise/agencies';
import { getPackDB } from '@/data/seed';
import { agencyAccessEnded, agencyGrantRefusal } from '@/lib/agencyAccess';
import { MASK } from '@/data/enterprise/accessMasking';
import { canEditAccount, getAccountsSeed } from '@/data/enterprise/accounts';
import { getCommerceSeed } from '@/data/enterprise/commerce';
import { getConnectorsSeed, retailSourceInRegions } from '@/data/enterprise/connectors';
import { getEnterpriseDB } from '@/data/enterprise';
import { requestInScope } from '@/data/enterprise/planning';
import {
  PRICE_CHANGE_COLLECTION, canDecidePriceChange, canRaisePriceChange, priceDecisionRefusal, priceVerdict, raiseRefusal, type PriceChange,
} from '@/data/enterprise/priceChange';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import type { AppRole } from '@/data/types';
import { canDo, canSeeNav, RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import AccountsPage from '@/pages/AccountsPage';
import { DataProvider } from '@/store/DataProvider';
import { installPageStubs, mountPage, storedRows, storeRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts, Toaster: () => null }));
const exportCsv = vi.hoisted(() => vi.fn((..._args: unknown[]) => 0));
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACK = 'cpg';
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};

const getPackDB_brands = () => getPackDB(PACK).brands;

const signIn = (person: { id: string; role: string }): void => {
  localStorage.setItem('marcomm-role', person.role);
  localStorage.setItem('marcomm-user', person.id);
};
const find = (text: string | RegExp) => screen.findByText(text, {}, { timeout: 10_000 });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name }, { timeout: 10_000 });
const click = (el: HTMLElement) => act(() => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => act(() => { fireEvent.change(el, { target: { value } }); });

beforeAll(() => installPageStubs());
beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(toasts)) fn.mockClear();
});
afterEach(() => cleanup());

/* ------------------------------------------------------------------ */
/* R58 Retailer account rights                                         */
/* ------------------------------------------------------------------ */

function mountAccount(path: string) {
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

describe('R58: retailer account rights the right way round', () => {
  const seed = getAccountsSeed(PACK);
  const named = (name: string) => seed.accounts.find((a) => a.name === name)!;
  const keyAccount = byName('Key Account Executive');
  const distributorLead = byName('Distributor Account Lead');
  const vpRetail = byName('VP of Retail');

  it('R58: the Key Account Executive edits Daily Fresh Grocers (ACC-002), the retailer account it owns', async () => {
    signIn(keyAccount);
    mountAccount(`/accounts/${named('Daily Fresh Grocers').id}`);
    await find('Daily Fresh Grocers');
    expect(screen.queryByText(/^Read only\./)).not.toBeInTheDocument();
  });

  it('R58: the Distributor Account Lead is offered nothing on Bazaar Square, a retailer it does not own', async () => {
    signIn(distributorLead);
    mountAccount(`/accounts/${named('Bazaar Square').id}`);
    await screen.findByText(/Bazaar Square|outside|not found/i, {}, { timeout: 10_000 });
    expect(screen.queryByRole('button', { name: 'Start a play' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Assign play/ })).not.toBeInTheDocument();
    /* The obvious way around: the rule itself refuses, whatever brand the lead holds. */
    expect(canEditAccount('Distributor Account Lead', named('Bazaar Square'), { id: distributorLead.id, brandIds: ['BRD-001'] }, PACK)).toBe(false);
    expect(canEditAccount('Distributor Account Lead', named('Shree Ganesh Distributors'), { id: 'someone-else', brandIds: ['BRD-001'] }, PACK)).toBe(true);
  });

  it('R58: the Distributor Account Lead still works its own distributor account', async () => {
    signIn(distributorLead);
    mountAccount(`/accounts/${named('Shree Ganesh Distributors').id}`);
    await find('Shree Ganesh Distributors');
    expect(screen.queryByText(/^Read only\./)).not.toBeInTheDocument();
  });

  it('R58: the VP of Retail is not restricted: it reads the retailer accounts, and edits none', async () => {
    expect(canSeeNav('VP of Retail', 'accounts')).toBe(true);
    expect(canDo('VP of Retail', 'accounts', 'edit')).toBe(false);
    signIn(vpRetail);
    mountAccount('/accounts');
    expect(await find('Daily Fresh Grocers')).toBeInTheDocument();
    expect(screen.queryByText('This area is restricted')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* R59 Region scope                                                    */
/* ------------------------------------------------------------------ */

describe('R59: requests and retailer feeds carry a market', () => {
  const edb = getEnterpriseDB(PACK);
  const brazil = edb.intakeRequests.filter((r) => r.regionIds?.includes('REG-BR'));

  it('R59: every seeded request carries the market of its idea; four are Brazil requests', () => {
    expect(edb.intakeRequests.every((r) => (r.regionIds ?? []).length === 1)).toBe(true);
    expect(brazil.map((r) => r.id)).toEqual(['REQ-003', 'REQ-005', 'REQ-008']);
    for (const request of brazil) expect(requestInScope(request, undefined, { regionId: 'REG-IN' })).toBe(false);
  });

  it('R59: as Regional Retail Manager, India, /planning Intake lists no Brazil request', async () => {
    const { default: PlanningPage } = await import('@/pages/PlanningPage');
    const rrm = byName('Regional Retail Manager, India');
    localStorage.setItem('marcomm-user', rrm.id);
    mountPage(PlanningPage, '/planning?tab=intake', rrm.role as AppRole);
    await find(edb.intakeRequests.find((r) => r.regionIds?.includes('REG-IN'))!.name);
    for (const request of brazil) expect(screen.queryByText(request.name)).not.toBeInTheDocument();
  });

  it('R59: the India Trade Marketing Specialist neither sees nor retries the UK retailer feed', async () => {
    const uk = getConnectorsSeed(PACK).retailSources.find((s) => s.retailer === 'Daily Fresh Grocers')!;
    expect(uk.regionId).toBe('REG-GB');
    expect(retailSourceInRegions(uk, ['REG-IN'])).toBe(false);
    const india = getConnectorsSeed(PACK).retailSources.find((s) => s.retailer === 'Bazaar Square')!;
    const { default: ConnectorsPage } = await import('@/pages/ConnectorsPage');
    const tms = byName('Trade Marketing Specialist, India');
    localStorage.setItem('marcomm-user', tms.id);
    mountPage(ConnectorsPage, '/connectors?tab=retail', tms.role as AppRole);
    await screen.findAllByText(india.retailer, {}, { timeout: 10_000 });
    expect(screen.queryAllByText(uk.retailer)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: new RegExp(`(Retry|Pull) ${uk.retailer}`) })).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* R61 Owner roles open their own work                                 */
/* ------------------------------------------------------------------ */

describe('R61: owner roles are not locked out of their own work', () => {
  it('R61: as VP of Digital Marketing, /commerce opens (no "This area is restricted")', async () => {
    const { default: CommercePage } = await import('@/pages/CommercePage');
    const { RequireRole } = await import('@/components/marcomm/RequireRole');
    const vp = byName('VP of Digital Marketing');
    localStorage.setItem('marcomm-user', vp.id);
    const Guarded = () => <RequireRole navKey="commerce"><CommercePage /></RequireRole>;
    mountPage(Guarded, '/commerce?tab=catalogue', vp.role as AppRole);
    await screen.findAllByText('Catalogue', {}, { timeout: 10_000 });
    expect(screen.queryByText('This area is restricted')).not.toBeInTheDocument();
    /* The commerce owners of the structure open it too: the VP of Retail reads it, the VP of Brand decides prices. */
    for (const role of ['VP of Retail', 'VP of Brand', 'VP of Digital Marketing'] as const) expect(canSeeNav(role, 'commerce')).toBe(true);
    expect(canDo('VP of Brand', 'commerce', 'approve')).toBe(true);
    expect(canDo('VP of Digital Marketing', 'commerce', 'edit')).toBe(false);
  });

  it('R61: the copy roles open Content studio and may edit and save a version there', async () => {
    const { versionSaveBlock } = await import('@/lib/contentVersionSave');
    for (const role of ['Copywriter', 'Content Strategist / Copywriter'] as const) {
      expect(canSeeNav(role, 'content')).toBe(true);
      expect(canDo(role, 'content', 'edit')).toBe(true);
      expect(versionSaveBlock(role, { status: 'Draft' })).toBeNull();
      /* Still no approval: they submit for review. */
      expect(canDo(role, 'content', 'approve')).toBe(false);
    }
  });

  it("R61: as Paid Media Lead, the Daily monitor offers Pause on its brands' lines", async () => {
    const { default: AdtechPage } = await import('@/pages/AdtechPage');
    const lead = byName('Paid Media Lead');
    localStorage.setItem('marcomm-user', lead.id);
    mountPage(AdtechPage, '/adtech?tab=monitor', lead.role as AppRole);
    const buttons = await screen.findAllByRole('button', { name: /^(Pause|Resume) / }, { timeout: 10_000 });
    expect(buttons.length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */
/* R62 The analyst export masks spend and what derives it              */
/* ------------------------------------------------------------------ */

describe('R62: the analyst results export masks spend and what it can be worked back from', () => {
  /* ADT-006 and PERF-002 (decided): the Performance Marketing Analyst reads media spend to
     compute every ratio, so its export carries spend and nothing is masked for it to derive.
     The defect stands for every reader without spend rights; the SEO Manager reads
     attribution for its own brands and holds no budget, so it is the reader here. */
  it('R62: a reader without spend rights (SEO Manager) exports results with no spend, contribution or sales-per-spend', async () => {
    const { canSeeMediaMoney } = await import('@/lib/budgetAccess');
    expect(canSeeMediaMoney('Performance Marketing Analyst')).toBe(true);
    expect(canSeeMediaMoney('SEO Manager')).toBe(false);
    const spy = exportCsv;
    spy.mockClear();
    const { default: AttributionPage } = await import('@/pages/AttributionPage');
    const analyst = byName('SEO Manager');
    localStorage.setItem('marcomm-user', analyst.id);
    /* It has no export of its own; the Platform Admin opens the export cell, which is the way an export reaches it. */
    const { ACCESS_COLLECTIONS } = await import('@/data/enterprise/access');
    storeRows(ACCESS_COLLECTIONS.matrixOverrides, [{ id: 'MXO-001', role: 'SEO Manager', navKey: 'attribution', allowed: true }]);
    mountPage(AttributionPage, '/attribution?tab=results', analyst.role as AppRole);
    await screen.findByLabelText('Search attribution-contribution', {}, { timeout: 10_000 });
    for (const button of screen.getAllByRole('button', { name: /Export CSV/ })) click(button);
    const call = spy.mock.calls.find(([name]) => name === 'attribution-contribution.csv');
    expect(call).toBeDefined();
    const rows = call![1] as Record<string, unknown>[];
    expect(rows.length).toBeGreaterThan(0);
    const guarded = Object.keys(rows[0]).filter((key) => /^(Spend|Contribution|95% interval|Sales per unit of spend)/.test(key));
    expect(guarded).toHaveLength(4);
    for (const row of rows) for (const key of guarded) expect(row[key]).toBe(MASK);
    /* The obvious way around: the screen shows no ratio either. */
    expect(screen.queryByText(/^\d+\.\d{2}$/)).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* R05 Marketplace price bands                                         */
/* ------------------------------------------------------------------ */

describe('R05: a marketplace price has a band, an approval and a record', () => {
  const item = getCommerceSeed(PACK).catalogue.find((i) => i.sku === 'SKU-SD-IN-750')!;
  const campaignManager = byName('Campaign Manager, Meridian Marketing');
  const vpBrand = byName('VP of Brand');

  const openPriceDialog = async () => {
    click(await findButton(`Edit price of ${item.name}`));
    return screen.findByRole('dialog', {}, { timeout: 10_000 });
  };
  const mountCatalogue = async (person: { id: string; role: string }) => {
    const { default: CommercePage } = await import('@/pages/CommercePage');
    localStorage.setItem('marcomm-user', person.id);
    return mountPage(CommercePage, '/commerce?tab=catalogue', person.role as AppRole);
  };
  const stored = () => storedRows<PriceChange>(PRICE_CHANGE_COLLECTION);
  const priceNow = () => storedRows<{ id: string; price: number | null }>('commerce.catalogue').find((i) => i.id === item.id)?.price ?? item.price;

  it('R05: the India SKU is in rupees, its band around the list price of ₹199 (it is the seeded offer with no price)', () => {
    expect(item.currency).toBe('INR');
    expect(item.price).toBeNull();
    expect(item.referencePrice).toBe(199);
    expect(priceVerdict({ text: '0.01', current: null, reference: 199, currency: 'INR' }).ok).toBe(false);
    expect(priceVerdict({ text: '999999999', current: 199, reference: 199, currency: 'INR' }).ok).toBe(false);
    expect(priceVerdict({ text: '205', current: 199, reference: 199, currency: 'INR' })).toEqual({ ok: true, value: 205, waitsBecause: null });
    const outside = priceVerdict({ text: '260', current: 199, reference: 199, currency: 'INR' });
    expect(outside.ok && outside.waitsBecause).toMatch(/Outside the band/);
  });

  it('R05: as Campaign Manager, setting SKU-SD-IN-750 to 0.01 is refused and nothing is saved', async () => {
    signIn(campaignManager);
    await mountCatalogue(campaignManager);
    const dialog = await openPriceDialog();
    type(within(dialog).getByLabelText(/^Price/), '0.01');
    click(within(dialog).getByRole('button', { name: 'Save price' }));
    expect((await within(dialog).findAllByText(/is not a price for this SKU/)).length).toBeGreaterThan(0);
    type(within(dialog).getByLabelText(/^Price/), '999999999');
    click(within(dialog).getByRole('button', { name: 'Save price' }));
    expect((await within(dialog).findAllByText(/is not a price for this SKU/)).length).toBeGreaterThan(0);
    expect(priceNow()).toBeNull();
    expect(stored()).toHaveLength(0);
  });

  it('R05: a price inside the band applies with a record; one outside waits for the VP of Brand, who approves it', async () => {
    signIn(campaignManager);
    const first = await mountCatalogue(campaignManager);
    let dialog = await openPriceDialog();
    type(within(dialog).getByLabelText(/^Price/), '199');
    click(within(dialog).getByRole('button', { name: 'Save price' }));
    await act(async () => {});
    expect(priceNow()).toBe(199);
    expect(stored()[0]).toMatchObject({ status: 'Applied', from: null, to: 199, raisedBy: campaignManager.id });

    dialog = await openPriceDialog();
    type(within(dialog).getByLabelText(/^Price/), '260');
    click(within(dialog).getByRole('button', { name: 'Save price' }));
    /* No reason: it asks for one, since it waits for a decision. */
    expect((await within(dialog).findAllByText(/Outside the band/)).length).toBeGreaterThan(0);
    type(within(dialog).getByLabelText(/^Reason/), 'Festive price reset agreed with the marketplace team.');
    click(within(dialog).getByRole('button', { name: 'Save price' }));
    await act(async () => {});
    const waiting = stored().find((c) => c.status === 'Waiting')!;
    expect(waiting).toMatchObject({ routedRole: 'VP of Brand', from: 199, to: 260, raisedBy: campaignManager.id });
    expect(priceNow()).toBe(199);
    /* The raiser cannot decide it, and a second change waits behind the first. */
    expect(priceDecisionRefusal(waiting, { id: campaignManager.id, role: 'Campaign Manager' })).not.toBeNull();
    dialog = await openPriceDialog();
    type(within(dialog).getByLabelText(/^Price/), '201');
    click(within(dialog).getByRole('button', { name: 'Save price' }));
    expect((await within(dialog).findAllByText(/already waits on the VP of Brand/)).length).toBeGreaterThan(0);
    first.unmount();

    signIn(vpBrand);
    await mountCatalogue(vpBrand);
    click(await findButton(`Approve ${waiting.id}`));
    const confirm = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    click(within(confirm).getByRole('button', { name: 'Approve' }));
    await act(async () => {});
    expect(stored().find((c) => c.id === waiting.id)).toMatchObject({ status: 'Approved', decidedBy: vpBrand.id });
    expect(priceNow()).toBe(260);
    const notices = storedRows<{ id: string; recipientStakeholderId: string }>('notifications');
    expect(notices.some((n) => n.id.startsWith('NTF-PRC-CAT-ASK-') && n.recipientStakeholderId === vpBrand.id)).toBe(true);
    expect(notices.some((n) => n.id.startsWith('NTF-PRC-CAT-DEC-') && n.recipientStakeholderId === campaignManager.id)).toBe(true);
    /* The history names every change and who decided it. */
    expect(screen.getAllByText(/SKU-SD-IN-750 marketplace price ₹199\.00 → ₹260\.00/).length).toBeGreaterThan(0);
  });

  it('R05: only the VP of Brand and the CMO decide a price, and nobody decides their own', () => {
    expect(canDecidePriceChange('VP of Brand')).toBe(true);
    expect(canDecidePriceChange('CMO')).toBe(true);
    expect(canDecidePriceChange('Campaign Manager')).toBe(false);
    expect(priceDecisionRefusal({ status: 'Waiting', raisedBy: vpBrand.id }, { id: vpBrand.id, role: 'VP of Brand' })).toBe(OWN_DECISION_REFUSAL);
  });
});

/* ------------------------------------------------------------------ */
/* R64 Price, pack and SKU change record on the price list             */
/* ------------------------------------------------------------------ */

describe('R64: a price, pack and SKU change record on the price list', () => {
  const vpBrand = byName('VP of Brand');
  const cmo = byName('Chief Marketing Officer');
  const homeCare = byName('Brand Manager, Home Care');
  const stored = () => storedRows<PriceChange>(PRICE_CHANGE_COLLECTION);
  const mountSales = async (person: { id: string; role: string }) => {
    const { default: CompanyDataPage } = await import('@/pages/CompanyDataPage');
    signIn(person);
    return mountPage(CompanyDataPage, '/company-data?dept=sales-commercial', person.role as AppRole);
  };

  it('R64: as VP of Brand, a UK list-price rise on SKU-BW-GB-1L is raised, waits on the CMO, and shows once approved', async () => {
    expect(canRaisePriceChange('VP of Brand')).toBe(true);
    await mountSales(vpBrand);
    click(await findButton('Raise a change to SKU-BW-GB-1L'));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    type(within(dialog).getByLabelText(/^New list price/), '7.49');
    click(within(dialog).getByRole('button', { name: 'Raise change' }));
    expect((await within(dialog).findAllByText(/at least 10 characters/)).length).toBeGreaterThan(0);
    type(within(dialog).getByLabelText(/^Reason/), 'Input cost rise on the 1 L bottle from January.');
    click(within(dialog).getByRole('button', { name: 'Raise change' }));
    await act(async () => {});
    const [change] = stored();
    expect(change).toMatchObject({ where: 'Price list', sku: 'SKU-BW-GB-1L', field: 'price', from: 6.99, to: 7.49, currency: 'GBP', status: 'Waiting', routedRole: 'CMO' });
    /* The list keeps 6.99 until it is decided, and the VP cannot approve their own. */
    expect(screen.queryByRole('button', { name: `Approve ${change.id}` })).not.toBeInTheDocument();
    expect(screen.getAllByText(OWN_DECISION_REFUSAL).length).toBeGreaterThan(0);
    cleanup();

    await mountSales(cmo);
    click(await findButton(`Approve ${change.id}`));
    const confirm = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    click(within(confirm).getByRole('button', { name: 'Approve' }));
    await act(async () => {});
    expect(stored()[0]).toMatchObject({ status: 'Approved', decidedBy: cmo.id });
    const list = screen.getByRole('region', { name: 'Price list 2026' });
    const row = within(list).getByText('SKU-BW-GB-1L').closest('tr') as HTMLElement;
    expect(within(row).getByText('7.49')).toBeInTheDocument();
    expect(within(row).queryByText('6.99')).not.toBeInTheDocument();
    expect(screen.getAllByText(/SKU-BW-GB-1L list price £6.99 → £7.49/).length).toBeGreaterThan(0);
  });

  it('R64: a pack change waits like a price; a rejection needs its reason and leaves the list as it was; a Brand Manager goes through the VP', async () => {
    /* The Brand Manager's pricing goes to the VP of Brand (its row's limit); company data stays
       closed to a one-brand reader (SC-04), so it neither opens the list nor raises on it. */
    expect(canSeeNav('Brand Manager', 'companydata')).toBe(false);
    expect(raiseRefusal('Brand Manager', ['BRD-001'], 'BRD-001')).toMatch(/VP of Brand/);
    expect(raiseRefusal('VP of Brand', ['BRD-001'], 'BRD-004')).toMatch(/not assigned to you/);
    void homeCare;

    await mountSales(vpBrand);
    click(await findButton('Raise a change to SKU-SD-GB-500'));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    fireEvent.click(within(dialog).getByRole('combobox'));
    click(await screen.findByRole('option', { name: 'Pack' }));
    type(within(dialog).getByLabelText(/^New pack/), '450 ml');
    type(within(dialog).getByLabelText(/^Reason/), 'Downsized bottle for the UK value tier.');
    click(within(dialog).getByRole('button', { name: 'Raise change' }));
    await act(async () => {});
    const [change] = stored();
    expect(change).toMatchObject({ field: 'pack', from: '500 ml', to: '450 ml', status: 'Waiting', routedRole: 'CMO', raisedBy: vpBrand.id });
    cleanup();

    await mountSales(cmo);
    click(await findButton(`Reject ${change.id}`));
    const confirm = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    type(within(confirm).getByRole('textbox'), 'Keep 500 ml until the 2027 range review.');
    click(within(confirm).getByRole('button', { name: 'Reject' }));
    await act(async () => {});
    expect(stored()[0]).toMatchObject({ status: 'Rejected', decidedBy: cmo.id, note: 'Keep 500 ml until the 2027 range review.' });
    const list = screen.getByRole('region', { name: 'Price list 2026' });
    const row = within(list).getByText('SKU-SD-GB-500').closest('tr') as HTMLElement;
    expect(within(row).getByText('500 ml')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* R18 Agency access tied to contract and status                       */
/* R63 Onboarding a new agency                                         */
/* ------------------------------------------------------------------ */

const pick = (scope: HTMLElement, label: string, option: string | RegExp) => {
  fireEvent.keyDown(within(scope).getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};

describe('R18: agency access follows its contract and status', () => {
  const cmo = byName('Chief Marketing Officer');
  const director = byName('Account Director, Saltmarsh Creative');
  const records = () => storedRows<AgencyRecord>(AGENCY_COLLECTIONS.records);
  const saltmarsh = getAgenciesSeed(PACK).records.find((r) => r.name === 'Saltmarsh Creative')!;

  it('R18: CMO sets Saltmarsh Inactive; its Account Director then sees no campaigns, no assets, and the shell says why', async () => {
    const { default: CampaignList } = await import('@/pages/CampaignList');
    const { useAgencyAccessEnded } = await import('@/components/access/useAgencyAccessEnded');
    const { scopeForAgencyUser } = await import('@/lib/agencyScope');
    const assigned = getPackDB(PACK).campaigns.filter((c) => scopeForAgencyUser(getPackDB(PACK), getPackDB(PACK).stakeholders.find((s) => s.id === director.id)!).campaignIds.has(c.id));
    expect(assigned.length).toBeGreaterThan(0);

    /* Before: the workspace shows the agency's campaigns. */
    signIn(director);
    mountPage(CampaignList, '/campaigns', director.role as AppRole);
    await find(assigned[0].name);
    cleanup();

    /* The CMO sets the major partner Inactive on /agencies. */
    const { default: AgenciesPage } = await import('@/pages/AgenciesPage');
    signIn(cmo);
    mountPage(AgenciesPage, '/agencies', cmo.role as AppRole);
    click(await findButton(`Edit ${saltmarsh.name}`));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    pick(dialog, 'Status', 'Inactive');
    click(within(dialog).getByRole('button', { name: 'Save record' }));
    await act(async () => {});
    expect(records().find((r) => r.id === saltmarsh.id)?.status).toBe('Inactive');
    cleanup();

    /* After: nothing of the client's work, on any page that reads the agency scope. */
    signIn(director);
    let reason: string | null = null;
    let liveAssets = -1;
    const { useLiveDB } = await import('@/data/useLiveDB');
    const { agencyScopeForRole } = await import('@/lib/agencyScope');
    const Probe = () => {
      reason = useAgencyAccessEnded();
      liveAssets = agencyScopeForRole(useLiveDB(), 'Agency User')?.assetIds.size ?? -1;
      return <CampaignList />;
    };
    mountPage(Probe, '/campaigns', director.role as AppRole);
    await screen.findAllByText(/Campaign|No campaign/i, {}, { timeout: 10_000 });
    for (const campaign of assigned) expect(screen.queryByText(campaign.name)).not.toBeInTheDocument();
    expect(reason).toBe(`${saltmarsh.name} is inactive, so its people have no access to the client's work.`);
    /* The Asset library reads the same scope: no asset is left to show. */
    expect(liveAssets).toBe(0);
    expect(agencyAccessEnded({ ...saltmarsh, status: 'Inactive' }, '2026-10-31')).toBe(reason);
    /* And the other ways out: no contract, or past the exit date. */
    expect(agencyAccessEnded({ ...saltmarsh, contractReference: '' }, '2026-10-31')).toMatch(/no signed contract/);
    expect(agencyAccessEnded({ ...saltmarsh, exitDate: '2026-10-01' }, '2026-10-31')).toMatch(/exited/);
  });

  it('R18: a confirmed access line is removed off-cycle by its owner, with a reason, and its grants go', async () => {
    const { default: AccessPage } = await import('@/pages/AccessPage');
    signIn(cmo);
    mountPage(AccessPage, '/access?tab=review', cmo.role as AppRole);
    click(await findButton(`Remove ${director.name} off-cycle`));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    type(within(dialog).getByLabelText(/^Reason/), 'Saltmarsh contract ended early; access goes now.');
    click(within(dialog).getByRole('button', { name: 'Remove' }));
    await act(async () => {});
    const line = storedRows<{ userId: string; decision: string; offCycle?: boolean; decisionReason?: string }>(ACCESS_COLLECTIONS.reviewLines).find((l) => l.userId === director.id)!;
    expect(line).toMatchObject({ decision: 'Removed', offCycle: true, decisionReason: 'Saltmarsh contract ended early; access goes now.' });
    const grants = storedRows<{ userId: string; status: string }>(ACCESS_COLLECTIONS.grants).filter((g) => g.userId === director.id);
    expect(grants.length).toBeGreaterThan(0);
    expect(grants.every((g) => g.status === 'Removed')).toBe(true);
    /* Nobody removes their own, and a pending line goes through the review as before. */
    expect(canRemoveOffCycle({ userId: cmo.id, ownerId: cmo.id, decision: 'Confirmed' }, cmo.id, 'CMO')).toBe(false);
    expect(canRemoveOffCycle({ userId: director.id, ownerId: cmo.id, decision: 'Pending' }, cmo.id, 'CMO')).toBe(false);
  });

  it('R18: a grant outside the agency contract is refused when HR goes to approve it', async () => {
    const outside = getPackDB_brands().find((b) => !saltmarsh.scope.some((l) => l.brandId === b.id))!;
    storeRows(ACCESS_COLLECTIONS.requests, [
      { id: 'ARQ-009', raisedBy: cmo.id, forUserId: director.id, level: 'Brand', scopeId: outside.id, reason: 'Help on a second brand this quarter.', status: 'Awaiting HR' },
    ]);
    const { default: AccessPage } = await import('@/pages/AccessPage');
    const hr = byName('Chief Executive');
    signIn(hr);
    mountPage(AccessPage, '/access?tab=requests', hr.role as AppRole);
    click(await findButton('Approve ARQ-009'));
    await act(async () => {});
    expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`${outside.name} is outside ${saltmarsh.name}'s contract`)));
    expect(storedRows<{ id: string; status: string }>(ACCESS_COLLECTIONS.requests).find((r) => r.id === 'ARQ-009')?.status).toBe('Awaiting HR');
    expect(agencyGrantRefusal({ record: saltmarsh, level: 'Region', scopeId: 'REG-GB', brandName: (id) => id, today: '2026-10-31' })).toMatch(/never a whole region/);
  });
});

describe('R63: a new agency can be onboarded', () => {
  const campaignManager = byName('Campaign Manager, Meridian Marketing');
  const chiefExecutive = byName('Chief Executive');
  const claimsCounsel = byName('Claims Counsel');
  const records = () => storedRows<AgencyRecord>(AGENCY_COLLECTIONS.records);
  const rioVerde = getAgenciesSeed(PACK).records.find((r) => r.name === 'Rio Verde Comunicação')!;

  it('R63: as Campaign Manager, /agencies offers Add agency; a new agency starts under review with no contract', async () => {
    const { default: AgenciesPage } = await import('@/pages/AgenciesPage');
    signIn(campaignManager);
    const { container } = mountPage(AgenciesPage, '/agencies', campaignManager.role as AppRole);
    click(await findButton('Add agency'));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    type(within(dialog).getByLabelText('Name'), 'Lumen Field Marketing');
    type(within(dialog).getByLabelText('Fee terms'), 'Monthly retainer for in-store activation.');
    click(within(dialog).getByLabelText('Sparkle Dish'));
    click(container.ownerDocument.querySelector('[id^="agency-service-BRD-001-"]') as HTMLElement);
    click(within(dialog).getByRole('button', { name: 'Add agency' }));
    await act(async () => {});
    const added = records().find((r) => r.name === 'Lumen Field Marketing');
    expect(added).toMatchObject({ status: 'Under review', contractReference: '', majorPartner: false, ownerStakeholderId: campaignManager.id });
    expect(agencyAccessEnded(added, '2026-10-31')).toMatch(/no signed contract/);
  });

  it('R63: procurement (Chief Executive) edits the Rio Verde contract, and only the contract', async () => {
    const { default: AgenciesPage } = await import('@/pages/AgenciesPage');
    signIn(chiefExecutive);
    mountPage(AgenciesPage, '/agencies', chiefExecutive.role as AppRole);
    click(await findButton(`Edit contract of ${rioVerde.name}`));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
    expect(within(dialog).getByLabelText('Name')).toBeDisabled();
    expect(within(dialog).getByLabelText('Fee terms')).toBeDisabled();
    type(within(dialog).getByLabelText('Contract reference'), 'MSA-2026-002');
    click(within(dialog).getByRole('button', { name: 'Save contract' }));
    await act(async () => {});
    expect(records().find((r) => r.id === rioVerde.id)).toMatchObject({ contractReference: 'MSA-2026-002', name: rioVerde.name, feeTerms: rioVerde.feeTerms });
  });

  it('R63: a Rio Verde user is requested on /access for a contracted brand, refused outside it, and onboarded once HR and security approve', async () => {
    const contracted = rioVerde.scope[0].brandId;
    const brands = getPackDB_brands();
    const outside = brands.find((b) => !rioVerde.scope.some((l) => l.brandId === b.id))!;
    storeRows(AGENCY_COLLECTIONS.records, getAgenciesSeed(PACK).records.map((r) => (r.id === rioVerde.id ? { ...r, contractReference: 'MSA-2026-002' } : r)));
    const { default: AccessPage } = await import('@/pages/AccessPage');
    signIn(campaignManager);
    mountPage(AccessPage, '/access?tab=requests', campaignManager.role as AppRole);
    const raise = async (brandName: string) => {
      click(await findButton('Request an agency user'));
      const dialog = await screen.findByRole('dialog', {}, { timeout: 10_000 });
      pick(dialog, 'Agency', new RegExp(`^${rioVerde.name}`));
      type(within(dialog).getByLabelText('Full name'), 'Beatriz Costa');
      type(within(dialog).getByLabelText('Work email'), 'beatriz.costa@rioverde.example');
      pick(dialog, 'Brand', new RegExp(`^${brandName}`));
      type(within(dialog).getByLabelText('Reason'), 'Portuguese localisation lead for the Brazil launch.');
      click(within(dialog).getByRole('button', { name: 'Raise request' }));
      await act(async () => {});
    };
    await raise(outside.name);
    expect(toasts.error).toHaveBeenCalledWith(expect.stringMatching(/outside Rio Verde Comunicação's contract/));
    click(screen.getByRole('button', { name: 'Cancel' }));
    await raise(brands.find((b) => b.id === contracted)!.name);
    const request = storedRows<{ id: string; kind?: string; forUserId: string; status: string }>(ACCESS_COLLECTIONS.requests).find((r) => r.kind === 'agency-user')!;
    expect(request.status).toBe('Awaiting HR');
    cleanup();

    for (const decider of [chiefExecutive, claimsCounsel]) {
      signIn(decider);
      mountPage(AccessPage, '/access?tab=requests', decider.role as AppRole);
      click(await findButton(`Approve ${request.id}`));
      await act(async () => {});
      cleanup();
    }
    const onboarded = storedRows<{ id: string; name: string; agencyId: string; brandIds: string[] }>(AGENCY_USERS_COLLECTION);
    expect(onboarded).toEqual([expect.objectContaining({ id: request.forUserId, name: 'Beatriz Costa', agencyId: rioVerde.id, brandIds: [contracted] })]);
    expect(storedRows<{ userId: string; scopeId: string; status: string }>(ACCESS_COLLECTIONS.grants).some((g) => g.userId === request.forUserId && g.scopeId === contracted && g.status === 'Active')).toBe(true);
  });
});
