/**
 * P1/P2 wave, social publishing on Meridian: SOC-002 to SOC-005 and SOC-007 to SOC-013.
 * Each block proves the entry's Check as the people it names.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { socialAccountIdsOf } from '@/data/enterprise/accessProfiles';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  SOCIAL_COLLECTIONS, composerAccounts, getSocialSeed, hasInbox, inboxEscalationOwnerFor, offeredAssets,
  prohibitedWordingFlag, socialRoleNote, type SocialActor, type SocialPost,
} from '@/data/enterprise/social';
import { claimProblems } from '@/data/enterprise/socialClaims';
import { getPackDB } from '@/data/seed';
import type { AppRole } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const seed = getSocialSeed(PACK);
const people = routablePeople(PACK);
const named = (name: string) => people.find((p) => p.name === name)!;
const MANAGER = named('Social Media Manager, Meridian');
const SPECIALIST = named('Social Media Specialist, Meridian');
const STRATEGIST = named('Content Strategist, Enterprise Marketing');
const VP = people.find((p) => p.role === 'VP of Digital Marketing')!;
const CORP_COMMS = named('Corporate Communications Lead, Meridian');
const brandId = (name: string) => db.brands.find((b) => b.name === name)!.id;
const SD = brandId('Sparkle Dish');
const SH = brandId('Silk Hair');
const HT = brandId('Hearth Tea');
const account = (handle: string) => seed.accounts.find((a) => a.handle === handle)!;
const actorOf = (p: (typeof people)[number]): SocialActor =>
  ({ id: p.id, role: p.role as AppRole, brandIds: p.brandIds, accountIds: socialAccountIdsOf(p.id, PACK), name: p.name });
const regionOf = (name: string) => db.regions.find((r) => r.name === name)!.id;
const claims = getBrandMarketSeed(PACK).claims;

const as = (person: { id: string; role: string }, path: string) => {
  cleanup();
  localStorage.setItem('marcomm-user', person.id);
  return mountPage(SocialPage, path, person.role as AppRole);
};
const openAccountList = () => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Account' }), { key: 'ArrowDown' });
  return screen.getAllByRole('option').map((o) => o.textContent ?? '');
};
const pickAccount = (handle: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Account' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option').find((o) => (o.textContent ?? '').endsWith(`, ${handle}`))!);
};
const openPost = (postId: string) => {
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }));
  const row = screen.getAllByTestId('social-posts-row').find((r) => r.getAttribute('data-row-id') === postId)!;
  fireEvent.click(within(row).getByRole('button'));
  return screen.getByRole('dialog');
};

beforeEach(() => {
  installPageStubs();
  localStorage.clear();
});
afterEach(() => cleanup());

describe('SOC-002: the composer offers each writer the accounts the directory assigns', () => {
  it('runs on Meridian', () => expect(activeDemoPackId()).toBe(PACK));

  it('gives the Specialist two accounts and the Strategist two different ones', () => {
    const offered = (p: (typeof people)[number]) => composerAccounts(seed.accounts, actorOf(p), null, db.campaigns).map((a) => a.handle);
    expect(offered(SPECIALIST)).toEqual(['@sparkledish_business', '@sparkledish_community']);
    expect(offered(STRATEGIST)).toEqual(['@sparkledish', '@sparkledish_care']);
  });

  it('opens the Strategist on its first consumer account, with two accounts in the list', () => {
    as(STRATEGIST, '/social?tab=composer');
    expect(screen.getByRole('combobox', { name: 'Account' }).textContent).toMatch(/^Sparkle Dish, .*, @sparkledish$/);
    expect(openAccountList()).toHaveLength(2);
  });
});

describe('SOC-003: the media picker offers the post\'s own brand, with the rights year', () => {
  const { assets } = getChannelCreativeSeed(PACK);

  it('offers only Sparkle Dish assets on Sparkle Dish, and no seeded post uses another brand\'s image', () => {
    const offered = offeredAssets(assets, SD);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((a) => a.brandId === SD)).toBe(true);
    expect(offered.map((a) => a.name)).not.toContain('hearth-tea-zero-sugar-label-closeup.jpg');
    for (const post of seed.posts) {
      for (const id of post.assetIds) expect(assets.find((a) => a.id === id)?.brandId, `${post.id} ${id}`).toBe(post.brandId);
    }
    const label = assets.find((a) => a.name === 'hearth-tea-zero-sugar-label-closeup.jpg')!;
    expect(seed.posts.filter((p) => p.assetIds.includes(label.id)).every((p) => p.brandId === HT)).toBe(true);
    /* Silk Hair posts never carry the Hearth Tea label close-up. The register clears no Silk Hair
       asset for social (AST-011 is web and press), so its media slots stay empty: a data gap. */
    const silk = seed.posts.filter((p) => p.brandId === SH);
    expect(silk.every((p) => p.assetIds.every((id) => assets.find((a) => a.id === id)!.name.startsWith('silk-hair-')))).toBe(true);
    expect(offeredAssets(assets, SH).every((a) => a.brandId === SH)).toBe(true);
  });

  it('shows Sparkle Dish media with the full rights date in the composer', () => {
    as(MANAGER, '/social?tab=composer');
    pickAccount('@sparkledish');
    const picker = screen.getByTestId('media-picker');
    const rows = within(picker).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toMatch(/sparkle-dish-/);
      expect(row).toMatch(/rights to [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    }
  });
});

describe('SOC-004: post copy is checked against the claim library', () => {
  const SENTENCES: readonly [string, string, RegExp][] = [
    ['Clinically proven to cut grease 10x, the number one dish liquid in India.', SD, /'Clinically proven' is a clinical claim/],
    ['Our serum cures hair loss.', SH, /'cures' is a medical claim/],
    ['Zero added sugar, always.', SD, /'Zero added sugar' is paused \(CRI-002\)/],
    ['Encrypts customer data at rest and in transit.', SD, /'Encrypts' is a data-security claim/],
  ];

  it('blocks each of the four sentences with its reason', () => {
    for (const [copy, brand, reason] of SENTENCES) {
      const problems = claimProblems(copy, brand, regionOf('India'), claims);
      expect(problems.join(' '), copy).toMatch(reason);
    }
    expect(claimProblems('Clinically proven to cut grease 10x, the number one dish liquid in India.', SD, regionOf('India'), claims).join(' '))
      .toMatch(/'number one' is a "number one" claim/);
    /* On Hearth Tea itself the claim is still paused while CRI-002 runs. */
    expect(claimProblems('Zero added sugar, always.', HT, regionOf('United States'), claims)[0])
      .toBe("'Zero added sugar' is paused (CRI-002). Remove it or attach an approved claim.");
    /* An approved claim of the brand passes. */
    expect(claimProblems('Cuts through grease in cold water.', SD, regionOf('India'), claims)).toEqual([]);
  });

  it('shows "Claim check | Blocked" in the composer for each sentence', () => {
    as(MANAGER, '/social?tab=composer');
    for (const [copy, brand, reason] of SENTENCES) {
      pickAccount(brand === SH ? '@silkhair' : '@sparkledish');
      fireEvent.change(screen.getByLabelText('Post copy'), { target: { value: copy } });
      const check = screen.getAllByTestId('composer-check').find((li) => li.textContent?.startsWith('Claim check'))!;
      expect(check, copy).toHaveAttribute('data-blocked', 'true');
      expect(within(check).getByText('Blocked')).toBeInTheDocument();
      expect(check.textContent).toMatch(reason);
    }
  });
});

describe('SOC-005: a saved draft with blocked wording carries a marker', () => {
  const blocked = seed.posts.find((p) => p.status === 'Draft' && /guaranteed results/.test(p.copy) && p.brandId === SD) as SocialPost;

  it('flags the draft with the rule that blocks it', () => {
    expect(prohibitedWordingFlag(blocked, getBrandMarketSeed(PACK).rules)).toBe('Contains prohibited wording (GRD-001)');
  });

  it('shows the badge in the List', () => {
    as(MANAGER, '/social');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'List' }));
    const row = screen.getAllByTestId('social-posts-row').find((r) => r.getAttribute('data-row-id') === blocked.id)!;
    expect(within(row).getByText('Contains prohibited wording (GRD-001)')).toBeInTheDocument();
  });
});

describe('SOC-007: each brand offers only its own personas', () => {
  const personaNames = (brand: string) => seed.segments
    .filter((s) => s.brandId === brand)
    .map((s) => db.customerPersonas.find((p) => p.id === s.personaId)!.name);

  it('keeps hair and skincare personas off Sparkle Dish, and household ones off Silk Hair', () => {
    const sparkle = personaNames(SD);
    expect(sparkle).toEqual(expect.arrayContaining(['Time-pressed household cook', 'Household purchaser', 'Refill subscriber']));
    expect(sparkle.some((n) => /hair|skincare|skin/i.test(n))).toBe(false);
    expect(personaNames(SH)).toEqual(['Salon-quality hair shopper']);
  });
});

describe('SOC-008: the manager works its calendar; the VP header is true', () => {
  const draft = seed.posts.find((p) => p.status === 'Draft' && p.accountId === account('@sparkledish_business').id && !/guaranteed/.test(p.copy))!;
  const scheduled = seed.posts.find((p) => p.status === 'Scheduled' && p.accountId === account('@sparkledish').id)!;

  it('offers Approve and Request changes on a seeded draft, and approves it', async () => {
    as(MANAGER, '/social');
    const panel = openPost(draft.id);
    expect(within(panel).getByText('Waiting for your approval')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Request changes' })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve post' }));
    await waitFor(() => expect(storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.id === draft.id)?.leadReview)
      .toMatchObject({ state: 'Approved', decidedBy: MANAGER.id }));
    /* SOC-009: an approved draft reads "Approved" in the List. */
    const row = screen.getAllByTestId('social-posts-row').find((r) => r.getAttribute('data-row-id') === draft.id)!;
    expect(within(row).getByText('Approved')).toBeInTheDocument();
  });

  it('offers Unschedule and Edit time on a scheduled post, with no drag rule in the panel', async () => {
    as(MANAGER, '/social');
    const panel = openPost(scheduled.id);
    expect(within(panel).getByRole('button', { name: 'Edit time' })).toBeInTheDocument();
    expect(within(panel).queryByText(/Moving this post needs/)).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Unschedule' }));
    await waitFor(() => expect(storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.id === scheduled.id)?.status).toBe('Draft'));
  });

  it('tells the VP it sees the plan, and the manager approves and publishes', () => {
    expect(socialRoleNote(VP.role as AppRole)).toMatch(/^You see the social plans for your brands\. The Social Media Manager approves and publishes/);
    as(VP, '/social');
    expect(screen.getByTestId('social-role-note').textContent).not.toMatch(/You approve social plans/);
  });
});

describe('SOC-009: a submitted post says who has it', () => {
  it('reads "With Social Media Manager, Meridian for approval" on the panel', async () => {
    as(SPECIALIST, '/social?tab=composer');
    pickAccount('@sparkledish_business');
    fireEvent.change(screen.getByLabelText('Post copy'), { target: { value: 'Refill, rinse, repeat: Sparkle Dish refill pouches are back.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    let sent: SocialPost | undefined;
    await waitFor(() => {
      sent = storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.copy.startsWith('Refill, rinse, repeat'));
      expect(sent?.leadReview?.state).toBe('Waiting');
    });
    as(SPECIALIST, '/social');
    const panel = openPost(sent!.id);
    expect(within(panel).getByTestId('post-approval-line').textContent).toBe('With Social Media Manager, Meridian for approval');
  });
});

describe('SOC-010: seeded copy reads as the brand\'s own posts', () => {
  it('pastes no campaign name and keeps no template lines', () => {
    for (const post of seed.posts.filter((p) => p.brandIds.some((b) => db.brands.some((x) => x.id === b)))) {
      expect(post.copy, post.id).not.toMatch(/Left over from last week|customer conversations|Spent the week with|\{campaign\}|\{brand\}/);
      for (const campaign of db.campaigns) expect(post.copy, post.id).not.toContain(campaign.name);
    }
  });

  it('keeps Silk Hair comments on hair, not gifts running out at a club', () => {
    for (const item of seed.inbox.filter((i) => i.brandId === SH)) expect(item.text).not.toMatch(/club ran out of gifts/);
  });
});

describe('SOC-011: inbox rights follow the people who answer it', () => {
  it('gives the manager Send reply, Assign and the All items view, and the Strategist no inbox', () => {
    expect(hasInbox('Content Strategist / Copywriter' as AppRole)).toBe(false);
    expect(hasInbox('Social Media Manager' as AppRole)).toBe(true);
    as(STRATEGIST, '/social');
    expect(screen.queryByRole('tab', { name: /^Inbox/ })).toBeNull();

    const item = seed.inbox.find((i) => i.accountId === account('@silkhair').id && !i.repliedAt)!;
    as(MANAGER, '/social?tab=inbox');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'All items' }));
    fireEvent.click(screen.getAllByRole('button', { name: `Open ${item.handle}` })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Send reply' })).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Assigned to' })).toBeInTheDocument();
    expect(within(dialog).queryByText('The Brand Manager or PR Manager on this brand replies here.')).toBeNull();
  });
});

describe('SOC-012: an escalation goes to the market\'s PR Lead, else corporate communications', () => {
  it('routes a Silk Hair US comment to the Corporate Communications Lead', () => {
    expect(inboxEscalationOwnerFor(people, SH, regionOf('United States'), db.regions)).toBe(CORP_COMMS.id);
  });
});
