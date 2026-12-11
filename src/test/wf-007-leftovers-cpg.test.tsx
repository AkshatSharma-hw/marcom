/**
 * WF-007 leftovers on Meridian: the Calendar's trade promotions layer (CAL-004) and its
 * read-only event panel (CAL-003), the close-out review link (EXEC-010), distributor feeds
 * for the Distributor Account Lead (CONN-004), retail tiles with unit and scope (CONN-007),
 * the Commerce orders feed owned by the Marketing Technology Admin (INTEG-002), the trade
 * listing KPI (PERF-005), regional and trade roles raising requests (PLAN-007), and a
 * reason on Reject in Planning > Intake.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { getCustomerDataSeed } from '@/data/enterprise/customerData';
import { distributorFeedsFor } from '@/data/enterprise/distributorFeeds';
import { planningRights, type PlanRequest } from '@/data/enterprise/planning';
import { feedOwnerNotice } from '@/data/enterprise/retailHandoffs';
import { tradePromotionEntries, tradePromotionLabel } from '@/data/enterprise/tradeCalendar';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import { canSeeNav } from '@/lib/rbac';
import CalendarPage from '@/pages/CalendarPage';
import ConnectorsPage from '@/pages/ConnectorsPage';
import ExecutionPage from '@/pages/ExecutionPage';
import LearningPage from '@/pages/LearningPage';
import PerformancePage from '@/pages/PerformancePage';
import PlanningPage from '@/pages/PlanningPage';
import { installPageStubs, mountPage, storeRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const personOf = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} in ${PACK}`);
  return found;
};

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('INTEG-002: the Commerce orders feed belongs to the Marketing Technology Admin', () => {
  const feed = getCustomerDataSeed(PACK).connectors.find((c) => c.name === 'Commerce orders')!;
  const owner = people.find((p) => p.id === feed.ownerStakeholderId);

  it('is owned by the Marketing Technology Admin, so "Notify connector owner" reaches them', () => {
    expect(owner?.name).toBe('Marketing Technology Admin, Meridian');
    const field = personOf('Field and Store Team');
    const notice = feedOwnerNotice(feed, field, [], DEMO_NOW_ISO);
    expect(notice.recipientStakeholderId).toBe(owner!.id);
    expect(notice.message).toBe('Commerce orders feed failed (authentication expired on the storefront API); Field and Store Team is waiting on it.');
  });
});

describe('PERF-005: the trade listing KPI', () => {
  it('as Trade Marketer, /performance shows the renamed KPI with a value and its owner', async () => {
    mountPage(PerformancePage, '/performance', 'Trade Marketer');
    const name = await screen.findByRole('button', { name: 'New listings secured (% of target SKUs listed)' }, { timeout: 5000 });
    const row = name.closest('tr') as HTMLElement;
    expect(within(row).getByText('Trade Marketing Manager, India')).toBeInTheDocument();
    expect(within(row).queryByText('No data yet')).toBeNull();
    expect(within(row).getAllByText(/^\d+(\.\d)?%$/).length).toBeGreaterThan(0);
    expect(row).toHaveTextContent('Trade Marketing Manager, India40.0%37.2%');
    expect(screen.queryByText('Trade listing win rate')).toBeNull();
  });

  it('carries weekly results for the India trade brands', () => {
    const rows = getPackDB(PACK).metricResults.filter((r) => r.kpiId === 'KPI-007');
    expect(new Set(rows.map((r) => r.dimensions.brandId)).size).toBe(3);
    const india = 'REG-IN';
    expect(rows.every((r) => r.dimensions.regionId === india)).toBe(true);
    expect(rows).toHaveLength(30);
  });
});

describe('Planning > Intake: Reject needs a reason (DecisionConfirm)', () => {
  it('as CMO, Reject is refused without a reason and kept with one', () => {
    const seed = getEnterpriseDB(PACK).intakeRequests as PlanRequest[];
    const submitted: PlanRequest = { ...seed[0], id: 'REQ-021', name: 'Decline-me promo', status: 'Submitted', locked: false, requesterStakeholderId: personOf('Brand Manager').id, leadReview: undefined };
    storeRows('intakeRequests', [submitted, ...seed]);
    mountPage(PlanningPage, '/planning?tab=intake', 'CMO');
    const row = screen.getByRole('button', { name: 'Decline-me promo' }).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Reject' }));
    const dialog = within(screen.getByTestId('decision-confirm'));
    fireEvent.click(dialog.getByRole('button', { name: 'Reject' }));
    expect(dialog.getByText(/Give a reason/)).toBeInTheDocument();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Not in this year’s trade plan.' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Reject' }));
    expect(within(screen.getByRole('button', { name: 'Decline-me promo' }).closest('tr') as HTMLElement).getByText('Rejected: Not in this year’s trade plan.')).toBeInTheDocument();
  });
});

describe('PLAN-007: regional and trade roles raise requests', () => {
  it('gives the Regional Marketing Lead and the Trade Marketer "New request"', () => {
    for (const role of ['Regional Marketing Lead', 'Trade Marketer'] as const) {
      expect(planningRights(role)).toMatchObject({ canCreate: true, canSubmit: true, canApprovePlan: false });
      mountPage(PlanningPage, '/planning?tab=intake', role);
      expect(screen.getAllByRole('button', { name: /New request/ }).length).toBeGreaterThan(0);
      cleanup();
    }
  });
});

describe('CAL-004: trade promotions on the Calendar by retailer and week', () => {
  const festive = tradePromotionEntries(PACK).find((p) => p.id === 'PR-IN-2026-023')!;

  it('reads the trade accounts\' promotions with their retailer, brand and region', () => {
    expect(tradePromotionLabel(festive, 'Sparkle Dish')).toBe('Sparkle Dish Multi-buy festive at Bazaar Square, Oct 1-24');
  });

  it('as Store Marketing Manager, October shows the promotion with the week it starts', () => {
    expect(canSeeNav('Store Marketing Manager', 'calendar')).toBe(true);
    mountPage(CalendarPage, '/calendar', 'Store Marketing Manager');
    const card = within(screen.getByTestId('trade-promotions'));
    expect(card.getByText('Sparkle Dish Multi-buy festive at Bazaar Square, Oct 1-24')).toBeInTheDocument();
    expect(card.getByText('Sep 28')).toBeInTheDocument();
  });

  it('as CMO both October promotions show; filtering by retailer keeps one', () => {
    mountPage(CalendarPage, '/calendar', 'CMO');
    const card = within(screen.getByTestId('trade-promotions'));
    expect(card.getByText(/Price-off 10% at ValuePoint Discount/)).toBeInTheDocument();
    fireEvent.click(card.getByRole('radio', { name: /Bazaar Square/ }));
    expect(card.queryByText(/Price-off 10% at ValuePoint Discount/)).toBeNull();
  });
});

describe('CAL-003: a read-only event panel for roles without Events', () => {
  it('as Store Manager, Silk Hair sampling days opens a panel with dates, venue, campaign and owner', () => {
    expect(canSeeNav('Store Manager', 'events')).toBe(false);
    mountPage(CalendarPage, '/calendar', 'Store Manager');
    const open = screen.getByRole('button', { name: 'Open event Silk Hair sampling days' });
    expect(screen.queryByRole('link', { name: 'Open event Silk Hair sampling days' })).toBeNull();
    fireEvent.click(open);
    const panel = within(screen.getByTestId('event-panel'));
    expect(panel.getByText('Silk Hair sampling days')).toBeInTheDocument();
    expect(panel.getByText('Bazaar Square stores, Mumbai and Pune')).toBeInTheDocument();
    /* EVT-004: the Trade Events Manager owns the trade events. */
    expect(panel.getByText('Trade Events Manager, Meridian')).toBeInTheDocument();
    expect(panel.getByText('Dates')).toBeInTheDocument();
    expect(panel.getByText('Campaign')).toBeInTheDocument();
    expect(screen.queryByText('This area is restricted')).toBeNull();
  });

  it('a role with Events keeps the link', () => {
    mountPage(CalendarPage, '/calendar', 'CMO');
    expect(screen.getByRole('link', { name: 'Open event Silk Hair sampling days' })).toHaveAttribute('href', '/events/EVT-005');
  });
});

describe('EXEC-010: the close-out review link opens the form, or names the owner', () => {
  it('as Campaign Manager the review form opens with CMP-001 filled', () => {
    mountPage(LearningPage, '/learning?tab=reviews&campaign=CMP-001', 'Campaign Manager');
    const campaign = getPackDB(PACK).campaigns.find((c) => c.id === 'CMP-001')!;
    expect(screen.getByDisplayValue(`${campaign.name} post-launch review`)).toBeInTheDocument();
  });

  it('as Store Manager the close-out names the owner and offers Remind owner', () => {
    mountPage(ExecutionPage, '/execution?tab=closeout', 'Store Manager');
    const lines = screen.getAllByTestId('review-owner-line');
    expect(lines[0]).toHaveTextContent(/Post-launch review: not filed \(.+\)/);
    expect(within(lines[0]).getByRole('button', { name: 'Remind owner' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open the review form' })).toBeNull();
  });
});

describe('CONN-004: the Distributor Account Lead sees distributor feeds only', () => {
  const lead = personOf('Distributor Account Lead');

  it('lists the distributor\'s sell-in, secondary sales and scheme claims', () => {
    expect(distributorFeedsFor(lead, PACK).map((f) => [f.name, f.status])).toEqual([
      ['Sell-in orders', 'Receiving'], ['Secondary sales', 'Not connected'], ['Scheme claims', 'Proposed'],
    ]);
  });

  it('on Connector setup, shows the distributor feeds and no media connectors', () => {
    mountPage(ConnectorsPage, '/connectors?tab=setup', 'Distributor Account Lead');
    const card = within(screen.getByTestId('distributor-feeds'));
    expect(card.getByText('Distributor feeds: Shree Ganesh Distributors')).toBeInTheDocument();
    expect(card.getAllByTestId('distributor-feed-row')).toHaveLength(3);
    expect(screen.queryByText('Retail media')).toBeNull();
  });
});

describe('CONN-007: retail tiles carry their unit and scope', () => {
  const tile = (name: string) => screen.getAllByTestId('governed-tile').find((t) => t.textContent?.includes(name)) as HTMLElement;

  it('as Trade Marketing Specialist each tile says what it counts and whose scope', () => {
    mountPage(ConnectorsPage, '/connectors?tab=retail', 'Trade Marketing Specialist');
    for (const name of ['Matched retailer sales', 'Unmatched retailer sales', 'Received retailer sales']) {
      expect(tile(name)).toHaveTextContent('sales (a count, not money)');
      expect(tile(name)).toHaveTextContent('Your scope:');
    }
    expect(screen.queryByTestId('retailer-sales')).toBeNull();
  });

  it('the VP of Retail sees sales by retailer and week', () => {
    mountPage(ConnectorsPage, '/connectors?tab=retail', 'VP of Retail');
    const card = within(screen.getByTestId('retailer-sales'));
    expect(card.getByText('Retailer sales')).toBeInTheDocument();
    expect(card.getAllByRole('row').length).toBeGreaterThan(1);
  });
});
