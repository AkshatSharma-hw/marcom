/**
 * Final round on Meridian (cpg): assets, social and headless content.
 *
 * SOC-003 Silk Hair posts carry Silk Hair media, SOC-011 per-brand reply templates,
 * SOC-014 an asset approved in /dam reaches the composer and retiring it names the post,
 * DAM-005 structured rights and video fields (and the type on /assets), DAM-007 "Request
 * retirement" and "Past use", ASSET-007 "Meridian, corporate" and thumbnails by use,
 * LOC-002 the seeded India item and hi-IN, WF-008 and DXP-007 the SEO Manager's search
 * tiles, SHELL-003 one "Assets" item. Each block proves the entry's Check as the people it names.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

import { AppSidebar } from '@/components/layout/AppSidebar';
import { thumbnailUseOf } from '@/components/assets/assetFormats';
import { routablePeople } from '@/data/enterprise/access';
import { socialAccountIdsOf } from '@/data/enterprise/accessProfiles';
import { ASSET_RETIRE_ASK_PREFIX } from '@/data/enterprise/assetNotices';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, corporateAssetLabel, getChannelCreativeSeed } from '@/data/enterprise/channelCreative';
import {
  assetFromDraft, canRequestRetirement, contentFromDraft, emptyAssetDraft, validateAssetDraft, type DamAsset,
} from '@/data/enterprise/dam';
import { getDxpSeed, searchDataOf, searchTiles } from '@/data/enterprise/dxp';
import { LOCALIZATION_COLLECTIONS, getLocalizationSeed, type TranslationTask } from '@/data/enterprise/localization';
import {
  SOCIAL_COLLECTIONS, canRespond, channelOf, getSocialSeed, postsUsingAsset, replyProblem, replyTemplatesFor,
  type SocialActor, type SocialPost,
} from '@/data/enterprise/social';
import { getPackDB } from '@/data/seed';
import type { AppRole, Asset, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { NAV_LABELS } from '@/lib/navLabels';
import { canSeeNav } from '@/lib/rbac';
import { noticeRoute } from '@/lib/notify';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AssetLibrary from '@/pages/AssetLibrary';
import DamPage from '@/pages/DamPage';
import DxpPage from '@/pages/DxpPage';
import LocalizationPage from '@/pages/LocalizationPage';
import SocialPage from '@/pages/SocialPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const PACK = 'cpg';
const db = getPackDB(PACK);
const people = routablePeople(PACK);
const named = (name: string) => {
  const found = people.find((p) => p.name === name);
  if (!found) throw new Error(`No ${name} on Meridian`);
  return found;
};
const withRole = (role: string) => {
  const found = people.find((p) => p.role === role);
  if (!found) throw new Error(`No ${role} on Meridian`);
  return found;
};
const MANAGER = named('Social Media Manager, Meridian');
const SPECIALIST = named('Social Media Specialist, Meridian');
const DESIGNER = named('Graphic Designer, Enterprise Marketing');
const CONTENT_LEAD = named('Content Lead, Enterprise Marketing');
const BM_BPC = named('Brand Manager, Beauty & Personal Care');
const RML = named('Regional Marketing Lead, India');
const SEO_M = named('SEO Manager, Brand Websites');
const POS = withRole('POS Material Designer');
const brandId = (name: string) => db.brands.find((b) => b.name === name)?.id as string;
const SD = brandId('Sparkle Dish');
const SH = brandId('Silk Hair');
const HT = brandId('Hearth Tea');

const social = getSocialSeed(PACK);
const register = getChannelCreativeSeed(PACK).assets as DamAsset[];
const rules = getBrandMarketSeed(PACK).rules;
const account = (handle: string) => social.accounts.find((a) => a.handle === handle) as (typeof social.accounts)[number];
const actorOf = (p: (typeof people)[number]): SocialActor =>
  ({ id: p.id, role: p.role as AppRole, brandIds: p.brandIds, accountIds: socialAccountIdsOf(p.id, PACK), name: p.name });

const mountAs = (Page: Parameters<typeof mountPage>[0], path: string, who: { id: string; role: string }, scope: object = {}) => {
  cleanup();
  localStorage.setItem('marcomm-scope', JSON.stringify(scope));
  localStorage.setItem('marcomm-user', who.id);
  return mountPage(Page, path, who.role as AppRole);
};
const pick = (label: string, option: string | RegExp, root: HTMLElement = document.body) => {
  fireEvent.keyDown(within(root).getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const pickAccount = (handle: string) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Account' }), { key: 'ArrowDown' });
  fireEvent.click(screen.getAllByRole('option').find((o) => (o.textContent ?? '').endsWith(`, ${handle}`)) as HTMLElement);
};
const bellOf = (id: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === id);

beforeAll(() => {
  installPageStubs();
  localStorage.clear();
});
afterAll(() => {
  cleanup();
  localStorage.clear();
});

it('runs on Meridian', () => expect(activeDemoPackId()).toBe(PACK));

describe('SOC-003: Silk Hair posts carry a Silk Hair asset cleared for social', () => {
  it('the Silk Hair pack shot is cleared for social with a dated right, and every scheduled Silk Hair post that needs media has it', () => {
    const packshot = register.find((a) => a.name === 'silk-hair-repair-duo-packshot.png') as DamAsset;
    expect(packshot).toMatchObject({ brandId: SH, status: 'Approved' });
    expect(packshot.channelKinds).toContain('social');
    expect(packshot.expiryDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const silk = social.posts.filter((p) => p.brandId === SH && channelOf(p.channelId).mediaRequired);
    const scheduled = silk.filter((p) => p.status === 'Scheduled');
    expect(scheduled).toHaveLength(4);
    for (const post of scheduled) {
      expect(post.assetIds.length, post.id).toBeGreaterThan(0);
      for (const id of post.assetIds) expect(register.find((a) => a.id === id)?.name, post.id).toMatch(/^silk-hair-/);
    }
    /* No seeded post outside Hearth Tea uses the Hearth Tea label close-up. */
    const label = register.find((a) => a.name === 'hearth-tea-zero-sugar-label-closeup.jpg') as DamAsset;
    expect(social.posts.filter((p) => p.assetIds.includes(label.id)).every((p) => p.brandId === HT)).toBe(true);
  });

  it('as Social Media Manager, the @silkhair picker offers only Silk Hair media with full rights dates', () => {
    mountAs(SocialPage, '/social?tab=composer', MANAGER);
    pickAccount('@silkhair');
    const rows = within(screen.getByTestId('media-picker')).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(rows.some((r) => r.includes('silk-hair-repair-duo-packshot.png'))).toBe(true);
    for (const row of rows) {
      expect(row).toMatch(/silk-hair-/);
      expect(row).toMatch(/rights to [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    }
  });
});

describe('SOC-011: per-brand reply templates in the social inbox', () => {
  it('each brand has its own templates, and every one passes the reply wording check', () => {
    const sparkle = replyTemplatesFor(SD, PACK);
    const silk = replyTemplatesFor(SH, PACK);
    expect(sparkle.map((t) => t.text)).toContain('Sorry about the leaking pump. Please DM us your batch code and we will replace it.');
    expect(sparkle.map((t) => t.id)).not.toEqual(silk.map((t) => t.id));
    expect(silk.some((t) => t.text.includes('Silk Hair'))).toBe(true);
    for (const brand of db.brands) {
      const templates = replyTemplatesFor(brand.id, PACK);
      expect(templates.length, brand.name).toBeGreaterThan(0);
      for (const t of templates) expect(replyProblem(t.text, brand.id, rules), `${brand.name} ${t.label}`).toBeUndefined();
    }
  });

  const managerItem = social.inbox.find((i) => i.brandId === SD && !i.repliedAt && canRespond(actorOf(MANAGER), i.brandId, i.accountId));

  it('as Social Media Manager: a Sparkle Dish item offers the Sparkle Dish templates and sends the chosen one', () => {
    const item = managerItem;
    if (!item) throw new Error('no open Sparkle Dish item for the manager');
    mountAs(SocialPage, '/social?tab=inbox', MANAGER);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'All items' }));
    fireEvent.click(screen.getAllByRole('button', { name: `Open ${item.handle}` })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Reply template' }), { key: 'ArrowDown' });
    const offered = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    expect(offered).toEqual(['None', ...replyTemplatesFor(SD, PACK).map((t) => t.label)]);
    fireEvent.click(screen.getByRole('option', { name: 'Leaking pump' }));
    expect(within(dialog).getByLabelText('Reply')).toHaveValue('Sorry about the leaking pump. Please DM us your batch code and we will replace it.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send reply' }));
    const stored = storedRows<{ id: string; replyText?: string }>(SOCIAL_COLLECTIONS.inbox).find((i) => i.id === item.id);
    expect(stored?.replyText).toBe('Sorry about the leaking pump. Please DM us your batch code and we will replace it.');
  });

  it('as Social Media Specialist: an item on a held account offers that brand\'s templates', () => {
    /* Another item than the one the manager just answered. */
    const item = social.inbox.find((i) => i.id !== managerItem?.id && i.handle !== managerItem?.handle && !i.repliedAt && !i.assignedTo
      && canRespond(actorOf(SPECIALIST), i.brandId, i.accountId));
    if (!item) throw new Error('no open item for the specialist');
    mountAs(SocialPage, '/social?tab=inbox', SPECIALIST);
    const allItems = screen.queryByRole('tab', { name: 'All items' });
    if (allItems) fireEvent.mouseDown(allItems);
    fireEvent.click(screen.getAllByRole('button', { name: `Open ${item.handle}` })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Reply template' }), { key: 'ArrowDown' });
    expect(screen.getAllByRole('option').map((o) => o.textContent ?? '').slice(1)).toEqual(replyTemplatesFor(item.brandId, PACK).map((t) => t.label));
  });
});

/* SOC-014 runs in order: each step reads the store the step before wrote. */
describe('SOC-014: an asset approved in Asset operations is attachable in the composer', () => {
  const NEW_ID = 'AST-021';
  const FILE = 'g4-silk-one-wash-key-visual.jpg';
  const draft = {
    ...emptyAssetDraft(SH),
    name: FILE,
    kind: 'Social asset' as const,
    markets: ['REG-IN', 'REG-US'],
    channelKinds: ['social'],
    noClaim: true,
    usageRights: 'Paid and organic social',
    rightsHolder: 'Meridian Consumer Group',
    rightsTerritory: 'India, United States',
    expiryDate: '2027-09-30',
  };
  const uploaded: DamAsset = { ...assetFromDraft(draft, DESIGNER.id, '2026-10-31T09:00:00.000Z'), id: NEW_ID };
  const card = {
    id: NEW_ID, filename: FILE, mediaType: 'image', brandId: SH, status: 'Cataloged', rightsExpiry: draft.expiryDate,
    createdAt: '2026-10-31T09:00:00.000Z', updatedAt: '2026-10-31T09:00:00.000Z',
  } as Asset;
  let postId = '';

  it('1. Before approval the composer does not offer it', () => {
    localStorage.clear();
    storeRows(CREATIVE_COLLECTIONS.assets, [...register, uploaded]);
    storeRows('assets', [...db.assets, card]);
    mountAs(SocialPage, '/social?tab=composer', MANAGER);
    pickAccount('@silkhair');
    expect(within(screen.getByTestId('media-picker')).queryByLabelText(FILE)).toBeNull();
  });

  it('2. As Graphic Designer it is submitted; as Brand Manager, Beauty & Personal Care it is approved in /dam', async () => {
    mountAs(AssetLibrary, '/assets', DESIGNER, { brandId: SH });
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    const row = screen.getByRole('link', { name: FILE }).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(within(row).getByText('Pending approval')).toBeInTheDocument());

    mountAs(DamPage, '/dam?tab=approval', BM_BPC, { brandId: SH });
    fireEvent.click(await screen.findByRole('button', { name: `Decide ${NEW_ID}` }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === NEW_ID)?.status).toBe('Approved'));
  });

  it('3. As Social Media Manager on @silkhair, the Media list offers it; the saved post carries its id', () => {
    mountAs(SocialPage, '/social?tab=composer', MANAGER);
    pickAccount('@silkhair');
    const picker = screen.getByTestId('media-picker');
    fireEvent.click(within(picker).getByLabelText(FILE));
    fireEvent.change(screen.getByLabelText('Post copy'), { target: { value: 'One wash, one routine: Silk Hair Repair.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const post = storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts).find((p) => p.assetIds.includes(NEW_ID));
    expect(post).toMatchObject({ accountId: account('@silkhair').id, brandId: SH });
    postId = post?.id ?? '';
    expect(postId).toMatch(/^SPO-/);
  });

  it('4. Scheduled, then as the DAM manager "Retire AST-021?" lists the post', async () => {
    const posts = storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts);
    storeRows(SOCIAL_COLLECTIONS.posts, posts.map((p) => (p.id === postId ? { ...p, status: 'Scheduled', scheduledAt: '2026-11-09T10:00:00Z' } : p)));
    expect(postsUsingAsset(storedRows<SocialPost>(SOCIAL_COLLECTIONS.posts), social.accounts, NEW_ID))
      .toEqual([`${postId} @silkhair, Scheduled for Nov 9, 2026`]);

    mountAs(DamPage, `/dam?asset=${NEW_ID}`, CONTENT_LEAD);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retire asset' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Retire AST-021?');
    expect(confirm).toHaveTextContent('Posts using this asset:');
    expect(confirm).toHaveTextContent(`${postId} @silkhair, Scheduled for Nov 9, 2026`);
  });
});

describe('DAM-005: structured rights and video fields; the type on /assets', () => {
  it('the rules: rights start before the expiry, duration as m:ss, video fields only for moving media', () => {
    const base = { ...emptyAssetDraft(SD), name: 'shelf-talker.png', kind: 'Shelf talker' as const };
    const ctx = { claims: [], channelKinds: [] };
    expect(validateAssetDraft({ ...base, rightsStart: '2027-02-01', expiryDate: '2027-01-01' }, ctx).rightsStart)
      .toBe('The rights start date must be on or before the expiry date.');
    expect(validateAssetDraft({ ...base, mediaType: 'video', duration: '30 seconds' }, ctx).duration)
      .toBe('Write the duration as minutes and seconds, for example 0:30.');
    expect(validateAssetDraft({ ...base, mediaType: 'video', duration: '0:30' }, ctx).duration).toBeUndefined();
    expect(contentFromDraft({ ...base, mediaType: 'image', duration: '0:30', aspectRatios: ['9:16'] })).toMatchObject({ duration: undefined, aspectRatios: undefined });
    expect(contentFromDraft({ ...base, mediaType: 'video', duration: '0:30', aspectRatios: ['9:16', '1:1'] })).toMatchObject({ duration: '0:30', aspectRatios: ['9:16', '1:1'] });
  });

  it('as POS designer: a Sparkle Dish shelf talker shows the brand\'s channels, persona names and structured rights, and saves them', async () => {
    localStorage.clear();
    mountAs(DamPage, '/dam?tab=intake', POS, { brandId: SD });
    fireEvent.click((await screen.findAllByRole('button', { name: /Upload a master/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('File name'), { target: { value: 'sparkle-dish-shelf-talker-100x150.png' } });
    pick('Asset type', 'Shelf talker', dialog);
    const channels = within(within(dialog).getByRole('group', { name: 'Channel' })).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label') ?? c.id);
    expect(channels.length).toBeGreaterThan(0);
    expect(within(dialog).queryByText(/Account-based marketing|Webinars|Trade shows/)).toBeNull();
    expect(within(dialog).queryByText(/\(B2C\)|PER-00\d/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Rights holder'), { target: { value: 'Meridian Consumer Group' } });
    fireEvent.change(within(dialog).getByLabelText('Territory'), { target: { value: 'India' } });
    fireEvent.change(within(dialog).getByLabelText('Rights start date'), { target: { value: '2026-11-01' } });
    fireEvent.change(within(dialog).getByLabelText('Expiry date'), { target: { value: '2027-03-31' } });
    expect(within(dialog).queryByLabelText('Duration')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload to intake' }));
    await waitFor(() =>
      expect(storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.name === 'sparkle-dish-shelf-talker-100x150.png')).toMatchObject({
        kind: 'Shelf talker', rightsHolder: 'Meridian Consumer Group', rightsTerritory: 'India', rightsStart: '2026-11-01', expiryDate: '2027-03-31',
      }),
    );
  });

  it('as Graphic Designer: a video upload asks for duration and aspect ratio', async () => {
    mountAs(DamPage, '/dam?tab=intake', DESIGNER, { brandId: SH });
    fireEvent.click((await screen.findAllByRole('button', { name: /Upload a master/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('File name'), { target: { value: 'silk-hair-routine-cutdown.mp4' } });
    expect(within(dialog).getByLabelText('Duration')).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: 'Aspect ratio' })).toBeInTheDocument();
  });

  it('as Content Lead on /assets: Upload asset needs an asset type before it can be saved', async () => {
    mountAs(AssetLibrary, '/assets', CONTENT_LEAD);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    fireEvent.click(screen.getAllByRole('button', { name: /Upload asset/ })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: 'sparkle-dish-wobbler.png' } });
    pick('Brand', 'Sparkle Dish', dialog);
    expect(within(dialog).getByRole('button', { name: 'Upload asset' })).toBeDisabled();
    pick('Asset type', 'Wobbler', dialog);
    expect(within(dialog).getByRole('button', { name: 'Upload asset' })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload asset' }));
    await waitFor(() => expect(storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.name === 'sparkle-dish-wobbler.png')?.kind).toBe('Wobbler'));
  });
});

describe('DAM-007: Request retirement for the uploader, and Past use', () => {
  it('the rule: the uploader (or a designer on a seeded asset of their brand) asks; the DAM manager retires', () => {
    const silk = register.find((a) => a.id === 'AST-011') as DamAsset;
    expect(canRequestRetirement(DESIGNER.role as AppRole, silk, DESIGNER.id, DESIGNER.brandIds)).toBe(true);
    expect(canRequestRetirement(CONTENT_LEAD.role as AppRole, silk, CONTENT_LEAD.id, CONTENT_LEAD.brandIds)).toBe(false);
    expect(canRequestRetirement(DESIGNER.role as AppRole, { ...silk, uploadedByStakeholderId: 'STK-OTHER' }, DESIGNER.id, DESIGNER.brandIds)).toBe(false);
  });

  it('as Graphic Designer: Request retirement on AST-011 asks the Content Lead with the reason, and the bell opens Retirement', async () => {
    localStorage.clear();
    mountAs(DamPage, '/dam?asset=AST-011', DESIGNER, { brandId: SH });
    const button = await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Request retirement of AST-011' });
    fireEvent.click(button);
    const confirm = await screen.findByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`DAM manager: ${CONTENT_LEAD.name} is asked to retire silk-hair-repair-duo-packshot.png.`);
    fireEvent.change(within(confirm).getByLabelText('Reason (required)'), { target: { value: 'The duo pack is being replaced by the new bottle.' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Request retirement' }));
    await waitFor(() => expect(bellOf(CONTENT_LEAD.id).some((n) => n.id.startsWith(ASSET_RETIRE_ASK_PREFIX))).toBe(true));
    const notice = bellOf(CONTENT_LEAD.id).find((n) => n.id.startsWith(ASSET_RETIRE_ASK_PREFIX)) as Notification;
    expect(notice.message).toBe(
      `${DESIGNER.name} asks you to retire AST-011 silk-hair-repair-duo-packshot.png. Reason: The duo pack is being replaced by the new bottle.`,
    );
    expect(noticeRoute(notice, CONTENT_LEAD.role as AppRole)).toBe('/dam?tab=retirement');
    /* Asked once: the button now reads as sent. */
    expect(await screen.findAllByTestId('dam-retirement-requested')).not.toHaveLength(0);
  });

  it('as Content Lead: AST-011 lists its archived campaign under "Past use"', async () => {
    mountAs(DamPage, '/dam?asset=AST-011', CONTENT_LEAD);
    const dialog = await screen.findByRole('dialog');
    const usage = within(dialog).getByRole('tab', { name: 'Usage' });
    fireEvent.mouseDown(usage, { button: 0 });
    fireEvent.click(usage);
    const past = await within(dialog).findByTestId('dam-usage-past');
    expect(past).toHaveTextContent('Past use');
    /* CNT-020 "Winter repair social" is archived: its use of the pack shot is history. */
    const archived = db.contents.find((c) => c.id === 'CNT-020');
    expect(archived?.status).toBe('Archived');
    expect(past).toHaveTextContent(archived?.title ?? 'CNT-020');
    const current = within(dialog).getByTestId('dam-usage-campaigns');
    expect(current).toHaveTextContent(db.campaigns.find((c) => c.id === 'CMP-006')?.name ?? 'CMP-006');
    expect(current).not.toHaveTextContent(db.campaigns.find((c) => c.id === 'CMP-013')?.name ?? 'CMP-013');
  });
});

describe('ASSET-007: AST-020 is Meridian, corporate; thumbnails are named by use', () => {
  it('the labels', () => {
    expect(corporateAssetLabel('AST-020', PACK)).toBe('Meridian, corporate');
    expect(corporateAssetLabel('AST-009', PACK)).toBeNull();
    expect(thumbnailUseOf('sparkle-dish-750ml-packshot.png', 'image')).toBe('Packshot');
    expect(thumbnailUseOf('glow-pure-daily-cream-50g.png', 'image')).toBe('Packshot');
    expect(thumbnailUseOf('sparkle-dish-festive-kitchen.jpg', 'image')).toBe('Lifestyle image');
    expect(thumbnailUseOf('sparkle-dish-refill-pouch-render.png', 'image')).toBe('Display render');
    expect(thumbnailUseOf('silk-hair-salon-routine.mp4', 'video')).toBeUndefined();
  });

  it('as Content Lead on /assets: AST-020 reads "Meridian, corporate" and image thumbnails are not all "Social post"', async () => {
    localStorage.clear();
    mountAs(AssetLibrary, '/assets', CONTENT_LEAD);
    await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
    const row = screen.getByRole('link', { name: 'meridian-statement-letterhead.pdf' }).closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('Meridian, corporate');
    expect(row).not.toHaveTextContent('Hearth Tea');
    const packRow = screen.getByRole('link', { name: 'sparkle-dish-750ml-packshot.png' }).closest('tr') as HTMLElement;
    expect(packRow).toHaveTextContent('Packshot thumbnail');
    expect(document.body.textContent).not.toContain('Social post thumbnail');
  });
});

describe('LOC-002: the India regional lead has seeded India work, in en-IN and hi-IN', () => {
  const seed = getLocalizationSeed(PACK);

  it('the reviewer map offers hi-IN for India, reviewed by the Regional Marketing Lead, with an item waiting', () => {
    expect(seed.markets.find((m) => m.locale === 'hi-IN')).toMatchObject({ regionId: 'REG-IN' });
    expect(seed.reviewers.find((r) => r.id === 'MKT-hi-IN')?.reviewerId).toBe(RML.id);
    const waiting = seed.tasks.filter((t) => t.reviewerId === RML.id && t.status === 'In review' && !t.signOffs.culture);
    expect(waiting.map((t) => t.marketId)).toContain('MKT-hi-IN');
  });

  it('as Regional Marketing Lead on first load: Local review lists the India item with Approve and Request changes', async () => {
    localStorage.clear();
    const task = seed.tasks.find((t) => t.marketId === 'MKT-hi-IN') as TranslationTask;
    mountAs(LocalizationPage, '/localization?tab=review', RML);
    expect(await screen.findByTestId('role-note')).toHaveTextContent('You review India adaptations (en-IN, hi-IN) before they go live.');
    fireEvent.click(await screen.findByRole('button', { name: db.contents.find((c) => c.id === task.entryId)?.title ?? task.entryId }));
    const panel = await screen.findByTestId('review-panel');
    expect(panel).toHaveTextContent('India, Hindi');
    expect(within(panel).getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(within(panel).getByRole('button', { name: 'Request changes' })).toBeEnabled();

    mountAs(ApprovalsInbox, '/approvals', RML);
    const row = (await screen.findAllByTestId('lead-queue-row')).find((r) => r.getAttribute('data-row-id') === task.id) as HTMLElement;
    expect(row).toHaveTextContent('Local review, hi-IN');
    expect(within(row).getByRole('button', { name: `Approve ${task.id}` })).toBeEnabled();
    expect(within(row).getByRole('button', { name: `Request changes ${task.id}` })).toBeEnabled();
    expect(storedRows<TranslationTask>(LOCALIZATION_COLLECTIONS.tasks)).toBeDefined();
  });
});

describe('WF-008 and DXP-007: consumer entries and the SEO Manager\'s search tiles', () => {
  it('the entries are consumer web content, and the search data carries its source line', () => {
    const entries = getChannelCreativeSeed(PACK).entries;
    for (const e of entries) expect(e.fields.body, e.id).not.toMatch(/Full copy for this entry|Documentation|Case study/);
    expect(entries.filter((e) => e.state === 'In review')).toHaveLength(1);
    const data = searchDataOf(PACK);
    expect(data?.sourceLabel).toMatch(/Search Console/);
    expect(data?.pages.every((p) => p.clicks > 0 && p.impressions >= p.clicks && p.avgPosition > 0)).toBe(true);
    expect(getDxpSeed(PACK).deliveries.length).toBeGreaterThan(0);
  });

  it('as SEO Manager: Organic sessions, Share of search and Keywords in top 10 come first, from the search data', async () => {
    const data = searchDataOf(PACK);
    if (!data) throw new Error('no search data');
    const expected = searchTiles(data, SEO_M.brandIds);
    localStorage.clear();
    mountAs(DxpPage, '/dxp', SEO_M);
    await screen.findByTestId('role-note');
    const tiles = screen.getAllByTestId('governed-tile').map((t) => t.textContent ?? '');
    ['Organic sessions (28 days)', 'Share of search %', 'Keywords in top 10'].forEach((name, i) => {
      expect(tiles[i]).toContain(name);
      expect(tiles[i]).toContain(expected[i].valueText);
    });
    const ownClicks = data.pages.filter((p) => SEO_M.brandIds.includes(p.brandId)).reduce((s, p) => s + p.clicks, 0);
    expect(expected[0].valueText).toBe(ownClicks.toLocaleString('en-US'));
    expect(expected[2].valueText).toMatch(/^\d+ of \d+$/);
    expect(tiles.join(' ')).toContain('Delivery success');
  });
});

describe('SHELL-003: one "Assets" item in the sidebar', () => {
  const assetLinks = () => screen.getAllByRole('link').filter((l) => ['/assets', '/dam'].includes(l.getAttribute('href') ?? ''));

  it.each([
    ['Graphic Designer, Enterprise Marketing'],
    ['Content Lead, Enterprise Marketing'],
    ['Brand Manager, Beauty & Personal Care'],
  ])('as %s: one "Assets" item that opens /dam', async (name) => {
    const who = named(name);
    mountAs(AppSidebar, '/dashboard', who);
    await waitFor(() => expect(assetLinks()).toHaveLength(1));
    expect(assetLinks()[0]).toHaveAttribute('href', '/dam');
    expect(assetLinks()[0]).toHaveTextContent('Assets');
  });

  it('a role that opens only the library still has one "Assets" item, to /assets; both routes stay reachable', async () => {
    const field = people.find((p) => canSeeNav(p.role as AppRole, 'assets') && !canSeeNav(p.role as AppRole, 'dam'));
    if (!field) throw new Error('no library-only role');
    mountAs(AppSidebar, '/dashboard', field);
    await waitFor(() => expect(assetLinks()).toHaveLength(1));
    expect(assetLinks()[0]).toHaveAttribute('href', '/assets');
    expect(assetLinks()[0]).toHaveTextContent('Assets');
    expect(NAV_LABELS.dam).toBe('Assets');
  });
});
