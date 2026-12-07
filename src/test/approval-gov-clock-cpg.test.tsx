/**
 * AGOV-001 on Meridian. The approval clock is shared, so no page moves it: Approval
 * governance only shows it, and the Platform Admin moves it from Administration after a
 * confirm. `moveClock` refuses every other role, whatever renders a control.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  APPROVAL_GOV_COLLECTIONS, CLOCK_REFUSAL, canMoveClock, clockIso, moveClock, type GovClock,
} from '@/data/enterprise/approvalGov';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { fmtStamp } from '@/lib/format';
import AdminPage from '@/pages/AdminPage';
import ApprovalGovernancePage from '@/pages/ApprovalGovernancePage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const people = routablePeople('cpg');
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const signInAs = (prefix: string): AppRole => {
  const person = byName(prefix);
  localStorage.setItem('marcomm-user', person.id);
  return person.role;
};
const NOT_MOVED = fmtStamp(clockIso([]));

describe('AGOV-001: the rule', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe('cpg');
  });

  it('lets only the Platform Admin move the clock, and only forward', () => {
    for (const role of ['Brand Manager', 'CMO', 'Executive', 'Content Manager', 'Legal/Compliance Reviewer'] as AppRole[]) {
      expect(canMoveClock(role), role).toBe(false);
      expect(moveClock(role, [{ offsetHours: 0 }], 24)).toEqual({ ok: false, reason: CLOCK_REFUSAL });
    }
    expect(moveClock('Platform Admin', [{ offsetHours: 4 }], 24)).toEqual({ ok: true, offsetHours: 28 });
    expect(moveClock('Platform Admin', [{ offsetHours: 4 }], -4).ok).toBe(false);
  });
});

describe('AGOV-001 on the pages', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(['Brand Manager, Home Care', 'Brand Manager, Beauty & Personal Care', 'Head of Brand', 'Chief Marketing Officer'])(
    'as %s, Approval governance has no Simulate button and the clock stays at Oct 31, 2026',
    async (who) => {
      const role = signInAs(who);
      mountPage(ApprovalGovernancePage, '/approval-governance', role);
      const clock = await screen.findByTestId('gov-clock');
      expect(clock).toHaveTextContent(`It reads ${NOT_MOVED} UTC`);
      expect(NOT_MOVED).toMatch(/^Oct 31, 2026/);
      expect(clock).toHaveTextContent(CLOCK_REFUSAL);
      expect(screen.queryByRole('button', { name: /Simulate/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Move the clock/ })).not.toBeInTheDocument();
      expect(storedRows<GovClock>(APPROVAL_GOV_COLLECTIONS.clock)).toEqual([]);
    },
  );

  it('as Marketing Technology Admin, Administration moves it only after the confirm', async () => {
    const role = signInAs('Marketing Technology Admin');
    mountPage(AdminPage, '/admin', role);
    const control = await screen.findByTestId('demo-clock-control');
    fireEvent.click(within(control).getByRole('button', { name: /Move the clock 24 hours/ }));
    const box = await screen.findByTestId('decision-confirm');
    expect(box).toHaveTextContent('Move the demo clock 24 hours for everyone?');
    expect(box).toHaveTextContent('Overdue approvals will escalate.');
    fireEvent.click(within(box).getByRole('button', { name: 'Cancel' }));
    expect(storedRows<GovClock>(APPROVAL_GOV_COLLECTIONS.clock)).toEqual([]);

    fireEvent.click(within(control).getByRole('button', { name: /Move the clock 24 hours/ }));
    fireEvent.click(within(await screen.findByTestId('decision-confirm')).getByRole('button', { name: 'Move' }));
    expect(await within(control).findByText('Simulated clock, 24 hours on')).toBeInTheDocument();
  });

  it('as a Brand Manager, Administration offers no clock control', async () => {
    const role = signInAs('Brand Manager, Home Care');
    mountPage(AdminPage, '/admin', role);
    expect(await screen.findByText('Platform administration is restricted')).toBeInTheDocument();
    expect(screen.queryByTestId('demo-clock-control')).not.toBeInTheDocument();
  });
});
