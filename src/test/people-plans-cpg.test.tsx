/**
 * PEOPLE-002 on Meridian. A development plan is changed only by the person's line
 * manager: the page knows who is signed in, not just their role, so a brand's Brand
 * Manager is not mistaken for the Head of Brand. Taking a plan back out of HR approval
 * asks for a reason, and the line manager and HR are told.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationPopover } from '@/components/marcomm/NotificationPopover';
import { routablePeople } from '@/data/enterprise/access';
import {
  HR_PARTNER_ROLE, PEOPLE_COLLECTIONS, PLAN_EDIT_REFUSED, PLAN_SHARE_REFUSED, canSharePlan, draftFromPlan, getPeopleSeed,
  savePlan, sharePlanBlock, submitPlanBlock,
  type DevelopmentPlan,
} from '@/data/enterprise/people';
import type { Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import PeoplePage from '@/pages/PeoplePage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const people = routablePeople(PACK);
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} in ${PACK}`);
  return found;
};

const headOfBrand = byName('Head of Brand');
const bpcManager = byName('Brand Manager, Beauty & Personal Care');
const chiefExecutive = byName('Chief Executive');

const seed = getPeopleSeed(PACK);
const personNamed = (name: string) => {
  const found = seed.people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} in ${PACK}`);
  return found;
};
const analyst = personNamed('Silk Hair Data Analyst');
const planOf = (personId: string) => seed.plans.find((p) => p.personId === personId) as DevelopmentPlan;
const analystPlan = planOf(analyst.id);
const silkHairPlans = seed.plans.filter((p) => /^Silk Hair /.test(seed.people.find((x) => x.id === p.personId)?.name ?? ''));

describe('PEOPLE-002: the rules', () => {
  it('runs on Meridian, where the Head of Brand manages the Silk Hair team', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(seed.lineManagers[analyst.id]).toBe(headOfBrand.id);
    expect(analystPlan.status).toBe('In approval');
    expect(silkHairPlans.length).toBeGreaterThan(1);
  });

  it('keeps edit, share and send to HR with the line manager, and share with HR too', () => {
    const asBpc = { role: 'Brand Manager' as const, personId: null };
    const asHead = { role: 'Brand Manager' as const, personId: headOfBrand.id };
    const asHr = { role: HR_PARTNER_ROLE, personId: chiefExecutive.id };
    expect(canSharePlan(asBpc, analystPlan, seed.lineManagers)).toBe(false);
    expect(canSharePlan(asHead, analystPlan, seed.lineManagers)).toBe(true);
    expect(canSharePlan(asHr, analystPlan, seed.lineManagers)).toBe(true);
    const hr = seed.people.find((p) => p.id === chiefExecutive.id);
    expect(sharePlanBlock(asBpc, analystPlan, hr, seed.lineManagers)).toBe(PLAN_SHARE_REFUSED);
    expect(sharePlanBlock(asHead, analystPlan, hr, seed.lineManagers)).toBeNull();
    expect(submitPlanBlock(asBpc, { ...analystPlan, status: 'Draft' }, seed.lineManagers)).toBe(PLAN_EDIT_REFUSED);
    expect(submitPlanBlock(asHead, { ...analystPlan, status: 'Draft' }, seed.lineManagers)).toBeNull();
    expect(savePlan({ plan: analystPlan, draft: draftFromPlan(analystPlan), viewer: asBpc, lineManagers: seed.lineManagers, people: seed.people, reason: 'A good long reason' }))
      .toEqual({ ok: false, reason: PLAN_EDIT_REFUSED });
  });

  it('needs a reason to take a plan out of HR approval, and tells HR; a draft saves quietly', () => {
    const asHead = { role: 'Brand Manager' as const, personId: headOfBrand.id };
    const input = { plan: analystPlan, draft: draftFromPlan(analystPlan), viewer: asHead, lineManagers: seed.lineManagers, people: seed.people, at: '2026-10-31T23:59:59Z' };
    expect(savePlan(input)).toMatchObject({ ok: false, reason: expect.stringMatching(/Give a reason/) });
    const saved = savePlan({ ...input, reason: 'Goals moved to the new launch' });
    expect(saved.ok).toBe(true);
    if (saved.ok === false) return;
    expect(saved.patch).toMatchObject({ status: 'Draft', approvedById: null, lastReturn: { reason: 'Goals moved to the new launch', byId: headOfBrand.id } });
    // The line manager is the one saving, so only HR is told.
    expect(saved.notifications.map((n) => n.recipientStakeholderId)).toEqual([chiefExecutive.id]);
    expect(saved.notifications[0].message).toBe(
      `${headOfBrand.name} edited ${analyst.name}'s development plan on Oct 31, 2026; it is back in draft and needs HR approval again: Goals moved to the new launch.`,
    );
    const draft = savePlan({ ...input, plan: { ...analystPlan, status: 'Draft' } });
    expect(draft).toMatchObject({ ok: true, notifications: [] });
  });
});

describe('PEOPLE-002 on /people', () => {
  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const signIn = (personId: string) => localStorage.setItem('marcomm-user', personId);
  const rowFor = (id: string) => document.querySelector(`[data-testid="people-plans-row"][data-row-id="${id}"]`) as HTMLElement | null;

  it('as Brand Manager, Beauty & Personal Care, shows no Edit, Share or Send to HR', () => {
    signIn(bpcManager.id);
    mountPage(PeoplePage, '/people?tab=development', 'Brand Manager');
    expect(screen.queryAllByRole('button', { name: /^(Edit|Share|Send to HR): / })).toEqual([]);
    for (const plan of silkHairPlans) expect(rowFor(plan.id)).toBeNull();
  });

  it('as Head of Brand, Edit on an In approval plan asks for a reason, and the Chief Executive\'s bell shows the line', async () => {
    signIn(headOfBrand.id);
    mountPage(PeoplePage, '/people?tab=development', 'Brand Manager');
    const row = rowFor(analystPlan.id) as HTMLElement;
    expect(within(row).getByRole('button', { name: `Share: ${analyst.name}` })).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: `Edit: ${analyst.name}` }));
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));

    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Return ${analyst.name}'s plan to draft?`);
    expect(confirm).toHaveTextContent('HR must approve it again.');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
    expect(within(confirm).getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<DevelopmentPlan>(PEOPLE_COLLECTIONS.plans).find((p) => p.id === analystPlan.id)?.status ?? 'In approval').toBe('In approval');

    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Goals moved to the new launch' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Return' }));
    await waitFor(() => expect(storedRows<DevelopmentPlan>(PEOPLE_COLLECTIONS.plans).find((p) => p.id === analystPlan.id)?.status).toBe('Draft'));

    const line = `${headOfBrand.name} edited ${analyst.name}'s development plan on Oct 31, 2026; it is back in draft and needs HR approval again: Goals moved to the new launch.`;
    expect(storedRows<Notification>('notifications').filter((n) => n.message === line).map((n) => n.recipientStakeholderId)).toEqual([chiefExecutive.id]);
    cleanup();

    signIn(chiefExecutive.id);
    mountPage(() => null, '/', 'Executive', <NotificationPopover />);
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));
    expect(await screen.findByText(line)).toBeInTheDocument();
  });
});
