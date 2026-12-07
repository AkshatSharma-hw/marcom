/**
 * P1/P2 Calendar entries on Meridian: the status filter limits the grid and an activity
 * opens its record (CAL-001); month cells list what happens that day and running
 * activities are one bar per week (CAL-002); read-only event panel (CAL-003); trade
 * promotions (CAL-004); audience conflicts once each, in the reader's region (CAL-005);
 * employee sends on the calendar (CAL-007).
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { scopeDB, type AccessView } from '@/data/enterprise/accessView';
import { getPackDB } from '@/data/seed';
import { audienceConflicts } from '@/data/selectors/calendarSelectors';
import type { AppRole } from '@/data/types';
import { canSeeNav } from '@/lib/rbac';
import CalendarPage from '@/pages/CalendarPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const INTERNAL_COMMS = 'STK-009';

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mountAs = (role: AppRole, userId?: string) => {
  if (userId) localStorage.setItem('marcomm-user', userId);
  return mountPage(CalendarPage, '/calendar', role);
};
const chip = () => screen.getAllByText(/\d+ (activity|activities) · \d+ sends?/)[0];

describe('CAL-001: the status filter limits the grid, and an activity opens its record', () => {
  it('Planned empties the grid and the header reads 0 activities', () => {
    mountAs('CMO');
    const filters = within(screen.getByRole('radiogroup', { name: 'Filter activities by status' }));
    const planned = filters.getByRole('radio', { name: /Planned/ });
    expect(planned).toHaveTextContent(/0/);
    expect(chip().textContent).not.toMatch(/^0 activities/);
    fireEvent.click(planned);
    expect(chip()).toHaveTextContent(/^0 activities · 0 sends$/);
    expect(screen.getByTestId('calendar-filter-note')).toHaveTextContent('No planned activities in October 2026.');
    expect(screen.queryAllByRole('button', { name: /^Open activity / })).toHaveLength(0);
  });

  it('Completed in Week view leaves only completed activities in the grid', () => {
    mountAs('CMO');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Week' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    expect(screen.getByText(/^Week of /)).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Filter activities by status' })).getByRole('radio', { name: /Completed/ }),
    );
    const shown = screen.queryAllByRole('button', { name: /^Open activity / });
    for (const b of shown) {
      const name = b.getAttribute('aria-label')!.replace('Open activity ', '');
      const statuses = db.campaignActivities.filter((a) => a.name === name).map((a) => a.status);
      expect(statuses, name).toContain('Completed');
    }
    expect(screen.queryByRole('button', { name: 'Open activity Multi-buy season social' })).toBeNull();
  });

  it('clicking an activity opens a panel with campaign, channel, owner, dates, status and linked sends', () => {
    mountAs('CMO');
    fireEvent.click(screen.getAllByRole('button', { name: 'Open activity Multi-buy season social' })[0]);
    const panel = within(screen.getByTestId('activity-panel'));
    expect(panel.getByText('Multi-buy season social')).toBeInTheDocument();
    expect(panel.getByRole('link', { name: 'Sparkle Dish Multi-buy Season — India' })).toHaveAttribute('href', '/campaigns/CMP-001');
    for (const label of ['Campaign', 'Channel', 'Owner', 'Dates', 'Status']) {
      expect(panel.getByText(label)).toBeInTheDocument();
    }
    const owner = db.stakeholders.find((s) => s.id === db.campaignActivities.find((a) => a.id === 'ACT-003')!.ownerStakeholderId)!;
    expect(panel.getByText(owner.name)).toBeInTheDocument();
    expect(panel.getByText(/Linked sends \(\d+\)/)).toBeInTheDocument();
    expect(panel.getByText('Multi-buy season: festive social')).toBeInTheDocument();
  });
});

describe('CAL-002: month cells show what happens that day; running activities are one bar per week', () => {
  it('no day repeats a running activity, and each running activity is one bar per week it spans', () => {
    mountAs('CMO');
    const october = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
    for (const day of october) {
      const cell = within(screen.getByTestId(`day-${day}`));
      expect(cell.queryByRole('button', { name: 'Open activity Multi-buy season social' }), day).toBeNull();
    }
    /* Multi-buy season social runs Aug 1 to Nov 15: one bar in each of October's five weeks (Sep 28 to Nov 1). */
    const weeks = screen.getAllByTestId(/^week-/);
    expect(weeks).toHaveLength(5);
    for (const week of weeks) {
      expect(within(week).getAllByRole('button', { name: 'Open activity Multi-buy season social' })).toHaveLength(1);
    }
    /* A send sits on its own day only: COM-001 goes out on Oct 31. */
    expect(within(screen.getByTestId('day-2026-10-31')).getByText('Multi-buy season: festive social')).toBeInTheDocument();
    expect(within(screen.getByTestId('day-2026-10-30')).queryByText('Multi-buy season: festive social')).toBeNull();
  });
});

describe('CAL-003 (already): a read-only event panel for roles without Events', () => {
  it('as Store Manager, Silk Hair sampling days opens a panel, not a restricted page', () => {
    expect(canSeeNav('Store Manager', 'events')).toBe(false);
    mountAs('Store Manager');
    fireEvent.click(screen.getByRole('button', { name: 'Open event Silk Hair sampling days' }));
    const panel = within(screen.getByTestId('event-panel'));
    expect(panel.getByText('Bazaar Square stores, Mumbai and Pune')).toBeInTheDocument();
    expect(panel.getByText('Owner')).toBeInTheDocument();
    expect(screen.queryByText('This area is restricted')).toBeNull();
  });
});

describe('CAL-004 (already): trade promotions by retailer and week', () => {
  it('as Store Marketing Manager, October lists the festive promotion with its retailer', () => {
    mountAs('Store Marketing Manager');
    const card = within(screen.getByTestId('trade-promotions'));
    expect(card.getByText('Sparkle Dish Multi-buy festive at Bazaar Square, Oct 1-24')).toBeInTheDocument();
  });
});

describe('CAL-005 (already): audience conflicts list each activity once, in the reader\'s region', () => {
  it('an India reader sees distinct items and India audiences only', () => {
    const india = scopeDB(
      db,
      {
        role: 'Regional Marketing Lead', userId: 'STK-G03', restricted: true, brandIds: null,
        businessUnitIds: null, regionIds: ['REG-IN'], productIds: null, removed: false,
      } as AccessView,
      PACK,
    );
    const conflicts = audienceConflicts(india, {}, '2026-10-01', '2026-10-31');
    const held = new Set(india.audiences.map((a) => a.id));
    for (const c of conflicts) {
      expect(held.has(c.audienceId)).toBe(true);
      const ids = c.items.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('CAL-007: employee sends appear on the calendar', () => {
  it('COM-029 is an employee send on Nov 1 on the Hearth Tea brand', () => {
    const note = db.communications.find((c) => c.id === 'COM-029')!;
    expect(note.commsType).toBe('internal');
    expect(note.scheduledAt?.slice(0, 10)).toBe('2026-11-01');
  });

  it('as Internal Communications Manager, Internal shows COM-029 on Nov 1 with the same-brand external sends', () => {
    mountAs('Internal Comms Manager', INTERNAL_COMMS);
    const sends = within(screen.getByRole('radiogroup', { name: 'Filter sends' }));
    fireEvent.click(sends.getByRole('radio', { name: /Internal/ }));
    const nov1 = within(screen.getByTestId('day-2026-11-01'));
    expect(nov1.getByText('Employee note: Hearth Tea label questions')).toBeInTheDocument();
    const card = within(screen.getByTestId('internal-sends'));
    expect(card.getByText('Employee note: Hearth Tea label questions')).toBeInTheDocument();
    expect(card.getByText(/COM-029 · Nov 1, 2026/)).toBeInTheDocument();
    expect(card.getByText(/Same brand, external: .*Hearth Tea statement on label questions \(Oct 27\)/)).toBeInTheDocument();
    /* Activities leave the grid; the header counts sends only. */
    expect(screen.queryAllByRole('button', { name: /^Open activity / })).toHaveLength(0);
    expect(screen.getByTestId('calendar-filter-note')).toHaveTextContent(/Showing employee sends/);
  });
});
