/**
 * SOC-001 on Meridian. The Social Media Manager is assigned its accounts in the directory,
 * the Accounts tab names it on them, and the composer opens for them and no others.
 */

import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { assignedSocialAccounts, socialAccountAssignees, socialAccountIdsOf, structureProfiles } from '@/data/enterprise/accessProfiles';
import {
  accountManagers, canDraftPost, composerAccounts, getSocialSeed, submitPost, type SocialAccount, type SocialActor,
} from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import { activeDemoPackId } from '@/lib/demoPack';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const SPARKLE_DISH = ['@sparkledish_business', '@sparkledish_community', '@sparkledish', '@sparkledish_care'];
const SILK_HAIR = ['@silkhair', '@silkhair_care', '@silkhair_creators'];
const db = getPackDB(PACK);
const accounts = getSocialSeed(PACK).accounts;
const people = routablePeople(PACK);
const manager = people.find((p) => p.role === 'Social Media Manager')!;
const byHandle = (handle: string) => accounts.find((a) => a.handle === handle) as SocialAccount;
const actor: SocialActor = { id: manager.id, role: manager.role, brandIds: manager.brandIds, accountIds: socialAccountIdsOf(manager.id, PACK) };

describe('SOC-001: the Social Media Manager\'s accounts on Meridian', () => {
  it('assigns the manager its four Sparkle Dish accounts and the Silk Hair accounts it holds', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(manager.name).toBe('Social Media Manager, Meridian');
    expect(assignedSocialAccounts('Social Media Manager', PACK).map((a) => a.handle)).toEqual([...SPARKLE_DISH, ...SILK_HAIR]);
    const profile = structureProfiles(PACK).find((p) => p.id === manager.id)!;
    expect(profile.assignments.map((a) => a.label)).toEqual([...SPARKLE_DISH, ...SILK_HAIR]);
    for (const handle of [...SPARKLE_DISH, ...SILK_HAIR]) expect(manager.brandIds).toContain(byHandle(handle).brandId);
  });

  it('names the manager on each assigned account, and keeps the brand\'s calendar editors where none is assigned', () => {
    const assignees = socialAccountAssignees(PACK);
    for (const handle of [...SPARKLE_DISH, ...SILK_HAIR]) {
      expect(accountManagers(byHandle(handle), people, assignees).map((s) => s.name), handle).toEqual([manager.name]);
    }
    const creators = accountManagers(byHandle('@sparkledish_creators'), people, assignees);
    expect(creators.length).toBeGreaterThan(0);
    expect(creators.every((s) => s.role === 'Campaign Manager' || s.role === 'Content Manager')).toBe(true);
  });

  it('lets the manager write on its assigned accounts only, and send them to its lead', () => {
    expect(canDraftPost(actor, byHandle('@sparkledish').brandId)).toBe(true);
    const offered = composerAccounts(accounts, actor, null, db.campaigns).map((a) => a.handle);
    expect(offered).toEqual(expect.arrayContaining([...SPARKLE_DISH, ...SILK_HAIR]));
    expect(offered).toHaveLength(SPARKLE_DISH.length + SILK_HAIR.length);
    /* Without the directory's assignment the rule offers nothing: the brand alone is not enough. */
    expect(composerAccounts(accounts, { ...actor, accountIds: undefined }, null, db.campaigns)).toEqual([]);

    const draft = { brandId: byHandle('@sparkledish').brandId, status: 'Draft' as const };
    const sent = submitPost({ ...draft, accountId: byHandle('@sparkledish').id }, actor, people);
    expect(sent).toMatchObject({ ok: true, patch: { leadReview: { leadRole: 'VP of Digital Marketing', submittedBy: manager.id } } });
    expect(submitPost({ ...draft, accountId: byHandle('@sparkledish_creators').id }, actor, people))
      .toEqual({ ok: false, error: 'You are not assigned to this account in the directory.' });
  });

  describe('on the page', () => {
    beforeEach(() => {
      installPageStubs();
      localStorage.clear();
    });
    afterEach(() => cleanup());

    it('names the manager on its accounts in the Accounts tab', () => {
      mountPage(SocialPage, '/social?tab=accounts', 'Social Media Manager');
      const column = screen.getAllByRole('columnheader').findIndex((h) => /Social media manager/.test(h.textContent ?? ''));
      expect(column).toBeGreaterThan(-1);
      for (const handle of [...SPARKLE_DISH, ...SILK_HAIR]) {
        const row = screen.getAllByTestId('social-accounts-row').find((r) => r.getAttribute('data-row-id') === byHandle(handle).id)!;
        expect(within(row).getAllByRole('cell')[column].textContent, handle).toBe(manager.name);
      }
    });

    it('opens the composer for the manager on its accounts', () => {
      mountPage(SocialPage, '/social?tab=composer', 'Social Media Manager');
      expect(screen.queryByText('No account to post from in this scope')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send for approval' })).toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Account' }), { key: 'ArrowDown' });
      const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
      expect(offered).toHaveLength(SPARKLE_DISH.length + SILK_HAIR.length);
      for (const handle of [...SPARKLE_DISH, ...SILK_HAIR]) expect(offered.some((o) => o.endsWith(`, ${handle}`)), handle).toBe(true);
    });
  });
});
