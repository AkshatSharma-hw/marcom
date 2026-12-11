/**
 * XC-007 leftovers on Meridian: the same figure or count on every page that shows it.
 *   - Committed and burn on the campaign page and the Command center at-risk card come from
 *     the budget book (purchase orders + media bookings over the line after moves).
 *   - Approvals: one count (src/data/selectors/approvalCounts.ts) on the Command center,
 *     the Approvals inbox, Governance and the Board pack.
 *   - BOARD-001: the Board pack's KPI attainment reads the KPIs Performance reads.
 *   - ADMIN-001: one identity list on Administration and Roles & access.
 *   - The login picker names the scope the app then shows.
 *   - /finance Forecast says its budget includes the draft lines.
 *   - The Command center utilization tile names its scope.
 *   - The copilot's budget answer quotes the book's figures (data only).
 */

import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { accessPeople } from '@/data/enterprise/access';
import { structureProfiles } from '@/data/enterprise/accessProfiles';
import { getApprovalGovSeed } from '@/data/enterprise/approvalGov';
import {
  budgetBook, burnLine, campaignAllocation, campaignBurn, campaignCommitted, reasonsWithBookBurn, scopeTotal,
} from '@/data/enterprise/budgetBook';
import { getExecutionSeed } from '@/data/enterprise/execution';
import { getFinanceSeed, liveLines, planningRevenue, standingPct, totalFromPct } from '@/data/enterprise/finance';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { heldScopeLabelOf } from '@/data/enterprise/scopeLabel';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, TODAY, campaignHealth, campaignsInScope } from '@/data/selectors';
import {
  approvalCounts, approvalCountsLine, isOverdueApproval, openApprovals,
} from '@/data/selectors/approvalCounts';
import { kpiResults, kpiStatusCounts, kpiStatusRows } from '@/data/selectors/kpiStatus';
import type { Approval } from '@/data/types';
import { fmtCurrency } from '@/lib/format';
import AccessPage from '@/pages/AccessPage';
import AdminPage from '@/pages/AdminPage';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import BoardPackPage from '@/pages/BoardPackPage';
import CampaignDetail from '@/pages/CampaignDetail';
import CommandCenter from '@/pages/CommandCenter';
import FinancePage from '@/pages/FinancePage';
import GovernancePage from '@/pages/GovernancePage';
import LoginPicker from '@/pages/LoginPicker';
import PerformancePage from '@/pages/PerformancePage';
import { routeIntent, type CopilotBudgetFigures } from '@/services/copilot';
import { installPageStubs, mountPage } from './sweep/orgMount';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render } from '@testing-library/react';
import { RoleProvider } from '@/lib/rbac';
import { ScopeProvider } from '@/lib/ScopeProvider';
import { DataProvider } from '@/store/DataProvider';
import { TooltipProvider } from '@/components/ui/tooltip';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getFinanceSeed(PACK);
const planning = getPlanningSeed(PACK);
const financeTotal = totalFromPct(planningRevenue(getEnterpriseDB().cascadeNodes, new Map()), standingPct(seed.totalChanges));
const book = budgetBook({
  lines: liveLines(seed.lines, planning.planLines),
  moves: seed.moves,
  commitments: planning.commitments,
  total: financeTotal,
  budgets: db.budgets,
});
const seedOpen = openApprovals({
  approvals: db.approvals,
  executionApprovals: getExecutionSeed(PACK).approvals,
  escalations: getApprovalGovSeed(PACK).escalations,
});

/** Mount as a named person (a second holder of a role is named by id). */
function mountAs(Page: Parameters<typeof mountPage>[0], path: string, role: Parameters<typeof mountPage>[2], userId?: string) {
  if (userId) localStorage.setItem('marcomm-user', userId);
  return mountPage(Page, path, role);
}

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('XC-007: committed and burn on a campaign read the budget book', () => {
  it('Sparkle Dish Festive Price-off — UK: €154,062 committed of €168,067, 92%', () => {
    const burn = campaignBurn(book, 'CMP-015');
    expect(burn).not.toBeNull();
    expect(fmtCurrency(burn!.committed)).toBe('€154,062');
    expect(fmtCurrency(burn!.allocation)).toBe('€168,067');
    expect((burn!.burn * 100).toFixed(1)).toBe('91.7');
    const schedule = campaignHealth(db, 'CMP-015')!.scheduleProgress;
    expect(burnLine(burn!, schedule, fmtCurrency)).toBe('Budget burn 92% (€154,062 committed of €168,067) vs schedule 33%');
    /* A reader who may not see budget money gets the percentages only. */
    expect(burnLine(burn!, schedule, null)).toBe('Budget burn 92% vs schedule 33%');
    /* Only the burn reason is restated; the others pass through. */
    expect(reasonsWithBookBurn(['Budget burn 63% is far ahead of schedule 33%', '1 blocked activity'], burn, schedule, fmtCurrency))
      .toEqual(['Budget burn 92% (€154,062 committed of €168,067) vs schedule 33%', '1 blocked activity']);
  });

  it('the campaign page shows the book figure', async () => {
    localStorage.setItem('marcomm-role', 'CMO');
    render(
      <MemoryRouter initialEntries={['/campaigns/CMP-015']}>
        <RoleProvider>
          <ScopeProvider>
            <DataProvider>
              <TooltipProvider>
                <Routes>
                  <Route path="/campaigns/:id" element={<CampaignDetail />} />
                </Routes>
              </TooltipProvider>
            </DataProvider>
          </ScopeProvider>
        </RoleProvider>
      </MemoryRouter>,
    );
    const sub = await screen.findByText('€154,062 committed of €168,067', {}, { timeout: 10_000 });
    const tile = sub.closest('[class*="rounded"]') as HTMLElement;
    expect(within(tile.parentElement ?? tile).getByText('92%')).toBeInTheDocument();
    expect(screen.getByText('92% burn')).toBeInTheDocument();
  });

  it('the Command center at-risk card quotes the same figure', async () => {
    mountPage(CommandCenter, '/dashboard', 'CMO');
    expect(await screen.findByText(/Budget burn 92% \(€154,062 committed of €168,067\) vs schedule 33%/, {}, { timeout: 10_000 })).toBeInTheDocument();
  });
});

describe('XC-007: one count of approvals', () => {
  it('overdue is pending and due before the end of the demo day, in both approval stores', () => {
    const base = db.approvals[0];
    const at = (slaDueAt: string, status: Approval['status'] = 'In Review'): Approval => ({ ...base, status, slaDueAt });
    expect(DEMO_NOW_ISO).toBe(`${TODAY}T23:59:59Z`);
    /* Due this morning on the demo day: past SLA by the end-of-day clock (the Board pack's
       date-only test called it on time). */
    expect(isOverdueApproval(at(`${TODAY}T10:00:00Z`))).toBe(true);
    expect(isOverdueApproval(at('2026-11-01T09:00:00Z'))).toBe(false);
    expect(isOverdueApproval(at('2026-10-01T09:00:00Z', 'Approved'))).toBe(false);
    const counts = approvalCounts(seedOpen, '');
    expect(counts.pastSla.map((i) => i.id)).toEqual(['APR-002', 'EXA-002', 'APR-011']);
  });

  it('Governance, the Board pack and the Command center show the same overdue count', async () => {
    const expected = approvalCounts(seedOpen, '').pastSla.length;
    mountPage(GovernancePage, '/governance', 'CMO');
    const govLabel = await screen.findByText('Overdue approvals', {}, { timeout: 10_000 });
    const govTile = govLabel.closest('[class*="rounded"]') as HTMLElement;
    expect(within(govTile).getByText(String(expected))).toBeInTheDocument();
    cleanup();

    mountPage(BoardPackPage, '/reports', 'CMO');
    expect(await screen.findByText(`${expected} approvals`, {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`and ${expected} pending approvals past SLA`))).toBeInTheDocument();
    cleanup();

    mountPage(CommandCenter, '/dashboard', 'CMO');
    const metric = await screen.findByText('Open past SLA', {}, { timeout: 10_000 });
    expect(within(metric.parentElement as HTMLElement).getByText(String(expected))).toBeInTheDocument();
  });

  it('Brand Manager, Home Care: the Command center and Approvals read the same two numbers', async () => {
    mountAs(CommandCenter, '/dashboard', 'Brand Manager', 'STK-G09');
    const heading = await screen.findByText(/waiting on you · \d+ open on your brands/, {}, { timeout: 10_000 });
    const line = (heading.textContent ?? '').match(/(\d+) waiting on you · (\d+) open on your brands/)!;
    cleanup();

    mountAs(ApprovalsInbox, '/approvals', 'Brand Manager', 'STK-G09');
    expect(await screen.findByText(new RegExp(`${line[1]} waiting on you · ${line[2]} open on your brands`), {}, { timeout: 10_000 })).toBeInTheDocument();
    /* The phrase "open across the org" is gone from both. */
    expect(screen.queryByText(/open across the org/)).toBeNull();
  });

  it('the line reads "<n> waiting on you · <m> open on your brands"', () => {
    const counts = approvalCounts(seedOpen, 'STK-003');
    expect(approvalCountsLine(counts)).toBe(`${counts.waitingOnYou.length} waiting on you · ${seedOpen.length} open on your brands`);
    /* Claims Counsel's campaign-asset approval waits on them too. */
    expect(counts.waitingOnYou.map((i) => i.id)).toContain('EXA-002');
  });
});

describe('BOARD-001: KPI attainment over the KPIs Performance reports', () => {
  const rows = kpiStatusRows(db, campaignsInScope(db, {}));
  const onTrack = kpiStatusCounts(rows)['On track'];
  const results = kpiResults(rows);

  it('counts every KPI in scope with a result, not only those on a campaign', () => {
    expect(results.rows.length).toBeGreaterThan(3);
    expect(results.rows.length).toBeLessThanOrEqual(rows.length);
  });

  it('the Board pack tile and Performance give the same on-track count', async () => {
    mountPage(BoardPackPage, '/reports', 'Executive');
    expect(
      await screen.findByText(`${onTrack} of ${results.rows.length} KPIs on track · mean across the ${results.rows.length} KPIs with results in §3`, {}, { timeout: 10_000 }),
    ).toBeInTheDocument();
    cleanup();

    mountPage(PerformancePage, '/performance', 'Executive');
    const label = await screen.findByText('KPIs on track', {}, { timeout: 10_000 });
    const tile = label.closest('[class*="rounded"]') as HTMLElement;
    expect(within(tile.parentElement ?? tile).getByText(`${onTrack} of ${rows.length}`)).toBeInTheDocument();
  });
});

describe('ADMIN-001: one identity list', () => {
  const people = accessPeople(PACK);
  const seated = structureProfiles(PACK).length;

  it('56 people, 40 in the structure, across 54 roles', () => {
    expect(people.length).toBe(56);
    expect(seated).toBe(40);
    expect(new Set(people.map((p) => p.role)).size).toBe(54);
  });

  it('Administration counts the people Roles & access counts', async () => {
    mountPage(AdminPage, '/admin', 'Platform Admin');
    const label = await screen.findByText('Identities', {}, { timeout: 10_000 });
    const tile = label.closest('[class*="rounded"]') as HTMLElement;
    expect(within(tile.parentElement ?? tile).getByText('56')).toBeInTheDocument();
    expect(screen.getByText('40 in the structure, 16 outside · across 54 roles and 4 regions')).toBeInTheDocument();
    cleanup();

    mountPage(AccessPage, '/access', 'Platform Admin');
    const structure = await screen.findByText('People in the structure', {}, { timeout: 10_000 });
    const sTile = structure.closest('[class*="rounded"]') as HTMLElement;
    expect(within(sTile.parentElement ?? sTile).getByText('40')).toBeInTheDocument();
  });
});

describe('XC-007: the login picker names the scope the app then shows', () => {
  it('the CMO reads the whole company on the picker, not its roster home unit', async () => {
    const whole = heldScopeLabelOf({ brandIds: null, businessUnitIds: null, regionIds: null });
    expect(whole).toBe('All brands · All business units · All regions');
    mountPage(LoginPicker, '/login', 'CMO');
    const card = (await screen.findByRole('button', { name: /^Sign in as Chief Marketing Officer, Meridian/ }, { timeout: 10_000 }));
    expect(within(card).getByText('All business units · All regions')).toBeInTheDocument();
    expect(within(card).getByText('Enterprise')).toBeInTheDocument();
    expect(within(card).queryByText(/Home Care · GB/)).toBeNull();
  });
});

describe('FIN-014: the forecast says its budget includes the draft lines', () => {
  it('names the draft lines and their amount', async () => {
    const drafts = liveLines(seed.lines, planning.planLines).filter((l) => l.status !== 'Approved');
    expect(drafts.length).toBeGreaterThan(0);
    localStorage.setItem('marcomm-role', 'CMO');
    render(
      <MemoryRouter initialEntries={['/finance?tab=forecast']}>
        <RoleProvider>
          <ScopeProvider>
            <DataProvider>
              <TooltipProvider>
                <FinancePage />
              </TooltipProvider>
            </DataProvider>
          </ScopeProvider>
        </RoleProvider>
      </MemoryRouter>,
    );
    const note = await screen.findByTestId('forecast-budget-drafts', {}, { timeout: 10_000 });
    expect(note.textContent).toMatch(new RegExp(`includes ${drafts.length} draft lines?, €`));
  });
});

describe('XC-007: the utilization tile names its scope', () => {
  it('Head of Brand reads the company total; Brand Manager, Home Care reads its brands', async () => {
    mountPage(CommandCenter, '/dashboard', 'Brand Manager');
    expect(await screen.findByText('Committed vs total budget, All brands · All business units · All regions', {}, { timeout: 10_000 })).toBeInTheDocument();
    cleanup();
    mountAs(CommandCenter, '/dashboard', 'Brand Manager', 'STK-G09');
    /* Report R19 (merged) seats Brightwash beside Sparkle Dish on this Brand Manager. */
    expect(await screen.findByText(/^Committed vs planned, Sparkle Dish, Brightwash · /, {}, { timeout: 10_000 })).toBeInTheDocument();
  });
});

describe('XC-007: the copilot quotes the budget book (data only)', () => {
  it('planned and committed are the figures handed in', () => {
    const total = scopeTotal(book, {}, db.businessUnits.map((u) => u.id));
    const budget: CopilotBudgetFigures = {
      planned: total.planned,
      committed: total.committed,
      committedOf: (id) => (campaignAllocation(book, id) === null ? null : campaignCommitted(book, id)),
    };
    const answer = routeIntent('How is the budget tracking?', db, { role: 'CMO', budget });
    expect(answer.intent).toBe('budget-roi');
    expect(answer.answer).toContain(`${fmtCurrency(total.committed)} committed against ${fmtCurrency(financeTotal)} planned`);
    expect(answer.answer).toContain(`${Math.round(total.utilization * 100)}% utilization`);
  });
});
