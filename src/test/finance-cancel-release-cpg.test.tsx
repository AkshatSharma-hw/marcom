/**
 * FIN-010 on Meridian. A cancelled campaign's approved line offers its unspent budget back
 * to the pool: "Campaign cancelled — release pending" until finance decides, the finance
 * analyst told at the moment of cancelling, and the pool holding the money once released.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  FINANCE_COLLECTIONS, RELEASED_LABEL, RELEASE_PENDING_LABEL, cancelledRelease, cancelledReleaseNotices, fmtAmount,
  getFinanceSeed, lineAvailable, lineBudget, liveLines, releaseCancelledLine,
  type BudgetLine, type SpentSources,
} from '@/data/enterprise/finance';
import { getPlanningSeed } from '@/data/enterprise/planning';
import { POOL_COLLECTION, getProgramsSeed, poolBalances, type PoolEntry, type PoolRelease } from '@/data/enterprise/programs';
import { getPackDB } from '@/data/seed';
import type { AppRole, Campaign, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import CampaignDetail from '@/pages/CampaignDetail';
import FinancePage from '@/pages/FinancePage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getFinanceSeed(PACK);
const planning = getPlanningSeed(PACK);
const lines = liveLines(seed.lines, planning.planLines);
const sources: SpentSources = { planLines: planning.planLines, commitments: planning.commitments, reserveSpends: seed.reserveSpends };
const pool = getProgramsSeed(PACK).pool;
const people = routablePeople(PACK);
const analyst = people.find((p) => p.role === 'Finance Analyst');

const pilot = db.campaigns.find((c) => c.name === 'Sparkle Dish Refill Pouch Pilot — UK') as Campaign;
const pilotLine = lines.find((l) => l.campaignId === pilot.id) as BudgetLine;
/* A live campaign with an approved line that still has money to give, to cancel on screen. */
const open = lines
  .filter((l) => l.status === 'Approved' && l.campaignId && lineAvailable(l, seed.moves, sources) > 0)
  .map((line) => ({ line, campaign: db.campaigns.find((c) => c.id === line.campaignId) as Campaign }))
  .find(({ campaign, line }) => ['Live', 'Approved', 'Paused'].includes(campaign.status) && lines.filter((l) => l.campaignId === campaign.id).length === 1 && line.brandId === campaign.brandId) as {
  line: BudgetLine;
  campaign: Campaign;
};

const lineRow = (id: string) =>
  screen.getAllByTestId('finance-lines-row').find((r) => r.getAttribute('data-row-id') === id) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FIN-010: a cancelled campaign releases its approved budget', () => {
  it('reads the cancelled pilot as pending release of what it has not spent', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(pilot.status).toBe('Cancelled');
    expect(pilotLine.status).toBe('Approved');
    const state = cancelledRelease(pilotLine, db.campaigns, seed.moves, sources);
    expect(state).toEqual({ status: 'Pending', amount: lineAvailable(pilotLine, seed.moves, sources) });
    expect(state?.amount).toBeGreaterThan(0);
    expect(state?.amount).toBeLessThan(lineBudget(pilotLine, seed.moves).current);
    /* A line whose campaign runs on proposes nothing. */
    expect(cancelledRelease(open.line, db.campaigns, seed.moves, sources)).toBeNull();
  });

  it('lets only the CFO or the Finance Analyst release it, and the money leaves the line for the pool', () => {
    const context = (role: AppRole) => ({ role, actorId: 'STK-X', campaigns: db.campaigns, moves: seed.moves, sources, pool });
    for (const role of ['CMO', 'Campaign Manager', 'VP of Retail'] as AppRole[]) {
      expect(releaseCancelledLine(pilotLine, context(role))).toMatchObject({ ok: false });
    }
    const amount = lineAvailable(pilotLine, seed.moves, sources);
    const before = lineBudget(pilotLine, seed.moves).current;
    const available = (entries: readonly PoolEntry[]) => poolBalances([...entries]).find((b) => b.brandId === pilotLine.brandId)?.available ?? 0;
    for (const role of ['Finance Analyst', 'Executive'] as AppRole[]) {
      const result = releaseCancelledLine(pilotLine, context(role));
      if (result.ok === false) throw new Error(result.error);
      expect(result.entry).toMatchObject({ kind: 'Release', sourceBrandId: pilotLine.brandId, campaignId: pilot.id, lineId: pilotLine.id, amount });
      const released = { ...pilotLine, ...result.patch };
      expect(lineBudget(released, seed.moves).current).toBe(before - amount);
      expect(cancelledRelease(released, db.campaigns, seed.moves, sources)).toEqual({ status: 'Released', amount });
      expect(available([...pool, result.entry])).toBe(available(pool) + amount);
      expect(releaseCancelledLine(released, context(role))).toMatchObject({ ok: false, error: 'This budget has already been released to the pool.' });
    }
  });

  it('tells the Finance Analyst, and not the actor, what is pending release', () => {
    expect(analyst?.name).toBe('Marketing Finance Analyst, Meridian');
    const amount = lineAvailable(pilotLine, seed.moves, sources);
    const notices = cancelledReleaseNotices({ campaign: pilot, lineId: pilotLine.id, amount, currency: 'EUR', people, actorId: 'STK-007', at: '2026-10-31T09:00:00.000Z' });
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([analyst?.id]);
    expect(notices[0].message).toBe(`Sparkle Dish Refill Pouch Pilot — UK was cancelled; ${fmtAmount(amount, 'EUR')} is pending release to the pool.`);
    expect(notices[0].message).toMatch(/€/);
    expect(cancelledReleaseNotices({ campaign: pilot, lineId: pilotLine.id, amount, currency: 'EUR', people, actorId: analyst?.id ?? '', at: '' })).toEqual([]);
  });

  it('shows the pilot line pending on Budget structure, and releases it to the pool once decided', () => {
    mountPage(FinancePage, '/finance', 'Finance Analyst');
    expect(lineRow(pilotLine.id)).toHaveTextContent(RELEASE_PENDING_LABEL);
    fireEvent.click(within(lineRow(pilotLine.id)).getByRole('button', { name: `Release ${pilotLine.name} to the pool` }));
    fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Release to the pool' }));
    expect(lineRow(pilotLine.id)).toHaveTextContent(RELEASED_LABEL);
    const stored = storedRows<BudgetLine>(FINANCE_COLLECTIONS.lines).find((l) => l.id === pilotLine.id);
    expect(stored?.release?.amount).toBe(lineAvailable(pilotLine, seed.moves, sources));
    const entry = storedRows<PoolRelease>(POOL_COLLECTION).find((e) => e.kind === 'Release' && e.lineId === pilotLine.id);
    expect(entry).toMatchObject({ campaignId: pilot.id, amount: stored?.release?.amount, id: stored?.release?.poolEntryId });
  });

  it('shows no release button to a role that cannot decide it', () => {
    mountPage(FinancePage, '/finance', 'CMO');
    expect(lineRow(pilotLine.id)).toHaveTextContent(RELEASE_PENDING_LABEL);
    expect(within(lineRow(pilotLine.id)).queryByRole('button', { name: /Release/ })).toBeNull();
  });

  it('cancelling a campaign on its page proposes the release and notifies the Finance Analyst', () => {
    const expected = fmtAmount(lineAvailable(open.line, seed.moves, sources), 'EUR');
    const Detail = () => (
      <Routes>
        <Route path="/campaigns/:id" element={<CampaignDetail />} />
      </Routes>
    );
    mountPage(Detail, `/campaigns/${open.campaign.id}`, 'CMO');
    fireEvent.keyDown(screen.getByRole('button', { name: /Change status/ }), { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: /^Cancelled/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(`Release ${expected} to the pool`);
    /* CAMP-010: a cancel states why. */
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), { target: { value: 'The retailer withdrew the slot.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    /* Report R28: cancelling running, funded work waits for approval; the CMO's own goes to the Chief Executive. */
    if (storedRows<Campaign>('campaigns').find((c) => c.id === open.campaign.id)?.pendingCancellation) {
      expect(storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-REL-'))).toHaveLength(0);
      cleanup();
      localStorage.setItem('marcomm-user', 'STK-005');
      mountPage(Detail, `/campaigns/${open.campaign.id}`, 'Executive');
      fireEvent.click(screen.getByRole('button', { name: 'Approve cancellation' }));
      fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Approve' }));
      expect(storedRows<Campaign>('campaigns').find((c) => c.id === open.campaign.id)?.status).toBe('Cancelled');
      localStorage.removeItem('marcomm-user');
    }
    const notices = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-REL-'));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      recipientStakeholderId: analyst?.id,
      subjectId: open.line.id,
      message: `${open.campaign.name} was cancelled; ${expected} is pending release to the pool.`,
    });
    cleanup();

    /* The finance page reads the same cancellation. */
    mountPage(FinancePage, '/finance', 'Finance Analyst');
    expect(lineRow(open.line.id)).toHaveTextContent(RELEASE_PENDING_LABEL);
  });

  it('keeps a release decided earlier when the page reloads', () => {
    const result = releaseCancelledLine(pilotLine, { role: 'Executive', actorId: 'STK-005', campaigns: db.campaigns, moves: seed.moves, sources, pool });
    if (result.ok === false) throw new Error(result.error);
    storeRows(FINANCE_COLLECTIONS.lines, seed.lines.map((l) => (l.id === pilotLine.id ? { ...l, ...result.patch } : l)));
    mountPage(FinancePage, '/finance', 'CMO');
    expect(lineRow(pilotLine.id)).toHaveTextContent(RELEASED_LABEL);
  });
});
