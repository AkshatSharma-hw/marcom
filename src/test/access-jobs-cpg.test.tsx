/**
 * ACCESS-012 on Meridian. The access-review deadline and the role-change sync take access
 * away from other people, so only the Platform Admin runs them. Claims Counsel, the CMO
 * and the Chief Executive keep every line in view and their own decisions, not the jobs.
 * A deadline run tells each person removed and their line owner; a sync tells the person
 * moved and their old and new line owners.
 */

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accessPeople } from '@/data/enterprise/access';
import {
  ACCESS_JOBS_REFUSAL, REVIEW_QUARTER, canRunAccessJobs, deadlineNotices, deadlineRemovals, getAccessSeed, reviewOwnerOf, runsAccess,
  syncNotices,
} from '@/data/enterprise/accessReview';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO } from '@/data/selectors/campaignSelectors';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import AccessPage from '@/pages/AccessPage';
import { DemoControls } from '@/components/admin/DemoControls';
import { runDemoControl } from './sweep/demoControls';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = accessPeople(PACK);
const seed = getAccessSeed(PACK);
const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? id;
const byName = (prefix: string) => {
  const found = people.find((p) => p.name.startsWith(prefix));
  if (!found) throw new Error(`No ${prefix} on Meridian`);
  return found;
};
const regionName = (id: string) => db.regions.find((r) => r.id === id)?.name ?? id;
const ownerAfter = (id: string) => {
  const person = people.find((p) => p.id === id);
  return person ? reviewOwnerOf(person, people) : '';
};

describe('ACCESS-012: the rules', () => {
  it('runs on Meridian, in the Q4 2026 review', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(REVIEW_QUARTER).toBe('Q4 2026');
  });

  it('lets only the Platform Admin run the jobs; security, the CMO and HR still see every line', () => {
    expect(canRunAccessJobs('Platform Admin')).toBe(true);
    for (const role of ['Legal/Compliance Reviewer', 'CMO', 'Executive'] as AppRole[]) {
      expect(canRunAccessJobs(role), role).toBe(false);
      expect(runsAccess(role), role).toBe(true);
    }
  });

  it('a deadline run tells each person removed and their line owner', () => {
    const { lineIds } = deadlineRemovals(seed.reviewLines, seed.grants);
    expect(lineIds.length).toBe(6);
    const notices = deadlineNotices(lineIds, seed.reviewLines, nameOf, DEMO_NOW_ISO);
    for (const line of seed.reviewLines.filter((l) => lineIds.includes(l.id))) {
      const message = `Access for ${nameOf(line.userId)} lapsed at the Q4 2026 review deadline.`;
      for (const to of [line.userId, line.ownerId]) {
        expect(notices.find((n) => n.recipientStakeholderId === to && n.message === message), `${message} to ${nameOf(to)}`).toBeDefined();
      }
    }
    const trade = byName('Trade Marketing Manager, India');
    expect(notices.filter((n) => n.message.startsWith(`Access for ${trade.name} lapsed`)).length).toBe(2);
  });

  it('a sync tells the person moved and their line owners, naming both regions', () => {
    const change = seed.roleChanges[0];
    const lead = byName('Regional Marketing Lead, India');
    expect(change.userId).toBe(lead.id);
    const notices = syncNotices({ changeIds: [change.id], changes: seed.roleChanges, lines: seed.reviewLines, ownerAfter, nameOf, regionName, at: DEMO_NOW_ISO });
    const owner = seed.reviewLines.find((l) => l.userId === lead.id)?.ownerId as string;
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([...new Set([lead.id, owner, ownerAfter(lead.id)])]);
    for (const n of notices) expect(n.message).toBe(`${lead.name} moved from India to United Kingdom; access changes at next login.`);
  });
});

describe('ACCESS-012 on the page', () => {
  const signInAs = (prefix: string): AppRole => {
    const person = byName(prefix);
    localStorage.setItem('marcomm-user', person.id);
    return person.role;
  };

  beforeEach(() => {
    localStorage.clear();
    installPageStubs();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(['Claims Counsel', 'Chief Marketing Officer', 'Chief Executive'])('as %s, neither job shows, and the review stays in view', async (who) => {
    const role = signInAs(who);
    const review = mountPage(AccessPage, '/access?tab=review', role);
    expect(await screen.findByText(ACCESS_JOBS_REFUSAL, { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simulate deadline passing' })).not.toBeInTheDocument();
    review.unmount();
    mountPage(AccessPage, '/access?tab=changes', role);
    expect(await screen.findByText(ACCESS_JOBS_REFUSAL)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simulate hourly sync' })).not.toBeInTheDocument();
  });

  it('as Marketing Technology Admin, the deadline run notifies each removed person and line owner', async () => {
    const role = signInAs('Marketing Technology Admin');
    /* ADMIN-002: the job runs from Administration > Demo controls, and nowhere on the page. */
    const review = mountPage(AccessPage, '/access?tab=review', role);
    expect(await screen.findByText(/You run the deadline from Administration, Demo controls/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Simulate deadline passing' })).not.toBeInTheDocument();
    review.unmount();
    const panel = mountPage(DemoControls, '/admin', role);
    await runDemoControl('Roles & access', 'Simulate deadline passing', 'Simulate');
    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-ACR-DL-'))).toBe(true));
    panel.unmount();
    mountPage(AccessPage, '/access?tab=review', role);
    await waitFor(() => expect(screen.getAllByText('Removed at deadline').length).toBe(6));
    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-ACR-DL-'))).toBe(true));
    const sent = storedRows<Notification>('notifications').filter((n) => n.id.startsWith('NTF-ACR-DL-'));
    const { lineIds } = deadlineRemovals(seed.reviewLines, seed.grants);
    for (const line of seed.reviewLines.filter((l) => lineIds.includes(l.id))) {
      for (const to of [line.userId, line.ownerId]) {
        expect(sent.some((n) => n.recipientStakeholderId === to && n.message.startsWith(`Access for ${nameOf(line.userId)} lapsed`)), nameOf(to)).toBe(true);
      }
    }
  });

  it('as Marketing Technology Admin, the sync notifies the person moved', async () => {
    const role = signInAs('Marketing Technology Admin');
    mountPage(DemoControls, '/admin', role);
    await runDemoControl('Roles & access', 'Simulate hourly sync', 'Run');
    await waitFor(() => expect(storedRows<Notification>('notifications').some((n) => n.id.startsWith('NTF-ACR-WD-'))).toBe(true));
    const lead = byName('Regional Marketing Lead, India');
    expect(storedRows<Notification>('notifications').find((n) => n.recipientStakeholderId === lead.id && n.id.startsWith('NTF-ACR-WD-'))?.message)
      .toBe(`${lead.name} moved from India to United Kingdom; access changes at next login.`);
  });
});
