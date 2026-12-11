/**
 * M7.4 Social Publishing and Community: each FR's acceptance check, proved on every
 * pack, then again through the mounted page where the check is a block.
 */

import { createElement as h, useEffect, type ReactNode } from 'react';

import { SocialControls } from '@/components/admin/DemoControls';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { BRAND_COLLECTIONS, getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from '@/data/enterprise/channelCreative';
import type { RuleRecord } from '@/data/enterprise/guardrails';
import { getListeningSeed, fmtMinutes, type AlertDelivery, type Escalation } from '@/data/enterprise/listening';
import {
  COMMUNITY_MANAGER_ROLES,
  ESCALATION_QUEUE,
  SOCIAL_CHANNELS,
  SOCIAL_COLLECTIONS,
  SOCIAL_MANAGER_ROLES,
  addDays,
  assertSocialLinks,
  brandHolders,
  buildInboxEscalation,
  canClearDisclosure,
  canEditCalendar,
  canEscalate,
  canRespond,
  canReviewDisclosure,
  canSeeAllItems,
  channelOf,
  channelsForModel,
  characterCheck,
  clearDisclosure,
  composerAccounts,
  dayOf,
  defaultInbox,
  disclosureQueue,
  draftFromPost,
  emptyPostDraft,
  engagementReport,
  escalationPatch,
  escalationProblem,
  filterByChannel,
  inboxForView,
  inboxTimer,
  isInWorkingHours,
  mediaKindOf,
  mediaProblems,
  monthDays,
  movedToDay,
  offeredAssets,
  postFromDraft,
  postIsLocked,
  postsOnDay,
  postsVisibleTo,
  reachedQueueInTime,
  replyProblem,
  reportTiles,
  reschedule,
  responseSummary,
  returnDisclosure,
  scheduleBlockers,
  scheduleTimeProblem,
  secondsToQueue,
  shiftAnchor,
  socialUnitLabel,
  topPostsByChannel,
  validateDraftSave,
  weekDays,
  withAccount,
  withKind,
  wordingProblems,
  workingHoursLabel,
  type ComposerContext,
  type InboxItem,
  type PostDraft,
  type SocialAccount,
  type SocialActor,
  type SocialPost,
  type WorkingHours,
} from '@/data/enterprise/social';
import { brandAssets, getSocialSeed } from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import { DEMO_NOW_ISO, DEMO_NOW_MS, TODAY } from '@/data/selectors/campaignSelectors';
import { agencyScopeForRole } from '@/lib/agencyScope';
import { RoleProvider, type AppRole } from '@/lib/rbac';
import { useScope, type Scope } from '@/lib/scope';
import { ScopeProvider } from '@/lib/ScopeProvider';
import ListeningPage from '@/pages/ListeningPage';
import SocialPage from '@/pages/SocialPage';
import { useCollection, type Collection } from '@/store/DataStore';
import { DataProvider } from '@/store/DataProvider';
import { holdEveryBrand } from './sweep/grants';

const exportCsv = vi.hoisted(() => vi.fn());
vi.mock('@/lib/csv', () => ({ exportCsv }));

const PACKS = ['default', 'renewable', 'cloud', 'lifesciences'] as const;
const HOURS: WorkingHours = { id: 'H', excludeOutOfHours: true, startHour: 9, endHour: 18, days: [1, 2, 3, 4, 5] };
const FUTURE = addDays(TODAY, 2);

const actorOf = (pack: (typeof PACKS)[number], role: AppRole): SocialActor => {
  const person = getPackDB(pack).stakeholders.find((s) => s.role === role)!;
  return { id: person.id, role, brandIds: person.brandIds };
};

function contextOf(pack: (typeof PACKS)[number]): ComposerContext {
  return {
    accounts: getSocialSeed(pack).accounts,
    assets: getChannelCreativeSeed(pack).assets,
    rules: getBrandMarketSeed(pack).rules,
  };
}

describe.each(PACKS)('social seed on the %s pack', (pack) => {
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getSocialSeed(pack);
  const ctx = contextOf(pack);
  const modelOf = (id: string) => businessModelOf(id, edb);

  it('is memoised and every link resolves', () => {
    expect(getSocialSeed(pack)).toBe(seed);
    expect(assertSocialLinks(seed, db, getChannelCreativeSeed(pack).assets)).toEqual([]);
  });

  it('gives each brand accounts of its own, and B2B and B2C read differently', () => {
    for (const brand of db.brands) {
      const model = modelOf(brand.id);
      const channels = seed.accounts.filter((a) => a.brandId === brand.id).map((a) => a.channelId);
      expect(channels).toEqual(channelsForModel(model).map((c) => c.id));
      if (model === 'B2B') expect(channels).toEqual(['professional', 'community']);
      if (model === 'B2C') expect(channels).toEqual(['consumer', 'reviews', 'creators']);
      if (model === 'mixed') expect(channels).toHaveLength(SOCIAL_CHANNELS.length);
    }
  });

  it('never seeds a post on a channel its brand does not run', () => {
    for (const post of seed.posts) {
      expect(channelsForModel(modelOf(post.brandId)).map((c) => c.id)).toContain(post.channelId);
      expect(channelOf(post.channelId).kinds).toContain(post.kind);
    }
  });

  it('seeds a case of every block on every brand', () => {
    for (const brand of db.brands) {
      const drafts = seed.posts.filter((p) => p.brandId === brand.id && p.status === 'Draft');
      const errors = drafts.map((p) => scheduleBlockers(draftFromPost(p), ctx));
      expect(errors.some((e) => e.disclosure)).toBe(true);
      expect(errors.some((e) => e.wording)).toBe(true);
      expect(errors.some((e) => e.schedule)).toBe(true);
    }
  });

  it('holds no scheduled post that its own gate would have stopped', () => {
    const scheduled = seed.posts.filter((p) => p.status === 'Scheduled');
    expect(scheduled.length).toBeGreaterThan(0);
    for (const post of scheduled) expect(scheduleBlockers(draftFromPost(post), ctx)).toEqual({});
  });

  it('puts every published post in the past and every scheduled one in the future', () => {
    for (const post of seed.posts) {
      if (post.status === 'Published') expect(Date.parse(post.scheduledAt)).toBeLessThan(DEMO_NOW_MS);
      if (post.status === 'Scheduled') expect(Date.parse(post.scheduledAt)).toBeGreaterThan(DEMO_NOW_MS);
    }
  });

  it('uses fictional public handles only', () => {
    const handles = seed.inbox.map((i) => i.handle);
    expect(new Set(handles).size).toBe(handles.length);
    const nameParts = db.stakeholders.flatMap((s) => s.name.toLowerCase().split(/\s+/)).filter((part) => part.length > 2);
    for (const handle of handles) {
      expect(handle).toMatch(/^@[a-z]+_[a-z]+\d{2}$/);
      for (const part of nameParts) expect(handle).not.toContain(part);
    }
  });

  it('gathers every channel of the pack into one inbox, tagged and timed', () => {
    const channels = new Set(seed.accounts.map((a) => a.channelId));
    expect(new Set(seed.inbox.map((i) => i.channelId))).toEqual(channels);
    expect(new Set(seed.inbox.map((i) => i.kind))).toEqual(new Set(['comment', 'message']));
    expect(new Set(seed.inbox.map((i) => i.sentiment)).size).toBeGreaterThan(1);
    const states = seed.inbox.map((i) => inboxTimer(i).state);
    for (const state of ['inside', 'breached', 'met', 'met-late'] as const) expect(states).toContain(state);
  });

  it('FR-7.4.03 hides an assigned item from everyone else\'s default view', () => {
    const [first, second] = COMMUNITY_MANAGER_ROLES.map((role) => actorOf(pack, role));
    const taken = seed.inbox.filter((i) => i.assignedTo === first.id);
    expect(taken.length).toBeGreaterThan(0);
    const mine = defaultInbox(seed.inbox, first.id).map((i) => i.id);
    const theirs = defaultInbox(seed.inbox, second.id).map((i) => i.id);
    for (const item of taken) {
      expect(mine).toContain(item.id);
      expect(theirs).not.toContain(item.id);
    }
    expect(inboxForView(seed.inbox, second, 'all')).toHaveLength(seed.inbox.length);
  });

  it('FR-7.4.05 leaves out-of-hours messages out of the response time when the setting is on', () => {
    const hours = seed.workingHours[0];
    const on = engagementReport(seed.posts, seed.inbox, { ...hours, excludeOutOfHours: true }, 30);
    const off = engagementReport(seed.posts, seed.inbox, { ...hours, excludeOutOfHours: false }, 30);

    const answered = seed.inbox.filter((i) => i.repliedAt);
    const inside = answered.filter((i) => isInWorkingHours(i.receivedAt, hours));
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.length).toBeLessThan(answered.length);

    expect(on.response.counted).toBe(inside.length);
    expect(on.response.excluded).toBe(answered.length - inside.length);
    expect(off.response).toMatchObject({ counted: answered.length, excluded: 0 });
    expect(on.response.averageMinutes).toBeLessThan(off.response.averageMinutes!);
  });

  it('adds the channel rows up to the report totals and ranks top posts', () => {
    const report = engagementReport(seed.posts, seed.inbox, seed.workingHours[0], 30);
    expect(report.rows.reduce((sum, r) => sum + r.reach, 0)).toBe(report.reach);
    expect(report.rows.reduce((sum, r) => sum + r.posts, 0)).toBe(report.posts);
    expect(report.rows.reduce((sum, r) => sum + r.response.excluded, 0)).toBe(report.response.excluded);
    expect(report.engagementRate).toBeCloseTo(report.engagements / report.reach);
    for (const { posts } of topPostsByChannel(seed.posts, 30)) {
      expect(posts.length).toBeLessThanOrEqual(3);
      expect(posts.map((p) => p.engagements)).toEqual([...posts.map((p) => p.engagements)].sort((a, b) => b - a));
    }
  });

  it('segments the community per persona, separately for each brand', () => {
    for (const segment of seed.segments) {
      const model = modelOf(segment.brandId);
      const persona = getBrandMarketSeed(pack).personas.find((p) => p.id === segment.personaId)!;
      expect(model === 'mixed' || persona.businessModel === model).toBe(true);
    }
    const byPersona = new Map<string, number[]>();
    for (const s of seed.segments) byPersona.set(s.personaId, [...(byPersona.get(s.personaId) ?? []), s.members]);
    const shared = [...byPersona.values()].find((members) => members.length > 1)!;
    expect(new Set(shared).size).toBeGreaterThan(1);
  });

  it('FR-7.4.04 builds M3.4\'s own record, in the queue inside a minute', () => {
    const item = seed.inbox[0];
    const escalation = buildInboxEscalation({
      id: 'LES-999', item, note: 'Press enquiry likely.', raisedBy: 'A manager', brandName: 'Brand', ownerStakeholderId: 'STK-001',
    });
    expect(escalation).toMatchObject({
      routedTo: 'Corporate communications', brandIds: [item.brandId], businessUnitIds: item.businessUnitIds, regionId: item.regionId,
      postIds: [item.id], openedAt: DEMO_NOW_ISO, clockOffsetMinutes: 0,
    });
    expect(escalation.alert).toContain('Press enquiry likely.');
    expect(escalation.alert).toContain(item.handle);
    /* An inbox id can never collide with a listening post. */
    expect(getListeningSeed(pack).posts.some((p) => p.id === item.id)).toBe(false);

    const patched = { ...item, ...escalationPatch(escalation, 'Press enquiry likely.') };
    expect(reachedQueueInTime(patched, [escalation])).toBe(true);
    expect(reachedQueueInTime(patched, [])).toBe(false);
    expect(reachedQueueInTime({ ...patched, escalatedAt: new Date(DEMO_NOW_MS - 61_000).toISOString() }, [escalation])).toBe(false);
  });
});

describe('FR-7.4.01 calendar rules', () => {
  it('builds Monday-first weeks and whole-week months', () => {
    const week = weekDays('2026-08-13');
    expect(week[0]).toBe('2026-08-10');
    expect(week[6]).toBe('2026-08-16');
    const month = monthDays('2026-08-13');
    expect(month[0]).toBe('2026-07-27');
    expect(month[month.length - 1]).toBe('2026-09-06');
    expect(month).toHaveLength(42);
    expect(month).toContain('2026-08-31');
    expect(shiftAnchor('2026-08-13', 'month', 1)).toBe('2026-09-01');
    expect(shiftAnchor('2026-01-13', 'month', -1)).toBe('2025-12-01');
    expect(shiftAnchor('2026-08-13', 'week', -1)).toBe('2026-08-06');
  });

  it('blocks a past time, and the very moment of the clock, and allows the next', () => {
    expect(scheduleTimeProblem('2026-08-13T09:00:00Z')).toMatch(/passed/);
    expect(scheduleTimeProblem(DEMO_NOW_ISO)).toMatch(/passed/);
    expect(scheduleTimeProblem('2026-08-14T00:00:00Z')).toBeUndefined();
    expect(scheduleTimeProblem('')).toMatch(/date and a time/);
  });

  it('runs a move through the same gate and refuses a published post', () => {
    const post = { status: 'Scheduled' as const, assetIds: ['A'] };
    const asset = { id: 'A', name: 'a.png', expiryDate: '2026-09-01' };
    expect(reschedule(post, '2026-08-01T10:00:00Z', [asset])).toMatchObject({ ok: false });
    expect(reschedule(post, '2026-08-20T10:00:00Z', [asset])).toEqual({ ok: true, scheduledAt: '2026-08-20T10:00:00Z' });
    expect(reschedule(post, '2026-09-20T10:00:00Z', [asset])).toMatchObject({ ok: false, message: expect.stringContaining('a.png') });
    expect(reschedule({ ...post, status: 'Published' }, '2026-08-20T10:00:00Z', [])).toMatchObject({ ok: false });
    expect(movedToDay('2026-08-20T10:30:00Z', '2026-08-22')).toBe('2026-08-22T10:30:00Z');
  });

  it('filters by channel, an empty filter meaning all, and orders a day by time', () => {
    const rows = [
      { channelId: 'consumer', scheduledAt: '2026-08-20T15:00:00Z' },
      { channelId: 'reviews', scheduledAt: '2026-08-20T09:00:00Z' },
    ];
    expect(filterByChannel(rows, [])).toHaveLength(2);
    expect(filterByChannel(rows, ['reviews'])).toEqual([rows[1]]);
    expect(postsOnDay(rows, '2026-08-20').map((r) => r.channelId)).toEqual(['reviews', 'consumer']);
  });
});

describe('FR-7.4.02 composer rules', () => {
  const pack = 'default';
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getSocialSeed(pack);
  const creative = getChannelCreativeSeed(pack);
  const ctx = contextOf(pack);
  const account = (channelId: string) => seed.accounts.find((a) => a.channelId === channelId)!;
  const asset = (over: Partial<ManagedAsset> = {}): ManagedAsset => ({
    id: 'AST-T', name: 'hero.jpg', brandId: 'BRD-T', shared: false, markets: ['REG-A'], channelKinds: ['social'], claimIds: [],
    usageRights: 'All', expiryDate: '2027-01-01', personaIds: [], version: 1, status: 'Approved', ...over,
  });
  const clean = (accountId: string, over: Partial<PostDraft> = {}): PostDraft => ({
    ...emptyPostDraft(accountId, db.regions[0].id), copy: 'A clean post.', date: FUTURE, ...over,
  });
  const input = { brandId: 'BRD-T', regionId: 'REG-A', assetIds: ['AST-T'], scheduledAt: `${FUTURE}T10:00:00Z` };
  const consumer = channelOf('consumer');

  it('a paid or creator post without a disclosure tag cannot be scheduled', () => {
    const professional = account('professional');
    expect(scheduleBlockers(clean(professional.id, { kind: 'paid' }), ctx).disclosure).toMatch(/needs a disclosure tag/);
    expect(scheduleBlockers(clean(professional.id, { kind: 'creator' }), ctx).disclosure).toMatch(/needs a disclosure tag/);
    expect(scheduleBlockers(clean(professional.id, { kind: 'paid', disclosureTag: 'ad' }), ctx)).toEqual({});
    expect(scheduleBlockers(clean(professional.id, { kind: 'organic' }), ctx)).toEqual({});
  });

  it('blocks copy over the channel limit, counted in characters', () => {
    expect(characterCheck('a'.repeat(280), consumer)).toMatchObject({ count: 280, over: false, message: undefined });
    expect(characterCheck('a'.repeat(281), consumer).message).toMatch(/1 over the 280 limit/);
    expect(characterCheck('😀😀', consumer).count).toBe(2);
    const errors = scheduleBlockers(clean(account('community').id, { copy: 'a'.repeat(2001) }), ctx);
    expect(errors.copy).toMatch(/over the 2000 limit/);
  });

  it('names the rule that blocks prohibited wording, with hyphens and case no disguise', () => {
    const rule: RuleRecord = { id: 'GRD-T', brandId: '', type: 'Prohibited claim', wording: 'best in class', condition: 'Never.' };
    expect(wordingProblems('Our BEST-IN-CLASS range', 'BRD-001', [rule])).toEqual(['Rule GRD-T bars "best in class". Never.']);
    expect(wordingProblems('best in class, best in class', 'BRD-001', [rule])).toHaveLength(1);
    expect(wordingProblems('Nothing to see', 'BRD-001', [rule])).toEqual([]);
    const errors = scheduleBlockers(clean(account('professional').id, { copy: 'We promise guaranteed results.' }), ctx);
    expect(errors.wording).toContain('GRD-001');
  });

  it('applies corporate rules to every brand and a brand rule to that brand alone', () => {
    const rule: RuleRecord = { id: 'GRD-B', brandId: 'BRD-002', type: 'Prohibited claim', wording: 'cheapest', condition: '' };
    expect(wordingProblems('The cheapest one', 'BRD-002', [rule])).toHaveLength(1);
    expect(wordingProblems('The cheapest one', 'BRD-003', [rule])).toEqual([]);
  });

  it('checks media against the channel, the market and the date', () => {
    expect(mediaProblems(input, consumer, [asset()])).toEqual([]);
    expect(mediaProblems({ ...input, assetIds: [] }, consumer, [asset()])[0]).toMatch(/needs at least one image or video/);
    expect(mediaProblems(input, channelOf('reviews'), [asset()])[0]).toMatch(/text only/);
    expect(mediaProblems(input, consumer, [asset({ name: 'deck.pdf' })])[0]).toMatch(/document file/);
    expect(mediaProblems(input, consumer, [asset({ channelKinds: ['email'] })])[0]).toMatch(/not cleared for social/);
    expect(mediaProblems(input, consumer, [asset({ markets: ['REG-B'] })])[0]).toMatch(/this market/);
    expect(mediaProblems(input, consumer, [asset({ expiryDate: TODAY })])[0]).toMatch(/before this post goes out/);
    const five = ['A', 'B', 'C', 'D', 'E'];
    expect(mediaProblems({ ...input, assetIds: five }, consumer, five.map((id) => asset({ id })))[0]).toMatch(/at most 4/);
  });

  it('reads media again at the gate, so an asset attached and then held or expired is caught', () => {
    expect(mediaProblems(input, consumer, [asset({ status: 'Expired' })])[0]).toMatch(/cannot be used/);
    expect(mediaProblems(input, consumer, [asset({ status: 'Intake' })])[0]).toMatch(/cannot be used/);
    expect(mediaProblems(input, consumer, [asset({ brandId: 'BRD-OTHER' })])[0]).toMatch(/cannot be used/);
  });

  it.each(PACKS)('never offers an expired or held asset on the %s pack', (name) => {
    const { assets } = getChannelCreativeSeed(name);
    const brandIds = getPackDB(name).brands.map((b) => b.id);
    const bad = assets.filter((a) => a.status !== 'Approved' || a.expiryDate < TODAY);
    expect(bad.length).toBeGreaterThan(0);
    for (const brandId of brandIds) {
      const offered = offeredAssets(assets, brandId).map((a) => a.id);
      /* SOC-003: a post carries its own brand's media only, shared or not. */
      expect(offered).toEqual(brandAssets(assets, brandId).map((a) => a.id));
      for (const asset of bad) expect(offered).not.toContain(asset.id);
    }
  });

  it('narrows an agency to its assigned campaigns\' media and accounts', () => {
    const agency = agencyScopeForRole(db, 'Agency User')!;
    const brandId = creative.assets.find((a) => agency.assetIds.has(a.id))!.brandId;
    for (const a of offeredAssets(creative.assets, brandId, agency)) expect(agency.assetIds.has(a.id)).toBe(true);
    const brands = new Set(db.campaigns.filter((c) => agency.campaignIds.has(c.id)).map((c) => c.brandId));
    for (const a of composerAccounts(seed.accounts, actorOf(pack, 'Agency User'), agency, db.campaigns)) {
      expect(brands.has(a.brandId)).toBe(true);
    }
    const visible = postsVisibleTo(seed.posts, agency);
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(seed.posts.length);
    for (const post of visible) expect(agency.campaignIds.has(post.campaignId)).toBe(true);
    expect(postsVisibleTo(seed.posts, null)).toHaveLength(seed.posts.length);
  });

  it('keeps a draft loose and asks an agency for its campaign', () => {
    expect(validateDraftSave({ accountId: '', copy: '', campaignId: '' })).toEqual({ account: expect.any(String), copy: expect.any(String) });
    expect(validateDraftSave({ accountId: 'A', copy: 'x', campaignId: '' })).toEqual({});
    expect(validateDraftSave({ accountId: 'A', copy: 'x', campaignId: '' }, true).campaign).toBeDefined();
  });

  it('drops a tag the new kind cannot carry and another brand\'s media on a change of account', () => {
    const paid = clean(account('consumer').id, { kind: 'paid', disclosureTag: 'sponsored', assetIds: ['X'], campaignId: 'C' });
    expect(withKind(paid, 'creator').disclosureTag).toBe('');
    expect(withKind(paid, 'organic').disclosureTag).toBe('');
    expect(withKind({ ...paid, disclosureTag: 'ad' }, 'creator').disclosureTag).toBe('ad');

    const other = seed.accounts.find((a) => a.brandId !== account('consumer').brandId && a.channelId === 'reviews')!;
    expect(withAccount(paid, other.id, seed.accounts)).toMatchObject({ accountId: other.id, kind: 'organic', assetIds: [], campaignId: '' });
    const sameBrand = seed.accounts.find((a) => a.brandId === account('consumer').brandId && a.channelId === 'creators')!;
    expect(withAccount(paid, sameBrand.id, seed.accounts)).toMatchObject({ kind: 'creator', assetIds: ['X'], campaignId: 'C' });
  });

  it('sends a tagged post to legal and leaves an organic one alone', () => {
    const consumerAccount = account('consumer');
    expect(postFromDraft(clean(consumerAccount.id, { kind: 'paid', disclosureTag: 'ad' }), consumerAccount, 'Scheduled', 'STK-001')).toMatchObject({
      status: 'Scheduled', disclosureReview: 'Awaiting review', brandId: consumerAccount.brandId, simulated: true, scheduledAt: `${FUTURE}T10:00:00Z`,
    });
    expect(postFromDraft(clean(consumerAccount.id), consumerAccount, 'Draft', 'STK-001').disclosureReview).toBe('Not needed');
  });

  it('reads the file type off the name', () => {
    expect(['a.PNG', 'a.mov', 'a.pdf', 'a.mp3', 'a.zip'].map(mediaKindOf)).toEqual(['image', 'video', 'document', 'audio', 'other']);
  });

  it('names the unit of each KPI (SC-07)', () => {
    expect(socialUnitLabel(['B2B'])).toBe('per account');
    expect(socialUnitLabel(['B2C'])).toBe('per individual');
    expect(socialUnitLabel(['mixed'])).toBe('per account or individual');
    expect(socialUnitLabel(['B2B', 'B2C'])).toBe('per account or individual');
    const report = engagementReport(seed.posts, seed.inbox, seed.workingHours[0], 30);
    const models = db.brands.map((b) => businessModelOf(b.id, edb));
    for (const tile of reportTiles(report, models, seed.workingHours[0])) {
      expect(tile.unitLabel).not.toBe('');
      expect(tile.sourceLabel).toMatch(/simulated/i);
    }
  });
});

describe('rights and the disclosure queue', () => {
  const actor = (role: AppRole, brandIds: string[]): SocialActor => ({ id: 'X', role, brandIds });

  it('grants each right per brand (SC-16)', () => {
    for (const role of SOCIAL_MANAGER_ROLES) {
      expect(canEditCalendar(actor(role, ['A']), 'A')).toBe(true);
      expect(canEditCalendar(actor(role, ['A']), 'B')).toBe(false);
    }
    for (const role of COMMUNITY_MANAGER_ROLES) {
      expect(canRespond(actor(role, ['A']), 'A')).toBe(true);
      expect(canRespond(actor(role, ['A']), 'B')).toBe(false);
      expect(canEditCalendar(actor(role, ['A']), 'A')).toBe(false);
    }
    expect(canEscalate(actor('Campaign Manager', ['A']), 'A')).toBe(true);
    expect(canEscalate(actor('Brand Manager', ['A']), 'B')).toBe(false);
    expect(canReviewDisclosure(actor('Legal/Compliance Reviewer', ['A']), 'A')).toBe(true);
    expect(canEditCalendar(actor('CMO', ['A']), 'A')).toBe(false);
    expect(canRespond(actor('Agency User', ['A']), 'A')).toBe(false);
  });

  it('keeps the all-items view to the community manager', () => {
    expect(canSeeAllItems('Brand Manager')).toBe(true);
    expect(canSeeAllItems('PR Manager')).toBe(true);
    expect(canSeeAllItems('CMO')).toBe(false);
    const items = [{ assignedTo: 'B' }, { assignedTo: '' }];
    expect(inboxForView(items, { id: 'A', role: 'Campaign Manager' }, 'all')).toEqual([items[1]]);
    expect(inboxForView(items, { id: 'A', role: 'Brand Manager' }, 'all')).toEqual(items);
  });

  it('lists every paid and creator post not yet out, and only clears a tag that exists', () => {
    const seed = getSocialSeed('default');
    const queue = disclosureQueue(seed.posts);
    expect(queue.length).toBeGreaterThan(0);
    for (const post of queue) {
      expect(post.kind).not.toBe('organic');
      expect(post.status).not.toBe('Published');
    }
    expect(canClearDisclosure({ disclosureTag: '', disclosureReview: 'Awaiting review' })).toBe(false);
    expect(canClearDisclosure({ disclosureTag: 'ad', disclosureReview: 'Awaiting review' })).toBe(true);
    expect(canClearDisclosure({ disclosureTag: 'ad', disclosureReview: 'Cleared' })).toBe(false);
    expect(clearDisclosure('L')).toMatchObject({ disclosureReview: 'Cleared', reviewerStakeholderId: 'L' });
    expect(returnDisclosure('L', ' Tag is wrong. ')).toMatchObject({ status: 'Draft', disclosureReview: 'Returned', reviewNote: 'Tag is wrong.' });
  });
});

describe('FR-7.4.03 to FR-7.4.05 rules', () => {
  it('reads the timer off M3.4 and stops it at the reply', () => {
    const item = { receivedAt: '2026-08-13T23:00:00Z', targetMinutes: 120, clockOffsetMinutes: 0, repliedAt: undefined };
    expect(inboxTimer(item)).toMatchObject({ state: 'inside', red: false });
    expect(inboxTimer({ ...item, clockOffsetMinutes: 90 })).toMatchObject({ state: 'breached', red: true });
    expect(inboxTimer({ ...item, repliedAt: '2026-08-13T23:30:00Z' })).toMatchObject({ state: 'met', label: 'Responded in 30m' });
  });

  it('holds a public reply to the same wording rules', () => {
    const rules: RuleRecord[] = [{ id: 'GRD-T', brandId: '', type: 'Prohibited claim', wording: 'guaranteed results', condition: 'Never.' }];
    expect(replyProblem('  ', 'B', rules)).toMatch(/Write the reply/);
    expect(replyProblem('Guaranteed results, always', 'B', rules)).toContain('GRD-T');
    expect(replyProblem('Thanks for this', 'B', rules)).toBeUndefined();
  });

  it('asks for a note and escalates an item once', () => {
    expect(escalationProblem({ escalationId: '' }, '  ')).toMatch(/Add a note/);
    expect(escalationProblem({ escalationId: '' }, 'Press line needed')).toBeUndefined();
    expect(escalationProblem({ escalationId: 'LES-001' }, 'Again')).toMatch(/already/);
  });

  it('counts the seconds from the press to the queue', () => {
    const item = { escalationId: 'LES-1', escalatedAt: '2026-08-13T10:00:00Z' };
    expect(secondsToQueue(item, [{ id: 'LES-1', openedAt: '2026-08-13T10:00:30Z' }])).toBe(30);
    expect(reachedQueueInTime(item, [{ id: 'LES-1', openedAt: '2026-08-13T10:01:00Z' }])).toBe(true);
    expect(reachedQueueInTime(item, [{ id: 'LES-1', openedAt: '2026-08-13T10:01:01Z' }])).toBe(false);
    expect(secondsToQueue(item, [])).toBeNull();
  });

  it('draws working hours at their edges, in UTC', () => {
    expect(isInWorkingHours('2026-08-12T09:00:00Z', HOURS)).toBe(true);
    expect(isInWorkingHours('2026-08-12T17:59:00Z', HOURS)).toBe(true);
    expect(isInWorkingHours('2026-08-12T18:00:00Z', HOURS)).toBe(false);
    expect(isInWorkingHours('2026-08-12T08:59:00Z', HOURS)).toBe(false);
    expect(isInWorkingHours('2026-08-08T12:00:00Z', HOURS)).toBe(false);
    expect(workingHoursLabel(HOURS)).toBe('Monday to Friday, 09:00 to 18:00 UTC');
  });

  it('averages only the counted messages', () => {
    const items = [
      { receivedAt: '2026-08-12T10:00:00Z', repliedAt: '2026-08-12T10:30:00Z' },
      { receivedAt: '2026-08-12T11:00:00Z', repliedAt: '2026-08-12T11:10:00Z' },
      { receivedAt: '2026-08-12T22:00:00Z', repliedAt: '2026-08-13T08:00:00Z' },
      { receivedAt: '2026-08-12T12:00:00Z', repliedAt: undefined },
    ];
    expect(responseSummary(items, HOURS)).toEqual({ averageMinutes: 20, counted: 2, excluded: 1 });
    expect(responseSummary(items, { ...HOURS, excludeOutOfHours: false })).toEqual({ averageMinutes: 213.33333333333334, counted: 3, excluded: 0 });
    expect(responseSummary([], HOURS)).toEqual({ averageMinutes: null, counted: 0, excluded: 0 });
  });
});

describe('the mounted page', () => {
  const pack = 'default';
  const db = getPackDB(pack);
  const edb = getEnterpriseDB(pack);
  const seed = getSocialSeed(pack);
  const creative = getChannelCreativeSeed(pack);
  const market = getBrandMarketSeed(pack);
  const listening = getListeningSeed(pack);

  const person = (role: AppRole) => db.stakeholders.find((s) => s.role === role)!;
  const manager = person('Campaign Manager');
  const brandManager = person('Brand Manager');
  const prManager = person('PR Manager');
  const held = db.brands.find((b) => manager.brandIds.includes(b.id) && businessModelOf(b.id, edb) === 'B2C')!;
  const missed = db.brands.find((b) => !manager.brandIds.includes(b.id))!;
  const shared = db.brands.find((b) => brandManager.brandIds.includes(b.id) && prManager.brandIds.includes(b.id))!;
  const scheduledOn = (brandId: string) =>
    seed.posts.find((p) => p.brandId === brandId && p.status === 'Scheduled' && p.scheduledAt.startsWith('2026-08'))!;
  const consumerAccount = seed.accounts.find((a) => a.brandId === held.id && a.channelId === 'consumer')!;
  const region = db.regions[0].id;
  /* An asset that clears every media check for a post on the consumer account. */
  const cleanAsset = offeredAssets(creative.assets, held.id).find(
    (a) => mediaProblems({ brandId: held.id, regionId: region, assetIds: [a.id], scheduledAt: `${FUTURE}T10:00:00Z` }, channelOf('consumer'), creative.assets).length === 0,
  )!;

  const view = {} as {
    posts: Collection<SocialPost>;
    inbox: Collection<InboxItem>;
    hours: Collection<WorkingHours>;
    assets: Collection<ManagedAsset>;
    rules: Collection<RuleRecord>;
    escalations: Collection<Escalation>;
    deliveries: Collection<AlertDelivery>;
    accounts: Collection<SocialAccount>;
  };

  function Probe() {
    view.posts = useCollection<SocialPost>(SOCIAL_COLLECTIONS.posts, seed.posts);
    view.inbox = useCollection<InboxItem>(SOCIAL_COLLECTIONS.inbox, seed.inbox);
    view.hours = useCollection<WorkingHours>(SOCIAL_COLLECTIONS.workingHours, seed.workingHours);
    view.accounts = useCollection<SocialAccount>(SOCIAL_COLLECTIONS.accounts, seed.accounts);
    view.assets = useCollection<ManagedAsset>(CREATIVE_COLLECTIONS.assets, creative.assets);
    view.rules = useCollection<RuleRecord>(BRAND_COLLECTIONS.rules, market.rules);
    view.escalations = useCollection<Escalation>(ESCALATION_QUEUE.escalations, listening.escalations);
    view.deliveries = useCollection<AlertDelivery>(ESCALATION_QUEUE.deliveries, listening.alertDeliveries);
    return null;
  }

  function ScopeTo({ scope, children }: { scope: Scope; children: ReactNode }) {
    const { setScope } = useScope();
    useEffect(() => setScope(scope), [scope, setScope]);
    return children;
  }

  const providers = (role: AppRole, children: ReactNode) => {
    localStorage.setItem('marcomm-role', role);
    return h(RoleProvider, null, h(ScopeProvider, null, h(DataProvider, null, h(TooltipProvider, null, children, h(Probe), h(SocialControls)))));
  };

  const mount = (path: string, role: AppRole = 'CMO', scope: Scope = {}) =>
    render(providers(role, h(MemoryRouter, { initialEntries: [path] }, h(ScopeTo, { scope, children: h(SocialPage) }))) as never);

  const pick = (label: string, option: string | RegExp) => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: option }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  const openTab = (name: string | RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
  const postOf = (id: string) => view.posts.records.find((p) => p.id === id)!;
  const itemOf = (id: string) => view.inbox.records.find((i) => i.id === id)!;

  const chip = (id: string) => screen.queryAllByTestId('calendar-post').find((c) => c.getAttribute('data-post-id') === id) as HTMLElement;
  const dayCell = (day: string) => screen.getAllByTestId('calendar-day').find((c) => c.getAttribute('data-day') === day) as HTMLElement;
  const dragTo = (postId: string, day: string) => {
    let carried = '';
    const dataTransfer = { setData: (_: string, value: string) => { carried = value; }, getData: () => carried };
    fireEvent.dragStart(chip(postId), { dataTransfer });
    fireEvent.dragOver(dayCell(day), { dataTransfer });
    fireEvent.drop(dayCell(day), { dataTransfer });
  };

  const inboxRow = (id: string) => screen.queryAllByTestId('social-inbox-row').find((r) => r.getAttribute('data-row-id') === id);

  beforeEach(() => {
    localStorage.clear();
    exportCsv.mockClear();
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows the active scope and says nothing is posted', () => {
    mount('/social', 'CMO', { brandId: held.id });
    expect(screen.getByText(new RegExp(`Scope: ${held.name}`))).toBeInTheDocument();
    expect(screen.getByText('Simulated: nothing is posted')).toBeInTheDocument();
    expect(screen.getByTestId('social-role-note')).toHaveTextContent('Read only');
  });

  it('filters the calendar by the active scope', () => {
    mount('/social', 'CMO', { brandId: held.id });
    const ids = screen.getAllByTestId('calendar-post').map((c) => c.getAttribute('data-post-id'));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(seed.posts.find((p) => p.id === id)?.brandId).toBe(held.id);
  });

  describe('FR-7.4.01 calendar', () => {
    it('switches between month and week and filters by channel', () => {
      mount('/social', 'Campaign Manager', { brandId: held.id });
      expect(screen.getByTestId('calendar-title')).toHaveTextContent('August 2026');
      expect(screen.getAllByTestId('calendar-day')).toHaveLength(42);

      openTab('Week');
      expect(screen.getAllByTestId('calendar-day')).toHaveLength(7);
      expect(screen.getByTestId('calendar-title')).toHaveTextContent('Aug 10 to Aug 16');

      click('Next week');
      expect(screen.getByTestId('calendar-title')).toHaveTextContent('Aug 17 to Aug 23');
      openTab('Month');

      const label = channelOf('reviews').label;
      click(label);
      expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
      const shown = screen.getAllByTestId('calendar-post').map((c) => c.getAttribute('data-post-id'));
      expect(shown.length).toBeGreaterThan(0);
      for (const id of shown) expect(seed.posts.find((p) => p.id === id)?.channelId).toBe('reviews');
      click('All');
      expect(screen.getAllByTestId('calendar-post').length).toBeGreaterThan(shown.length);
    });

    it('blocks a drop onto a past day and leaves the post where it was', () => {
      const post = scheduledOn(held.id);
      mount('/social', 'Campaign Manager', { brandId: held.id });
      dragTo(post.id, addDays(TODAY, -2));
      expect(postOf(post.id).scheduledAt).toBe(post.scheduledAt);
      expect(screen.getByRole('alert')).toHaveTextContent('That time has passed');
    });

    it('blocks a drop onto today once the post\'s time has gone', () => {
      const post = scheduledOn(held.id);
      mount('/social', 'Campaign Manager', { brandId: held.id });
      dragTo(post.id, TODAY);
      expect(postOf(post.id).scheduledAt).toBe(post.scheduledAt);
      expect(screen.getByRole('alert')).toHaveTextContent('That time has passed');
    });

    it('moves a post to a later day by drag and keeps its time', () => {
      const post = scheduledOn(held.id);
      mount('/social', 'Campaign Manager', { brandId: held.id });
      const day = addDays(TODAY, 5);
      expect(dayOf(post.scheduledAt)).not.toBe(day);
      dragTo(post.id, day);
      expect(postOf(post.id).scheduledAt).toBe(movedToDay(post.scheduledAt, day));
      expect(within(dayCell(day)).getAllByTestId('calendar-post').map((c) => c.getAttribute('data-post-id'))).toContain(post.id);
    });

    it('offers the same move on the keyboard, under the same block', () => {
      const post = scheduledOn(held.id);
      mount('/social', 'Campaign Manager', { brandId: held.id });
      expect(screen.getByText(/press Enter to pick a new date and time/)).toBeInTheDocument();

      fireEvent.click(chip(post.id));
      const past = addDays(TODAY, -3);
      type('New date', past);
      click('Move post');
      expect(within(screen.getByRole('dialog')).getByText(/That time has passed/)).toBeInTheDocument();
      expect(screen.getByLabelText('New date')).toHaveValue(past);
      expect(postOf(post.id).scheduledAt).toBe(post.scheduledAt);

      type('New date', FUTURE);
      type('New time', '16:45');
      click('Move post');
      expect(postOf(post.id).scheduledAt).toBe(`${FUTURE}T16:45:00Z`);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('lets nobody without the right drag a post, and leaves a published post alone', () => {
      holdEveryBrand('Campaign Manager');
      const other = scheduledOn(missed.id);
      const published = seed.posts.find((p) => p.brandId === held.id && p.status === 'Published' && p.scheduledAt.startsWith('2026-08'))!;

      mount('/social', 'Campaign Manager', { brandId: held.id });
      expect(chip(published.id)).toHaveAttribute('draggable', 'false');
      fireEvent.click(chip(published.id));
      expect(screen.queryByLabelText('New date')).not.toBeInTheDocument();
      expect(screen.getByText('A published post stays where it is.')).toBeInTheDocument();
      cleanup();

      /* SC-04: a brand the person does not hold is not on their calendar at all. */
      mount('/social', 'Campaign Manager', { brandId: missed.id });
      expect(document.body.textContent).not.toContain(other.id);
    });

    it('lets the CMO read the calendar without moving anything', () => {
      const post = scheduledOn(held.id);
      mount('/social', 'CMO', { brandId: held.id });
      expect(chip(post.id)).toHaveAttribute('draggable', 'false');
      dragTo(post.id, addDays(TODAY, 5));
      expect(postOf(post.id).scheduledAt).toBe(post.scheduledAt);
    });

    it('lists posts with sort, filter and a CSV export', () => {
      mount('/social', 'CMO', { brandId: held.id });
      openTab('List');
      const rows = seed.posts.filter((p) => p.brandId === held.id);
      expect(screen.getAllByTestId('social-posts-row')).toHaveLength(rows.length);
      click('Export CSV');
      const [file, csv] = exportCsv.mock.calls[0];
      expect(file).toBe('social-posts.csv');
      expect(csv).toHaveLength(rows.length);
      expect(csv[0]).toHaveProperty('Status');
    });
  });

  describe('FR-7.4.02 composer', () => {
    const open = () => mount('/social?tab=composer', 'Campaign Manager', { brandId: held.id });

    it('shows a preview for the channel, with a live character count', () => {
      open();
      expect(screen.getByTestId('post-preview')).toHaveAttribute('data-channel', 'consumer');
      expect(screen.getByTestId('character-count')).toHaveTextContent('0 of 280 characters');
      type('Post copy', 'Hello');
      expect(screen.getByTestId('character-count')).toHaveTextContent('5 of 280 characters');
      expect(within(screen.getByTestId('post-preview')).getByText('Hello')).toBeInTheDocument();

      pick('Account', new RegExp(channelOf('creators').label));
      expect(screen.getByTestId('post-preview')).toHaveAttribute('data-channel', 'creators');
      expect(screen.getByTestId('character-count')).toHaveTextContent('5 of 2200 characters');
    });

    it('blocks a paid post with no disclosure tag and writes nothing, until the tag is set', () => {
      open();
      pick('Post kind', 'Paid');
      type('Post copy', 'A clean paid post.');
      fireEvent.click(screen.getByRole('checkbox', { name: cleanAsset.name }));
      click('Schedule post');

      expect(view.posts.records).toHaveLength(seed.posts.length);
      expect(screen.getByRole('alert')).toHaveTextContent('needs a disclosure tag');
      expect(screen.getByLabelText('Post copy')).toHaveValue('A clean paid post.');

      pick('Disclosure tag', 'Ad');
      expect(within(screen.getByTestId('post-preview')).getByTestId('preview-disclosure')).toHaveTextContent('Ad');
      click('Schedule post');
      expect(view.posts.records).toHaveLength(seed.posts.length + 1);
      expect(view.posts.records[0]).toMatchObject({
        status: 'Scheduled', kind: 'paid', disclosureTag: 'ad', disclosureReview: 'Awaiting review', simulated: true,
        accountId: consumerAccount.id, assetIds: [cleanAsset.id],
      });
    });

    it('cannot schedule the seeded paid draft until it carries a tag', () => {
      const draft = seed.posts.find((p) => p.brandId === held.id && p.kind === 'paid' && p.status === 'Draft' && !p.disclosureTag)!;
      mount(`/social?tab=composer&post=${draft.id}`, 'Campaign Manager', { brandId: held.id });
      click('Schedule post');
      expect(postOf(draft.id).status).toBe('Draft');
      expect(screen.getByRole('alert')).toHaveTextContent('needs a disclosure tag');
    });

    it('blocks a post scheduled in a past time', () => {
      open();
      type('Post copy', 'A late post.');
      fireEvent.click(screen.getByRole('checkbox', { name: cleanAsset.name }));
      type('Date', addDays(TODAY, -1));
      click('Schedule post');
      expect(view.posts.records).toHaveLength(seed.posts.length);
      expect(screen.getByRole('alert')).toHaveTextContent('That time has passed');
    });

    it('blocks prohibited wording and names the rule', () => {
      open();
      fireEvent.click(screen.getByRole('checkbox', { name: cleanAsset.name }));
      type('Post copy', 'We offer guaranteed results.');
      click('Schedule post');
      expect(view.posts.records).toHaveLength(seed.posts.length);
      expect(screen.getByRole('alert')).toHaveTextContent('Rule GRD-001 bars "guaranteed results"');
    });

    it('reads the live rule library, so a rule written after the page loaded binds', () => {
      open();
      fireEvent.click(screen.getByRole('checkbox', { name: cleanAsset.name }));
      type('Post copy', 'A miracle formula.');
      act(() => { view.rules.createIn({ id: 'GRD-LIVE', brandId: '', type: 'Prohibited claim', wording: 'miracle formula', condition: 'Never.' }); });
      click('Schedule post');
      expect(view.posts.records).toHaveLength(seed.posts.length);
      expect(screen.getByRole('alert')).toHaveTextContent('Rule GRD-LIVE');
    });

    const picker = () => within(screen.getByTestId('media-picker'));

    it('never offers an expired or held asset', () => {
      const bad = (a: ManagedAsset) => a.status !== 'Approved' || a.expiryDate < TODAY;
      const brandId = creative.assets.find((a) => bad(a) && manager.brandIds.includes(a.brandId))!.brandId;
      const unavailable = creative.assets.filter((a) => a.brandId === brandId && bad(a));
      expect(new Set(unavailable.map((a) => a.status)).size).toBeGreaterThan(1);

      mount('/social?tab=composer', 'Campaign Manager', { brandId });
      for (const asset of unavailable) expect(picker().queryByText(asset.name)).not.toBeInTheDocument();
      for (const asset of brandAssets(creative.assets, brandId)) expect(picker().getByText(asset.name)).toBeInTheDocument();
    });

    it('drops an asset the moment it lapses, and blocks a post that still carries it', () => {
      open();
      type('Post copy', 'With media.');
      fireEvent.click(screen.getByRole('checkbox', { name: cleanAsset.name }));
      act(() => { view.assets.updateIn(cleanAsset.id, { status: 'Expired' }); });
      expect(picker().queryByText(cleanAsset.name)).not.toBeInTheDocument();
      click('Schedule post');
      expect(view.posts.records).toHaveLength(seed.posts.length);
      expect(screen.getByRole('alert')).toHaveTextContent(`${cleanAsset.name} cannot be used`);
    });

    it('blocks a post over the channel limit and one missing required media', () => {
      open();
      type('Post copy', 'x'.repeat(281));
      click('Schedule post');
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('1 over the 280 limit');
      expect(alert).toHaveTextContent('needs at least one image or video');
      expect(view.posts.records).toHaveLength(seed.posts.length);
    });

    it('saves a loose draft that the schedule gate would stop', () => {
      open();
      pick('Post kind', 'Paid');
      type('Post copy', 'Work in progress');
      click('Save draft');
      expect(view.posts.records[0]).toMatchObject({ status: 'Draft', kind: 'paid', disclosureTag: '' });
    });

    it('closes for a role with no account in scope', () => {
      mount('/social?tab=composer', 'CMO');
      expect(screen.getByText('No account to post from in this scope')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'New post' })).not.toBeInTheDocument();
    });

    it('offers only the brands the manager holds', () => {
      open();
      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Account' }), { key: 'ArrowDown' });
      const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
      expect(offered.length).toBeGreaterThan(0);
      for (const label of offered) expect(label).toContain(held.name);
    });
  });

  describe('the creative team', () => {
    const agency = agencyScopeForRole(db, 'Agency User')!;

    it('confines an agency user to assigned campaigns, with no inbox or report', () => {
      mount('/social?tab=inbox', 'Agency User');
      expect(screen.queryByRole('tab', { name: /Inbox/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'Engagement report' })).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Calendar' })).toHaveAttribute('aria-selected', 'true');
      for (const c of screen.getAllByTestId('calendar-post')) {
        const post = seed.posts.find((p) => p.id === c.getAttribute('data-post-id'))!;
        expect(agency.campaignIds.has(post.campaignId)).toBe(true);
        expect(c).toHaveAttribute('draggable', 'false');
      }
    });

    it('keeps an agency user out of unassigned posts and scheduled ones', () => {
      const outside = seed.posts.find((p) => p.status === 'Draft' && !agency.campaignIds.has(p.campaignId) && p.kind === 'organic')!;
      mount(`/social?tab=composer&post=${outside.id}`, 'Agency User');
      expect(screen.getByLabelText('Post copy')).toHaveValue('');
      cleanup();

      const scheduled = seed.posts.find((p) => p.status === 'Scheduled' && agency.campaignIds.has(p.campaignId))!;
      mount(`/social?tab=composer&post=${scheduled.id}`, 'Agency User');
      expect(screen.getByText('This post is read only for you.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
      expect(postIsLocked({ status: 'Draft' }, agency)).toBe(false);
      expect(postIsLocked({ status: 'Scheduled' }, null)).toBe(false);
      expect(postIsLocked({ status: 'Published' }, null)).toBe(true);
    });

    it('lets an agency user draft on an assigned campaign but not schedule', () => {
      mount('/social?tab=composer', 'Agency User');
      expect(screen.queryByRole('button', { name: 'Schedule post' })).not.toBeInTheDocument();
      type('Post copy', 'A creative draft.');
      click('Save draft');
      expect(view.posts.records).toHaveLength(seed.posts.length);
      expect(screen.getByRole('alert')).toHaveTextContent('assigned campaigns');

      fireEvent.keyDown(screen.getByRole('combobox', { name: 'Campaign' }), { key: 'ArrowDown' });
      const offered = screen.getAllByRole('option');
      for (const option of offered) {
        expect(db.campaigns.some((c) => c.name === option.textContent && agency.campaignIds.has(c.id))).toBe(true);
      }
      fireEvent.click(offered[0]);
      click('Save draft');
      expect(view.posts.records[0]).toMatchObject({ status: 'Draft', copy: 'A creative draft.' });
    });
  });

  describe('FR-7.4.03 inbox', () => {
    const prItem = seed.inbox.find((i) => i.brandId === shared.id && i.assignedTo === prManager.id && !i.repliedAt)!;
    const open = () => seed.inbox.find((i) => i.brandId === shared.id && i.assignedTo === '' && !i.repliedAt)!;

    it('hides an item assigned to the PR Manager from the Brand Manager\'s default view', () => {
      mount('/social?tab=inbox', 'Brand Manager', { brandId: shared.id });
      expect(inboxRow(prItem.id)).toBeUndefined();
      expect(screen.getByTestId('inbox-hidden')).toHaveTextContent(/assigned to other people/);

      openTab('All items');
      expect(inboxRow(prItem.id)).toBeDefined();
    });

    it('shows it to the PR Manager, who holds it', () => {
      mount('/social?tab=inbox', 'PR Manager', { brandId: shared.id });
      expect(inboxRow(prItem.id)).toBeDefined();
    });

    it('offers no all-items view outside the community manager role', () => {
      mount('/social?tab=inbox', 'CMO', { brandId: shared.id });
      expect(screen.queryByRole('tab', { name: 'All items' })).not.toBeInTheDocument();
      expect(inboxRow(prItem.id)).toBeUndefined();
      expect(screen.getByTestId('inbox-hidden')).toHaveTextContent('belongs to the community manager');
    });

    it('shows channel, sentiment, assignee and timer in one list, with CSV', () => {
      mount('/social?tab=inbox', 'PR Manager', { brandId: shared.id });
      openTab('All items');
      const item = seed.inbox.find((i) => i.brandId === shared.id)!;
      const row = within(inboxRow(item.id) as HTMLElement);
      expect(row.getByText(item.handle)).toBeInTheDocument();
      expect(row.getByText(item.sentiment)).toBeInTheDocument();
      expect(row.getByText(channelOf(item.channelId).label)).toBeInTheDocument();
      expect(row.getByTestId('inbox-timer')).toHaveTextContent(inboxTimer(item).label);

      click('Export CSV');
      const [, rows] = exportCsv.mock.calls[0];
      expect(rows).toHaveLength(seed.inbox.filter((i) => i.brandId === shared.id).length);
      expect(rows[0]).toHaveProperty('Sentiment');
    });

    it('assigning an item takes it out of the assigner\'s default view', () => {
      const item = open();
      mount('/social?tab=inbox', 'Brand Manager', { brandId: shared.id });
      click(`Open ${item.handle}`);
      pick('Assigned to', prManager.name);
      expect(itemOf(item.id).assignedTo).toBe(prManager.id);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      expect(inboxRow(item.id)).toBeUndefined();
    });

    it('records a simulated reply and stops the timer, and holds a reply to the wording rules', () => {
      const item = open();
      mount('/social?tab=inbox', 'Brand Manager', { brandId: shared.id });
      click(`Open ${item.handle}`);

      click('Send reply');
      expect(screen.getByText('Write the reply.')).toBeInTheDocument();
      type('Reply', 'You get guaranteed results.');
      click('Send reply');
      expect(screen.getByText(/Rule GRD-001/)).toBeInTheDocument();
      expect(itemOf(item.id).repliedAt).toBeUndefined();

      type('Reply', 'Thanks, we are on it.');
      click('Send reply');
      expect(itemOf(item.id)).toMatchObject({ replyText: 'Thanks, we are on it.', repliedBy: brandManager.id });
      expect(within(screen.getByTestId('inbox-reply')).getByText(/Simulated/)).toBeInTheDocument();
    });

    it('moves a timer on only through the Administration control, and it turns red past target', () => {
      const item = open();
      mount('/social?tab=inbox', 'Brand Manager', { brandId: shared.id });
      const steps = Math.ceil(inboxTimer(item).remainingMinutes / 30) + 1;
      /* ADMIN-002: the timer moves from Administration > Demo controls. */
      const group = within(screen.getByRole('group', { name: 'Social publishing' }));
      fireEvent.keyDown(group.getByRole('combobox', { name: 'Inbox item' }), { key: 'ArrowDown' });
      fireEvent.click(screen.getByRole('option', { name: `${item.handle} (${item.id})` }));
      for (let i = 0; i < steps; i += 1) {
        fireEvent.click(group.getByRole('button', { name: /Simulate 30 minutes passing on the inbox/ }));
        fireEvent.click(within(screen.getByTestId('decision-confirm')).getByRole('button', { name: 'Move' }));
      }
      click(`Open ${item.handle}`);
      expect(within(screen.getByRole('dialog', { name: item.handle })).getByTestId('inbox-timer')).toHaveAttribute('data-red', 'true');
      expect(screen.getByText(/Timer moved on/)).toBeInTheDocument();
    });

    it('keeps a brand the manager does not hold out of the inbox', () => {
      const other = db.brands.find((b) => !brandManager.brandIds.includes(b.id))!;
      const item = seed.inbox.find((i) => i.brandId === other.id && !i.repliedAt)!;
      mount('/social?tab=inbox', 'Brand Manager', { brandId: other.id });
      expect(screen.queryByRole('button', { name: `Open ${item.handle}` })).not.toBeInTheDocument();
    });
  });

  describe('FR-7.4.04 escalation', () => {
    const item = seed.inbox.find((i) => i.brandId === shared.id && !i.repliedAt && i.assignedTo === '')!;

    /* Both pages under one store, so the queue is read exactly as /listening reads it. */
    const mountBoth = (role: AppRole) =>
      render(providers(role, [
        h('div', { key: 'social', 'data-testid': 'social-side' }, h(MemoryRouter, { initialEntries: ['/social?tab=inbox'] }, h(ScopeTo, { scope: { brandId: shared.id }, children: h(SocialPage) }))),
        h('div', { key: 'queue', 'data-testid': 'queue-side' }, h(MemoryRouter, { initialEntries: ['/listening?tab=escalations'] }, h(ListeningPage))),
      ]) as never);

    it('needs a note', () => {
      mount('/social?tab=inbox', 'Brand Manager', { brandId: shared.id });
      click(`Open ${item.handle}`);
      click('Escalate to corporate communications');
      expect(screen.getByText('Add a note for corporate communications.')).toBeInTheDocument();
      expect(view.escalations.records).toHaveLength(listening.escalations.length);
      expect(itemOf(item.id).escalationId).toBe('');
    });

    it('lands in the /listening queue at once, with the note and a timer, and only once', () => {
      mountBoth('Brand Manager');
      const queue = within(screen.getByTestId('queue-side'));
      const social = within(screen.getByTestId('social-side'));
      const before = queue.getAllByTestId('escalation-card').length;

      fireEvent.click(social.getByRole('button', { name: `Open ${item.handle}` }));
      const dialog = within(screen.getByRole('dialog'));
      fireEvent.change(dialog.getByLabelText('Note for corporate communications'), { target: { value: 'A journalist has picked this up.' } });
      fireEvent.click(dialog.getByRole('button', { name: 'Escalate to corporate communications' }));

      /* The same render: no wait, so well inside the minute. */
      expect(queue.getAllByTestId('escalation-card')).toHaveLength(before + 1);
      const card = queue.getByText(`${item.kind === 'comment' ? 'Comment' : 'Message'} from ${item.handle}`).closest('[data-testid="escalation-card"]') as HTMLElement;
      expect(within(card).getByText(/A journalist has picked this up\./)).toBeInTheDocument();
      expect(within(card).getByTestId('escalation-timer')).toHaveTextContent('2h 00m left');

      const record = view.escalations.records[0];
      expect(record).toMatchObject({ routedTo: 'Corporate communications', postIds: [item.id], brandIds: [shared.id] });
      expect(view.escalations.records).toHaveLength(listening.escalations.length + 1);
      expect(view.deliveries.records[0]).toMatchObject({ kind: 'escalation', escalationId: record.id, simulated: true });

      const updated = itemOf(item.id);
      expect(updated).toMatchObject({ escalationId: record.id, escalationNote: 'A journalist has picked this up.' });
      expect(reachedQueueInTime(updated, view.escalations.records)).toBe(true);

      expect(dialog.getByTestId('escalation-status')).toHaveTextContent('0 seconds after escalation');
      expect(dialog.queryByRole('button', { name: 'Escalate to corporate communications' })).not.toBeInTheDocument();
      /* WF-009: the link opens the record itself, not just the queue. */
      expect(dialog.getByRole('link', { name: `Open ${record.id} in the communications queue` }))
        .toHaveAttribute('href', `${ESCALATION_QUEUE.link}&escalation=${record.id}`);
    });

    it('shows the queue\'s answer back in the inbox', () => {
      mount('/social?tab=inbox', 'Brand Manager', { brandId: shared.id });
      click(`Open ${item.handle}`);
      type('Note for corporate communications', 'Needs a line.');
      click('Escalate to corporate communications');
      const record = view.escalations.records[0];
      act(() => { view.escalations.updateIn(record.id, { respondedAt: DEMO_NOW_ISO }); });
      expect(screen.getByTestId('escalation-status')).toHaveTextContent('Responded in');
    });
  });

  describe('FR-7.4.05 engagement report', () => {
    const scoped = {
      posts: seed.posts.filter((p) => p.brandId === held.id),
      inbox: seed.inbox.filter((i) => i.brandId === held.id),
    };
    const hours = seed.workingHours[0];
    const on = engagementReport(scoped.posts, scoped.inbox, hours, 30);
    const off = engagementReport(scoped.posts, scoped.inbox, { ...hours, excludeOutOfHours: false }, 30);
    const tile = (name: string) => screen.getAllByTestId('governed-tile').find((t) => within(t).queryByRole('button', { name: new RegExp(name) })) as HTMLElement;

    it('changes the response time with the working hours setting', () => {
      holdEveryBrand('Brand Manager');
      mount('/social?tab=report', 'Brand Manager', { brandId: held.id });
      expect(tile('Response time')).toHaveTextContent(fmtMinutes(on.response.averageMinutes!));
      expect(screen.getByTestId('response-basis')).toHaveTextContent(`${on.response.excluded} messages received outside working hours are left out`);

      fireEvent.click(screen.getByRole('switch', { name: /outside working hours/ }));
      expect(view.hours.records[0].excludeOutOfHours).toBe(false);
      expect(tile('Response time')).toHaveTextContent(fmtMinutes(off.response.averageMinutes!));
      expect(screen.getByTestId('response-basis')).toHaveTextContent('are included');
      expect(off.response.averageMinutes).not.toBe(on.response.averageMinutes);
    });

    it('shows reach and engagement with unit, period, refresh and source, to one decimal', () => {
      mount('/social?tab=report', 'CMO', { brandId: held.id });
      expect(tile('Reach')).toHaveTextContent(on.reach.toLocaleString('en-US'));
      expect(tile('Reach')).toHaveTextContent('per individual');
      expect(tile('Engagement rate')).toHaveTextContent(`${(on.engagementRate * 100).toFixed(1)}%`);
      for (const name of ['Reach', 'Engagement rate', 'Response time']) {
        expect(tile(name)).toHaveTextContent('Period:');
        expect(tile(name)).toHaveTextContent('Last refresh:');
        expect(tile(name)).toHaveTextContent('Seeded demo data, simulated accounts');
      }
      expect(screen.getByRole('switch', { name: /outside working hours/ })).toBeDisabled();
    });

    it('breaks the figures down by channel, with top posts and CSV', () => {
      mount('/social?tab=report', 'CMO', { brandId: held.id });
      expect(screen.getAllByTestId('social-report-row')).toHaveLength(on.rows.length);
      expect(screen.getAllByTestId('top-posts')).toHaveLength(topPostsByChannel(scoped.posts, 30).length);
      click('Export CSV');
      const [, rows] = exportCsv.mock.calls[0];
      expect(rows).toHaveLength(on.rows.length);
      expect(rows[0]).toHaveProperty('Engagement rate');
    });
  });

  describe('accounts and disclosures', () => {
    it('reads B2B as networks and communities and B2C as consumer social, reviews and creators', () => {
      const b2b = db.brands.find((b) => businessModelOf(b.id, edb) === 'B2B')!;
      mount('/social?tab=accounts', 'CMO', { brandId: b2b.id });
      expect(screen.getAllByTestId('social-accounts-row')).toHaveLength(2);
      expect(screen.getAllByText('Professional network').length).toBeGreaterThan(0);
      expect(screen.queryByText('Reviews')).not.toBeInTheDocument();
      expect(screen.getByText('Shared governance')).toBeInTheDocument();
      expect(screen.getAllByTestId('social-segments-row').length).toBeGreaterThan(0);
      cleanup();
      mount('/social?tab=accounts', 'CMO', { brandId: held.id });
      expect(screen.getAllByTestId('social-accounts-row')).toHaveLength(3);
      expect(screen.queryByText('Professional network')).not.toBeInTheDocument();
    });

    it('says when nobody holds a brand, rather than inventing a right', () => {
      const bare = db.brands.find((b) => brandHolders(db.stakeholders, b.id, SOCIAL_MANAGER_ROLES).length === 0)!;
      mount('/social?tab=accounts', 'CMO', { brandId: bare.id });
      expect(screen.getAllByText('Vacant').length).toBeGreaterThan(0);
    });

    it('lets legal clear a tag and return a post, and nobody else', () => {
      const queue = disclosureQueue(seed.posts).filter((p) => p.brandId === held.id);
      const clearable = queue.find((p) => canClearDisclosure(p))!;
      const untagged = queue.find((p) => !p.disclosureTag)!;

      mount('/social?tab=disclosures', 'Legal/Compliance Reviewer', { brandId: held.id });
      expect(screen.getByRole('button', { name: `Clear disclosure on ${untagged.id}` })).toBeDisabled();

      click(`Clear disclosure on ${clearable.id}`);
      expect(postOf(clearable.id).disclosureReview).toBe('Cleared');

      click(`Return ${clearable.id}`);
      click('Return to draft');
      expect(screen.getByText('Say what has to change.')).toBeInTheDocument();
      type('What has to change', 'Use the paid partnership tag.');
      click('Return to draft');
      expect(postOf(clearable.id)).toMatchObject({ status: 'Draft', disclosureReview: 'Returned', reviewNote: 'Use the paid partnership tag.' });

      cleanup();
      mount('/social?tab=disclosures', 'Campaign Manager', { brandId: held.id });
      expect(screen.queryByRole('button', { name: `Clear disclosure on ${clearable.id}` })).not.toBeInTheDocument();
    });
  });

  it('turns a full post through the composer onto the calendar', () => {
    mount('/social?tab=composer', 'Campaign Manager', { brandId: held.id });
    type('Post copy', 'Straight through.');
    fireEvent.click(screen.getByRole('checkbox', { name: cleanAsset.name }));
    type('Date', FUTURE);
    click('Schedule post');
    const created = view.posts.records[0];
    expect(created).toMatchObject({ status: 'Scheduled', copy: 'Straight through.', disclosureReview: 'Not needed' });
    expect(dayOf(created.scheduledAt)).toBe(FUTURE);
    expect(chip(created.id)).toBeDefined();
  });
});
