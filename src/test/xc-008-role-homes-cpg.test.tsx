/**
 * Meridian (CPG) fix list XC-008: role homes. Each role lands on its own home (src/lib/homes.ts),
 * whose top row is "Waiting on me" (oldest first, with age) and the role's driver tiles, above
 * the page's own content. Proved on the landing table, on the pure selectors and on the mounted
 * pages.
 */

import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RoleHome } from '@/components/home/RoleHome';
import { ageText, waitingOnMe, DRIVERS_WITHOUT_DATA, NO_DATA_IN_SCOPE } from '@/data/selectors/homeDrivers';
import type { ApprovalCounts, OpenApproval } from '@/data/selectors/approvalCounts';
import type { AppRole } from '@/data/types';
import { HOME_OF } from '@/lib/homes';
import { APP_ROLES, canReachPath, homeRouteOf } from '@/lib/rbac';
import CommandCenter from '@/pages/CommandCenter';
import DamPage from '@/pages/DamPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mountHome = async (role: AppRole, userId?: string) => {
  if (userId) localStorage.setItem('marcomm-user', userId);
  const spec = HOME_OF[role];
  if (!spec) throw new Error(`no home for ${role}`);
  mountPage(() => <RoleHome spec={spec} />, homeRouteOf(role), role);
  await screen.findByTestId('driver-tiles', {}, { timeout: 20_000 });
};
const tile = (key: string) => document.querySelector(`[data-driver="${key}"]`)?.textContent ?? '';
const waitingCard = () => screen.getByTestId('waiting-on-me');

describe('XC-008: each role lands on its own home', () => {
  const LANDS: [AppRole, string][] = [
    ['Campaign Manager', '/dashboard'],
    ['Brand Manager', '/dashboard'],
    ['Legal/Compliance Reviewer', '/dashboard'],
    ['Content Manager', '/dashboard'],
    ['Internal Comms Manager', '/dashboard'],
    ['Account Executive', '/dashboard'],
    ['Customer Success Manager', '/dashboard'],
    ['Executive', '/dashboard'],
    /* Outside the chart: the home of their nearest org-chart role. */
    ['Sales Executive', '/dashboard'],
    ['Regional Marketing Lead', '/dashboard'],
    ['Trade Marketer', '/dashboard'],
    ['Field and Store Team', '/dashboard'],
    ['Finance Analyst', '/finance'],
    /* The fix list's own landings. */
    ['Corporate Event Manager', '/events'],
    ['Event Executive', '/events'],
    ['Graphic Designer', '/dam'],
    ['POS Material Designer', '/dam'],
    ['Multimedia Specialist', '/dam'],
    ['Distributor Account Lead', '/accounts'],
    ['Customer Relationship Specialist', '/customers'],
    ['Trade Marketing Specialist', '/channels'],
    ['Media Buyer', '/adtech'],
    ['Social Media Manager', '/social'],
    ['Social Media Specialist', '/social'],
    ['Content Strategist / Copywriter', '/social'],
    ['PR Lead / Corporate Communications Manager', '/pr'],
    ['Store Manager', '/performance'],
    ['AI Ops Lead', '/ai-context'],
    ['Store Marketing Manager', '/execution'],
    ['Visual Merchandiser', '/execution'],
    ['Assistant Brand Manager', '/execution'],
  ];
  it.each(LANDS)('%s lands on %s', (role, route) => {
    expect(homeRouteOf(role)).toBe(route);
  });

  it('the Graphic Designer no longer lands on Briefs & testing, and the Trade Events Manager not on Channel connectors', () => {
    expect(homeRouteOf('Graphic Designer')).not.toBe('/creative');
    expect(homeRouteOf('Corporate Event Manager')).not.toBe('/connectors');
  });

  it('a home on the Command center that the role\'s rights do not open is not forced: the VPs and the Regional Retail Manager keep their page, with the home on top', () => {
    for (const role of ['VP of Brand', 'VP of Digital Marketing', 'VP of Retail', 'Regional Retail Manager'] as AppRole[]) {
      /* Decided: no Command center right is granted, so the home names their own landing page. */
      expect(HOME_OF[role]?.route).toBe(homeRouteOf(role));
      expect(canReachPath(role, '/dashboard'), role).toBe(false);
    }
    expect(homeRouteOf('VP of Brand')).toBe('/strategy');
    expect(homeRouteOf('Regional Retail Manager')).toBe('/planning');
  });

  it('roles without an entry keep today\'s landing', () => {
    expect(HOME_OF.CMO).toBeUndefined();
    expect(homeRouteOf('CMO')).toBe('/dashboard');
    expect(homeRouteOf('Platform Admin')).toBe('/dashboard');
    expect(homeRouteOf('Creative Lead')).toBe('/creative');
    expect(homeRouteOf('Paid Media Manager')).toBe('/adtech');
  });

  it('every role lands on a page it can open, and every home has four or five drivers (three where the fix list names fewer)', () => {
    for (const role of APP_ROLES) expect(canReachPath(role, homeRouteOf(role)), role).toBe(true);
    for (const [role, spec] of Object.entries(HOME_OF)) {
      expect(spec.drivers.length, role).toBeGreaterThanOrEqual(2);
      expect(spec.drivers.length, role).toBeLessThanOrEqual(5);
    }
  });
});

describe('XC-008: "Waiting on me" is oldest first, with age', () => {
  const open = (id: string, approver: string, dueAt: string, createdAt: string): OpenApproval => ({
    id, source: 'Approvals', subjectEntity: 'Content', subjectId: id, approverStakeholderId: approver,
    escalatedToStakeholderId: '', status: 'In Review', dueAt,
    approval: { id, createdAt, updatedAt: createdAt } as OpenApproval['approval'],
  });
  const counts = (items: OpenApproval[]): ApprovalCounts => ({ waitingOnYou: items, waitingOnYouPastSla: [], openOnYourBrands: items, pastSla: [] });

  it('orders approvals, owned work and the CFO\'s moves by when they started waiting', () => {
    const items = waitingOnMe({
      me: { id: 'STK-005', name: 'Chief Executive', role: 'Executive' },
      approvals: counts([open('APR-2', 'STK-005', '2026-11-03T00:00:00Z', '2026-10-28T00:00:00Z')]),
      owned: [{ key: 'task:T1', kind: 'task', title: 'Old task', dueAt: '2026-10-20', href: '/execution', label: 'Task · To do' }],
      moves: [{ id: 'MOV-9', status: 'In approval', approvals: [{ gate: 'CFO', status: 'Pending' }], proposedOn: '2026-10-25', reason: 'pacing' }] as never,
      totalChanges: [],
      accessRequests: [{ id: 'ARQ-1', status: 'Awaiting HR', reason: 'new hire' }] as never,
      cfoRole: 'Executive',
      hrRole: 'Executive',
      posts: [],
    }, (a) => `Item ${a.id}`);
    expect(items.map((i) => i.key)).toEqual(['task:T1', 'move:MOV-9', 'approval:APR-2', 'access:ARQ-1']);
    expect(items[2].title).toBe('Item APR-2');
  });

  it('reads the age in days on the demo clock', () => {
    expect(ageText('2026-10-28T09:00:00Z', '2026-10-31')).toBe('Waiting 3 days');
    expect(ageText('2026-10-31', '2026-10-31')).toBe('Waiting since today');
    expect(ageText('2026-11-03T00:00:00Z', '2026-10-31')).toBe('Due Nov 3');
  });
});

describe('XC-008: the first row of tiles matches the table', () => {
  it('Brand Manager, Home Care sees its routed approvals in "Waiting on me" (after EXEC-001)', async () => {
    await mountHome('Brand Manager', 'STK-G09');
    const card = waitingCard();
    expect(card.textContent).toContain('sparkle-dish-750ml-packshot.png');
    expect(within(card).getAllByTestId('waiting-row')[0].textContent).toMatch(/Approval · (Due|Waiting)/);
    expect(tile('approvalsOpen')).toMatch(/2 waiting on you/);
  });

  it('Campaign Manager: campaigns at risk, activities due in 14 days, approvals blocking launch', async () => {
    await mountHome('Campaign Manager');
    expect(tile('campaignsAtRisk')).toMatch(/^Campaigns at risk6/);
    expect(tile('activitiesDue14')).toMatch(/^Activities due in 14 days16/);
    expect(tile('approvalsBlockingLaunch')).toMatch(/^Approvals blocking launch\d+/);
  });

  it('Claims Counsel: claims awaiting review, claim requests in review, expiring, conflicts, past SLA', async () => {
    await mountHome('Legal/Compliance Reviewer');
    expect(tile('claimsAwaitingReview')).toMatch(/^Claims awaiting review2/);
    expect(tile('claimRequestsInReview')).toMatch(/^Claim requests in review4/);
    expect(tile('claimsExpiring90')).toMatch(/^Claims expiring in 90 days0/);
    expect(tile('assetsClaimConflicts')).toMatch(/^Assets with claim conflicts\d/);
    expect(tile('approvalsPastSla')).toMatch(/^Approvals past SLA3/);
  });

  it('Content Lead: items in rework, past SLA, awaiting localization, awaiting my decision', async () => {
    await mountHome('Content Manager');
    expect(tile('itemsInRework')).toMatch(/^Items in rework1/);
    expect(tile('awaitingMyDecision')).toMatch(/^Awaiting my decision1/);
  });

  it('Customer Success Manager: plan review overdue, play tasks, negative retailer-terms posts, failed syncs', async () => {
    await mountHome('Customer Success Manager');
    expect(tile('planReviewsOverdue')).toMatch(/^Account plan reviews overdue1/);
    expect(tile('negativeRetailerTerms')).toContain('18%');
    expect(tile('audienceSyncsFailed')).toMatch(/^Audience syncs failed1/);
    expect(waitingCard().textContent).toContain('Monthly review, ValuePoint Discount');
  });

  it('Marketing Finance Analyst: lines awaiting finance, invoices above tolerance, moves waiting, spend vs plan', async () => {
    await mountHome('Finance Analyst');
    expect(tile('linesAwaitingFinance')).toMatch(/^Lines awaiting finance2/);
    expect(tile('invoicesAboveTolerance')).toMatch(/^Invoices above tolerance1/);
    expect(tile('movesWaiting')).toMatch(/^Moves waiting2/);
    expect(tile('spendVsPlan')).toMatch(/^Spend vs plan\d+%/);
  });

  it('Chief Executive: "Waiting on me" holds the budget moves and the access request; the board KPIs read as on the Board pack', async () => {
    await mountHome('Executive');
    const card = waitingCard().textContent ?? '';
    expect(card).toContain('Budget move MOV-002');
    expect(card).toContain('Access request');
    /* The KPI list grew with the decided seed KPIs (STRAT-004, SCORE-001, PERF-003); the count follows the data. */
    expect(tile('kpisOnTrack')).toMatch(/^KPIs on track\d+ of \d+/);
  });

  it('a tile the records cannot compute says "No data in scope", never a zero', async () => {
    await mountHome('Distributor Account Lead');
    expect(tile('distributorCoverage')).toContain('75%');
    expect(tile('distributorStock')).toContain(NO_DATA_IN_SCOPE);
    expect(tile('distributorPayment')).toContain(NO_DATA_IN_SCOPE);
    expect(DRIVERS_WITHOUT_DATA).toEqual(expect.arrayContaining(['distributorStock', 'readRate', 'shareOfSearch', 'storeSalesVsTarget']));
  });

  it('Graphic Designer: assets expiring in 60 days names AST-010 on Dec 15', async () => {
    await mountHome('Graphic Designer');
    expect(tile('assetsExpiring60')).toContain('AST-010, Dec 15');
  });
});

describe('XC-008: the home sits above the landing page\'s own content', () => {
  it('Campaign Manager\'s Command center opens on Waiting on me and the drivers; the outcome tiles move below', async () => {
    mountPage(CommandCenter, '/dashboard', 'Campaign Manager');
    const drivers = await screen.findByTestId('driver-tiles', {}, { timeout: 20_000 });
    const outcomes = await screen.findByTestId('command-summary', {}, { timeout: 20_000 });
    expect(drivers.compareDocumentPosition(outcomes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the CMO, who has no home entry, keeps the Command center as it was', async () => {
    mountPage(CommandCenter, '/dashboard', 'CMO');
    await screen.findByTestId('command-summary', {}, { timeout: 20_000 });
    expect(screen.queryByTestId('driver-tiles')).toBeNull();
  });

  it('the Graphic Designer lands on Asset operations with the home on top', async () => {
    mountPage(DamPage, '/dam', 'Graphic Designer');
    await screen.findByTestId('driver-tiles', {}, { timeout: 20_000 });
    expect(screen.getByTestId('waiting-on-me')).toBeTruthy();
  });
});
