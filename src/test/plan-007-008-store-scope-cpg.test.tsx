/**
 * WF-007 rest on Meridian. PLAN-008: a store dimension on campaigns, activities, events,
 * intake requests and plan lines, and a store scope for the Store Marketing Manager, the
 * Store Manager and the Field and Store Team on /planning intake, /execution, /calendar,
 * /events and /budget. PLAN-007: a region on requests (fixed for regional roles), the
 * Local Promotions Coordinator's own budget line, and "New trade request" for trade roles.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople, seededHeldScope } from '@/data/enterprise/access';
import { storeScopeDB } from '@/data/enterprise/accessView';
import { ownLineSeed, ownLinesOf, chargeLineFor } from '@/data/enterprise/ownBudgetLine';
import {
  getPlanningSeed, lineInScope, planningRights, requestFromForm, requestInScope, validateIntakeSubmission, type PlanRequest,
} from '@/data/enterprise/planning';
import { scopeLabelOf } from '@/data/enterprise/scopeLabel';
import { storeIdsOf, storeNamesOf, storeRecords } from '@/data/enterprise/stores';
import { TRADE_REQUEST_ROLES, tradeIntakeForm, tradeRequestErrors } from '@/data/enterprise/tradeRequest';
import { getPackDB } from '@/data/seed';
import { TODAY } from '@/data/selectors/campaignSelectors';
import BudgetPage from '@/pages/BudgetPage';
import CalendarPage from '@/pages/CalendarPage';
import EventsPage from '@/pages/EventsPage';
import ExecutionPage from '@/pages/ExecutionPage';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';


vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const CHAIN_A = 'RT-IN-001';
const people = routablePeople(PACK);
const personOf = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};
const storesOfRole = (role: string) => {
  const person = personOf(role);
  return storeIdsOf(person, seededHeldScope(person.id, PACK).regionIds, PACK);
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PLAN-008: the store dimension in the data', () => {
  it('reads stores from the trade accounts, one per retailer', () => {
    expect(storeRecords(PACK).map((s) => [s.id, s.name, s.regionId])).toEqual([
      ['RT-IN-001', 'Bazaar Square', 'REG-IN'],
      ['RT-GB-001', 'Daily Fresh Grocers', 'REG-GB'],
      ['RT-GB-002', 'ValuePoint Discount', 'REG-GB'],
    ]);
  });

  it('seeds the Chain A store promotions, the sampling days and the store request with the store', () => {
    const db = getPackDB(PACK);
    const store = (rows: readonly { id: string; storeId?: string }[], id: string) => rows.find((r) => r.id === id)?.storeId;
    expect(store(db.campaigns, 'CMP-001')).toBe(CHAIN_A);
    for (const id of ['ACT-001', 'ACT-002', 'ACT-018']) expect(store(db.campaignActivities, id)).toBe(CHAIN_A);
    for (const id of ['EVT-002', 'EVT-005']) expect(store(db.events, id)).toBe(CHAIN_A);
    expect(store(getEnterpriseDB(PACK).intakeRequests, 'REQ-010')).toBe(CHAIN_A);
    expect(getPlanningSeed(PACK).planLines.find((l) => l.campaignId === 'CMP-001')?.storeId).toBe(CHAIN_A);
    expect(getPlanningSeed(PACK).planLines.find((l) => l.campaignId === 'CMP-006')?.storeId).toBeUndefined();
  });

  it('gives the three store roles the Chain A store, and nobody else a store scope', () => {
    expect(storesOfRole('Store Marketing Manager')).toEqual([CHAIN_A]);
    expect(storesOfRole('Store Manager')).toEqual([CHAIN_A]);
    expect(storesOfRole('Field and Store Team')).toEqual([CHAIN_A]);
    for (const role of ['Local Promotions Coordinator', 'Regional Marketing Lead', 'Trade Marketer']) expect(storesOfRole(role)).toBeNull();
  });

  it('keeps other packs working: no stores, no store scope, no store fields', () => {
    for (const pack of ['hospitality', 'lifesciences'] as const) {
      expect(storeRecords(pack)).toEqual([]);
      const lead = routablePeople(pack).find((p) => p.role === 'Store Marketing Manager');
      expect(storeIdsOf(lead, null, pack)).toBeNull();
      expect(getEnterpriseDB(pack).intakeRequests.some((r) => r.storeId)).toBe(false);
      const db = getPackDB(pack);
      expect(storeScopeDB(db, null)).toBe(db);
    }
  });

  it('narrows the graph to the store: its activities and events, their campaigns, the store campaign budget', () => {
    const db = storeScopeDB(getPackDB(PACK), [CHAIN_A]);
    expect(db.campaignActivities.map((a) => a.id)).toEqual(['ACT-001', 'ACT-002', 'ACT-018']);
    expect(db.events.map((e) => e.id)).toEqual(['EVT-002', 'EVT-005']);
    expect(db.campaigns.map((c) => c.id).sort()).toEqual(['CMP-001', 'CMP-006']);
    expect(db.budgets.flatMap((b) => b.allocations.map((a) => a.campaignId))).toEqual(['CMP-001']);
    expect(db.communications.every((c) => c.campaignActivityId && ['ACT-001', 'ACT-002', 'ACT-018'].includes(c.campaignActivityId))).toBe(true);
  });

  it('keeps intake and plan lines to the store, and names it in the scope line', () => {
    const scope = { storeIds: [CHAIN_A] };
    const requests = getEnterpriseDB(PACK).intakeRequests;
    expect(requests.filter((r) => requestInScope(r, undefined, scope)).map((r) => r.id)).toEqual(['REQ-010']);
    expect(requests.filter((r) => requestInScope(r, undefined, {})).length).toBe(requests.length);
    const lines = getPlanningSeed(PACK).planLines.filter((l) => lineInScope(l, scope));
    expect(lines.map((l) => l.campaignId ?? l.requestId)).toEqual(['CMP-001', 'REQ-010']);
    const db = getPackDB(PACK);
    const india = { brands: db.brands, businessUnits: db.businessUnits, regions: db.regions.filter((r) => r.id === 'REG-IN') };
    expect(scopeLabelOf({}, india, db, storeNamesOf([CHAIN_A], PACK))).toBe('All brands · All business units · India · Bazaar Square');
  });
});

describe('PLAN-008: store roles see their store on the pages', () => {
  it('as Store Marketing Manager the Planning scope line names the store and Intake lists only store requests', () => {
    mountPage(PlanningPage, '/planning?tab=intake', 'Store Marketing Manager');
    expect(screen.getByText(/Scope: .*India · Bazaar Square\./)).toBeInTheDocument();
    expect(screen.getByText('Retailer media test with Bazaar Square')).toBeInTheDocument();
    expect(screen.getByText(/^1 request ·/)).toBeInTheDocument();
    expect(screen.queryByText(/Lead Hearth Tea.s autumn/)).toBeNull();
  });

  it('as Store Manager the Execution page names the store and lists its checklist', () => {
    mountPage(ExecutionPage, '/execution', 'Store Manager');
    expect(screen.getByText(/Scope: .*India · Bazaar Square/)).toBeInTheDocument();
    expect(screen.getByText('Silk Hair sampling days Nov 14-15')).toBeInTheDocument();
  });

  it('as Field and Store Team Events lists only the store\'s event and names the store', () => {
    mountPage(EventsPage, '/events', 'Field and Store Team');
    expect(screen.getByText(/Scope: .*India · Bazaar Square/)).toBeInTheDocument();
    expect(screen.getAllByText('Silk Hair sampling days').length).toBeGreaterThan(0);
    expect(screen.getByText(/1 event in scope/)).toBeInTheDocument();
  });

  it('as Field and Store Team the Calendar names the store and drops other India activities', () => {
    mountPage(CalendarPage, '/calendar', 'Field and Store Team');
    expect(screen.getByText(/Scope: .*Bazaar Square/)).toBeInTheDocument();
    expect(screen.queryByText(/Repair routine social/)).toBeNull();
  });

  it('as Store Marketing Manager /budget names the store, shows the store line and only the store campaign', async () => {
    mountPage(BudgetPage, '/budget', 'Store Marketing Manager');
    expect(await screen.findByText(/Scope: .*Bazaar Square/, {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(within(screen.getByTestId('store-budget-card')).getByText(/Bazaar Square store promotions FY2026/)).toBeInTheDocument();
    expect(screen.queryByText('Silk Hair Repair Ritual — India')).toBeNull();
  });

  it('keeps the CMO on every request', () => {
    mountPage(PlanningPage, '/planning?tab=intake', 'CMO');
    expect(screen.getByText('Retailer media test with Bazaar Square')).toBeInTheDocument();
    expect(screen.getByText(/^10 requests ·/)).toBeInTheDocument();
    expect(screen.queryByText(/Bazaar Square\./)).toBeNull();
  });
});

describe('PLAN-007: a region on requests, the coordinator\'s own line, trade requests', () => {
  it('as Regional Marketing Lead "New request" opens with Region India fixed, and the request carries it', () => {
    mountPage(PlanningPage, '/planning?tab=intake', 'Regional Marketing Lead');
    fireEvent.click(screen.getAllByRole('button', { name: /^New request$/ })[0]);
    const region = screen.getByRole('combobox', { name: /Region/ });
    expect(region).toHaveTextContent('India');
    expect(region).toBeDisabled();
    expect(screen.getByText('Fixed to your region.')).toBeInTheDocument();
    const form = { name: 'x', brandId: 'BRD-001', regionId: 'REG-IN' } as Parameters<typeof requestFromForm>[0];
    expect(requestFromForm(form, 'Draft', 'STK-G03').regionIds).toEqual(['REG-IN']);
  });

  it('seeds "India local promotions FY2026" for the Local Promotions Coordinator, and its requests charge to it', () => {
    const lpc = personOf('Local Promotions Coordinator');
    const [line] = ownLineSeed(PACK);
    expect(line).toMatchObject({ name: 'India local promotions FY2026', ownerStakeholderId: lpc.id, regionId: 'REG-IN' });
    expect(chargeLineFor(lpc.id, 'REG-IN', [line])).toBe(line.id);
    expect(chargeLineFor(personOf('Trade Marketer').id, 'REG-IN', [line])).toBeUndefined();
    const charged = { id: 'REQ-900', status: 'Submitted', requestedBudget: 12_000, chargeLineId: line.id } as PlanRequest;
    const [standing] = ownLinesOf(lpc.id, [line], [charged, { ...charged, id: 'REQ-901', status: 'Draft' }]);
    expect(standing).toMatchObject({ committed: 12_000, remaining: line.amount - 12_000 });
  });

  it('as Local Promotions Coordinator its own line shows amounts on the Budget tab', () => {
    mountPage(PlanningPage, '/planning?tab=budget', 'Local Promotions Coordinator');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Budget' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Budget' }));
    const own = screen.getByTestId('own-budget-line');
    expect(own).toHaveTextContent(/^India local promotions FY2026: .+ approved \/ .+ committed \/ .+ remaining/);
    expect(own).not.toHaveTextContent('Restricted');
  });

  it('builds a trade request into a valid intake request for the retailer\'s store', () => {
    const edb = getEnterpriseDB(PACK);
    const db = getPackDB(PACK);
    const goal = edb.goals.find((g) => g.status === 'Active' && edb.focusAreas.find((f) => f.id === g.focusAreaId)?.planBrandId === 'BRD-001')!;
    const input = { brandId: 'BRD-001', retailerId: CHAIN_A, mechanic: 'Multi-buy', start: '2026-12-01', end: '2026-12-21', tradeSpend: 20_000, goalId: goal.id };
    expect(tradeRequestErrors(input, TODAY)).toEqual({});
    expect(tradeRequestErrors({ ...input, end: '2026-11-30', retailerId: '' }, TODAY)).toMatchObject({ retailerId: 'Choose a retailer.', end: 'The promotion ends before it starts.' });
    const built = tradeIntakeForm(input, {
      requesterId: personOf('Trade Marketer').id,
      retailers: storeRecords(PACK),
      brandName: (id) => db.brands.find((b) => b.id === id)?.name ?? id,
      focusAreaOfGoal: (id) => edb.goals.find((g) => g.id === id)?.focusAreaId ?? '',
      personas: db.customerPersonas,
      regionId: 'REG-IN',
    });
    expect(built.form.name).toBe('Sparkle Dish Multi-buy at Bazaar Square, Dec 1-21');
    expect(built.storeId).toBe(CHAIN_A);
    expect(validateIntakeSubmission(built.form, {
      goals: edb.goals, focusAreas: edb.focusAreas, personas: db.customerPersonas,
      modelOf: (id) => edb.brandProfiles.find((b) => b.brandId === id)?.businessModel ?? 'mixed',
      channelKindsOf: () => ['event'],
      brandName: (id) => id,
    })).toEqual({});
  });

  it('offers "New trade request" to the trade roles only, and its submission enters intake', () => {
    expect(TRADE_REQUEST_ROLES).toEqual(['Trade Marketer', 'Trade Marketing Specialist']);
    expect(planningRights('Trade Marketing Specialist' as never)).toMatchObject({ canRaiseTrade: true, canSubmit: false });
    expect(planningRights('Regional Marketing Lead')).toMatchObject({ canRaiseTrade: false });
    mountPage(PlanningPage, '/planning?tab=intake', 'Regional Marketing Lead');
    expect(screen.queryByRole('button', { name: /New trade request/ })).toBeNull();
    cleanup();
    mountPage(PlanningPage, '/planning?tab=intake', 'Trade Marketer');
    fireEvent.click(screen.getByRole('button', { name: /New trade request/ }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Submit trade request' }));
    expect(dialog.getByRole('alert')).toHaveTextContent('Choose a retailer.');
    expect(storedRows<PlanRequest>('intakeRequests').some((r) => r.trade)).toBe(false);
  });
});
