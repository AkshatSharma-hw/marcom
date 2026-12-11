/**
 * P1/P2 wave, headless content and localization on Meridian (cpg): DXP-001 to DXP-007,
 * LOC-002 and LOC-003. The Content studio entries of the batch are in
 * p1-content-studio-cpg.test.tsx.
 */

import type { ReactElement } from 'react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

import { businessModelOf, getEnterpriseDB } from '@/data/enterprise';
import { routablePeople } from '@/data/enterprise/access';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ContentEntry } from '@/data/enterprise/channelCreative';
import {
  DXP_COLLECTIONS, PUBLISHED_SAVE_NOTE, brandPersonaIds, canMakeMove, consumerOnly, deliveryWindowNote, entryReviewerFor,
  getDxpSeed, heroAssetChoices, modelReading, pageFor, publishCheck, reviewHold, type LiveVersion,
} from '@/data/enterprise/dxp';
import {
  LOCALIZATION_COLLECTIONS, getLocalizationSeed, glossaryReading, localizationRoleNote, type TranslationTask,
} from '@/data/enterprise/localization';
import { getPackDB } from '@/data/seed';
import type { AppRole, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import DxpPage from '@/pages/DxpPage';
import LocalizationPage from '@/pages/LocalizationPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const PACK = 'cpg';
const db = getPackDB(PACK);
const edb = getEnterpriseDB(PACK);
const people = routablePeople(PACK);
const personNamed = (name: string) => people.find((p) => p.name === name) as (typeof people)[number];
const CC = personNamed('Content Creator, Enterprise Marketing');
const SEO_M = personNamed('SEO Manager, Brand Websites');
const SEO_S = personNamed('SEO Specialist, Brand Websites');
const DMS = personNamed('Digital Marketing Specialist, Enterprise Marketing');
const VPD = personNamed('VP of Digital Marketing, Meridian');
const CL = personNamed('Content Lead, Enterprise Marketing');
const RML = personNamed('Regional Marketing Lead, India');
const SPARKLE = 'BRD-001';
const SILK = 'BRD-005';

const seedEntries = getChannelCreativeSeed(PACK).entries;
const dxp = getDxpSeed(PACK);
const typeOf = (id: string) => dxp.contentTypes.find((t) => t.id === id) as (typeof dxp.contentTypes)[number];

const entry = (id: string, brandId: string, fields: Record<string, string>, state: ContentEntry['state'] = 'Draft', typeId = 'CTY-post'): ContentEntry => ({
  id, typeId, title: fields.title, brandId, locale: 'en-GB', state, fields, personaIds: [], publishedOn: '',
});
const READY = entry('CNT-901', SILK, {
  title: 'Salon partner landing page',
  summary: 'Find a Silk Hair salon partner near you.',
  body: 'Book a repair treatment at a Silk Hair salon partner and take the routine home.',
});
const EMPTY = entry('CNT-902', SILK, { title: 'Empty Silk Hair entry' });
const SD_PAGE = entry('CNT-903', SPARKLE, { title: 'Sparkle Dish refill page', summary: 'Refill and save.', body: 'Refill your bottle.' }, 'Draft', 'CTY-page');

const bell = (who: { id: string }, prefix: string) =>
  storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === who.id && n.id.startsWith(prefix));
const entryNow = (id: string) => storedRows<ContentEntry>(CREATIVE_COLLECTIONS.entries).find((e) => e.id === id) as ContentEntry;
const mountAs = (Page: () => ReactElement | null, path: string, who: { id: string; role: string }) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', who.id);
  return mountPage(Page as never, path, who.role as AppRole);
};
const tileNames = () => screen.getAllByTestId('governed-tile').map((t) => t.textContent ?? '');
const startsWith = (texts: string[], names: string[]) => names.forEach((name, i) => expect(texts[i]).toContain(name));

beforeEach(() => {
  localStorage.clear();
  installPageStubs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DXP-001: review hand-offs reach the reviewer and come back with a reason', () => {
  it('routes a Silk Hair entry to the SEO Manager, never to the sender', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(entryReviewerFor(SILK, CC.id, people)?.id).toBe(SEO_M.id);
    expect(entryReviewerFor(SILK, SEO_M.id, people)?.id).not.toBe(SEO_M.id);
  });

  it('Content Creator sends; the SEO Manager is told and sees it in Approvals; Back to draft needs a reason and the author is told', async () => {
    storeRows(CREATIVE_COLLECTIONS.entries, [...seedEntries, READY]);
    mountAs(DxpPage, `/dxp?tab=entries&entry=${READY.id}`, CC);
    fireEvent.click(await screen.findByRole('button', { name: 'Send for review' }));
    await waitFor(() => expect(entryNow(READY.id).state).toBe('In review'));
    expect(bell(SEO_M, 'NTF-DXQ-')).toContainEqual(expect.objectContaining({
      message: 'Content Creator, Enterprise Marketing sent Salon partner landing page for review. It is waiting on your approval.',
    }));

    cleanup();
    mountAs(ApprovalsInbox, '/approvals', SEO_M);
    const queue = await screen.findByTestId('lead-queue');
    const row = within(queue).getAllByTestId('lead-queue-row').find((r) => r.getAttribute('data-row-id') === READY.id) as HTMLElement;
    expect(row).toHaveTextContent('Salon partner landing page');
    expect(within(row).getByRole('button', { name: `Approve ${READY.id}` })).toBeEnabled();
    fireEvent.click(within(row).getByRole('button', { name: `Back to draft ${READY.id}` }));
    const confirm = await screen.findByTestId('decision-confirm');
    const go = within(confirm).getByRole('button', { name: 'Back to draft' });
    fireEvent.click(go);
    expect(await within(confirm).findByText(/^Give a reason\. It is kept on the record/)).toBeInTheDocument();
    expect(entryNow(READY.id).state).toBe('In review');
    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Add the salon finder link to the body' } });
    fireEvent.click(go);
    await waitFor(() => expect(entryNow(READY.id).state).toBe('Draft'));
    expect(bell(CC, 'NTF-DXR-')).toContainEqual(expect.objectContaining({
      message: 'SEO Manager, Brand Websites sent Salon partner landing page back to draft: Add the salon finder link to the body',
    }));
  });
});

describe('DXP-002: Send for review and Approve respect the Publish check', () => {
  it('names the missing fields', () => {
    const check = publishCheck({ brandId: SILK, fields: EMPTY.fields, type: typeOf('CTY-post'), page: pageFor(EMPTY, []), rules: [], entries: [] });
    expect(reviewHold(check)).toBe('Fill Summary and Body before sending for review');
  });

  it('an empty entry: Send for review is disabled with the hint, and Approve in the queue is replaced by it', async () => {
    storeRows(CREATIVE_COLLECTIONS.entries, [...seedEntries, EMPTY]);
    mountAs(DxpPage, `/dxp?tab=entries&entry=${EMPTY.id}`, CC);
    expect(await screen.findByRole('button', { name: 'Send for review' })).toBeDisabled();
    expect(screen.getByTestId('review-hold')).toHaveTextContent('Fill Summary and Body before sending for review.');

    cleanup();
    storeRows(CREATIVE_COLLECTIONS.entries, [...seedEntries, { ...EMPTY, state: 'In review' }]);
    mountAs(ApprovalsInbox, '/approvals', SEO_M);
    const row = (await screen.findAllByTestId('lead-queue-row')).find((r) => r.getAttribute('data-row-id') === EMPTY.id) as HTMLElement;
    expect(within(row).queryByRole('button', { name: `Approve ${EMPTY.id}` })).toBeNull();
    expect(within(row).getByTestId('lead-queue-approve-block')).toHaveTextContent('Fill Summary and Body before sending for review');
  });
});

describe('DXP-003: no Schedule or Archive without the publish right; editors start revisions', () => {
  it('lets the three editing roles start a new revision of a live entry, and nothing else on it', () => {
    for (const role of ['Content Creator', 'SEO Specialist', 'Digital Marketing Specialist'] as AppRole[]) {
      expect(canMakeMove(role, 'Published', 'Draft')).toBe(true);
      expect(canMakeMove(role, 'Published', 'Archived')).toBe(false);
      expect(canMakeMove(role, 'Approved', 'Scheduled')).toBe(false);
    }
  });

  it('as Content Creator, a published Silk Hair entry shows no Schedule or Archive; Start a new revision makes a draft and the live version stays', async () => {
    mountAs(DxpPage, '/dxp?tab=entries&entry=CNT-012', CC);
    const revise = await screen.findByRole('button', { name: 'Start a new revision' });
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Schedule$/ })).toBeNull();
    expect(revise).toBeEnabled();
    fireEvent.click(revise);
    await waitFor(() => expect(entryNow('CNT-012').state).toBe('Draft'));
    expect(screen.getByTestId('live-line')).toHaveTextContent('Live: v1');
    expect(storedRows<LiveVersion>(DXP_COLLECTIONS.liveVersions).every((l) => l.id !== 'CNT-012' || l.version === 1)).toBe(true);
    expect(PUBLISHED_SAVE_NOTE).toBe('Saved to the working copy. It goes live with the next published revision.');
  });
});

describe('DXP-004: the role banner states what each role does', () => {
  const NOTES: [typeof CC, string][] = [
    [SEO_M, 'You review and approve entries for Sparkle Dish and Silk Hair.'],
    [SEO_S, 'You edit SEO metadata (page title, description, address, headings) and send entries for review to the SEO Manager.'],
    [CC, 'You create and edit entries for Sparkle Dish and Silk Hair and send them for review. The SEO Manager approves.'],
    [DMS, 'You edit and send Silk Hair entries for review. The Content Lead publishes.'],
    [VPD, 'You see web content for all brands. Editing is done by the Content Creator and SEO Specialist.'],
  ];
  it.each(NOTES.map(([who, note]) => [who.name, who, note] as const))('%s sees its sentence', async (_name, who, note) => {
    mountAs(DxpPage, '/dxp', who);
    expect((await screen.findByTestId('role-note')).textContent).toBe(note);
  });
});

describe('DXP-005: seed entries are real consumer web content', () => {
  it('no generated filler; every live entry passes its own Publish check; one in review and one draft', () => {
    for (const e of seedEntries) {
      expect(e.fields.body).not.toContain('Full copy for this entry');
      expect(e.fields.summary).not.toContain('the short version for listings and search');
    }
    expect(seedEntries.find((e) => e.id === 'CNT-014')?.fields.body)
      .toBe('Buy any Silk Hair Repair duo this month and get a travel-size conditioner free, while stocks last.');
    expect(seedEntries.find((e) => e.id === 'CNT-002')?.fields.subject).toBe('Three festive recipes, one sparkling clean-up');
    const market = getLocalizationSeed(PACK);
    expect(market.markets.length).toBeGreaterThan(0);
    for (const e of seedEntries.filter((x) => x.state === 'Published')) {
      const check = publishCheck({ brandId: e.brandId, fields: e.fields, type: typeOf(e.typeId), page: pageFor(e, dxp.pages), rules: [], entries: seedEntries });
      expect(check.missing, e.id).toEqual([]);
    }
    expect(seedEntries.filter((e) => e.state === 'In review')).toHaveLength(1);
    expect(seedEntries.filter((e) => e.state === 'Draft')).toHaveLength(1);
  });

  it('types read as consumer types with no B2B column, and the note drops B2B', async () => {
    const models = db.brands.map((b) => businessModelOf(b.id, edb));
    expect(consumerOnly(models)).toBe(true);
    expect(modelReading(null, models)).toBe('Content types are shared; each brand reads as product pages, recipes and promotions.');
    mountAs(DxpPage, '/dxp?tab=models', CL);
    expect(await screen.findByRole('button', { name: 'Product page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Promotion email' })).toBeInTheDocument();
    expect(screen.queryByText('Reads as for B2B')).toBeNull();
    expect(screen.getByTestId('model-reading')).toHaveTextContent('each brand reads as product pages, recipes and promotions');
  });

  it('the preview is labelled as the demo domain; Core Web Vitals score pages only', async () => {
    mountAs(DxpPage, '/dxp?tab=entries&entry=CNT-012', CL);
    expect(await screen.findByTestId('preview-domain-label')).toHaveTextContent('Preview (demo domain)');
    cleanup();
    mountAs(DxpPage, '/dxp?tab=seo', CL);
    expect((await screen.findAllByText('Not a page')).length).toBeGreaterThan(0);
  });
});

describe('DXP-006: personas by name and by brand; hero image picks an asset', () => {
  it('a Sparkle Dish entry is offered only Sparkle Dish personas', () => {
    const ids = brandPersonaIds(SPARKLE, db.customerPersonas.map((p) => p.id), db.customerPersonas);
    expect(ids).not.toContain('PER-008');
    expect(ids.every((id) => db.customerPersonas.find((p) => p.id === id)?.servesBrandIds?.includes(SPARKLE))).toBe(true);
    for (const e of seedEntries) {
      for (const id of e.personaIds) expect(db.customerPersonas.find((p) => p.id === id)?.servesBrandIds ?? [e.brandId], e.id).toContain(e.brandId);
    }
  });

  it('only approved, in-date assets of the brand can be the hero image', () => {
    const assets = [
      { id: 'A1', name: 'ok', brandId: SPARKLE, shared: false, status: 'Approved' as const, expiryDate: '2027-01-01' },
      { id: 'A2', name: 'expired', brandId: SPARKLE, shared: false, status: 'Approved' as const, expiryDate: '2026-01-01' },
      { id: 'A3', name: 'intake', brandId: SPARKLE, shared: false, status: 'Intake' as const, expiryDate: '' },
      { id: 'A4', name: 'other', brandId: SILK, shared: false, status: 'Approved' as const, expiryDate: '' },
    ];
    expect(heroAssetChoices(SPARKLE, assets, '2026-10-31').map((a) => a.id)).toEqual(['A1']);
  });

  it('as Content Lead, a Sparkle Dish page lists its personas by name and has a hero image picker', async () => {
    storeRows(CREATIVE_COLLECTIONS.entries, [...seedEntries, SD_PAGE]);
    mountAs(DxpPage, `/dxp?tab=entries&entry=${SD_PAGE.id}`, CL);
    expect(await screen.findByLabelText('Hero image')).toBeInTheDocument();
    expect(screen.getByText('Time-pressed household cook')).toBeInTheDocument();
    expect(screen.queryByText('Salon-quality hair shopper')).toBeNull();
    expect(screen.queryByText(/^PER-0/)).toBeNull();
  });
});

describe('DXP-007: tiles for each role; delivery success states its window', () => {
  it('the delivery tile says when the last call was', () => {
    const silk = dxp.deliveries.filter((d) => seedEntries.find((e) => e.id === d.entryId)?.brandId === SILK);
    expect(deliveryWindowNote(silk)).toBe('Last 28 days: no calls; last call Sep 21');
  });

  it('as Digital Marketing Specialist: own tiles first and the delivery tile names the last call', async () => {
    mountAs(DxpPage, '/dxp', DMS);
    await screen.findByTestId('role-note');
    const names = tileNames();
    startsWith(names, ['Drafts to finish', 'Entries with publish-check issues']);
    expect(screen.getAllByTestId('tile-scope').map((t) => t.textContent)).toContain('Last 28 days: no calls; last call Sep 21');
  });

  it('as SEO Specialist and Content Creator: their own tiles', async () => {
    mountAs(DxpPage, '/dxp', SEO_S);
    await screen.findByTestId('role-note');
    startsWith(tileNames(), ['Pages with title outside 30–60 chars', 'Missing descriptions', 'Heading problems', 'Pages needing Core Web Vitals work']);
    cleanup();
    mountAs(DxpPage, '/dxp', CC);
    await screen.findByTestId('role-note');
    startsWith(tileNames(), ['My drafts', 'Sent back to me', 'Missing required fields', 'Waiting on review (mine)']);
  });
});

describe('LOC-002: the India regional lead is the local reviewer for India', () => {
  const seed = getLocalizationSeed(PACK);

  it('the reviewer map names the Regional Marketing Lead for India', () => {
    expect(seed.reviewers.find((r) => r.id === 'MKT-en-IN')?.reviewerId).toBe(RML.id);
    expect(seed.tasks.filter((t) => t.marketId === 'MKT-en-IN').every((t) => t.reviewerId === RML.id)).toBe(true);
  });

  it('as Regional Marketing Lead: the India item in local review is in Approvals with Approve and Request changes, and in Local review', async () => {
    const india = seed.tasks.find((t) => t.marketId === 'MKT-en-IN') as TranslationTask;
    const waiting: TranslationTask = { ...india, status: 'In review', signOffs: {}, approvedBy: '', approvedAt: '' };
    storeRows(LOCALIZATION_COLLECTIONS.tasks, seed.tasks.map((t) => (t.id === india.id ? waiting : t)));
    mountAs(ApprovalsInbox, '/approvals', RML);
    const row = (await screen.findAllByTestId('lead-queue-row')).find((r) => r.getAttribute('data-row-id') === india.id) as HTMLElement;
    expect(row).toHaveTextContent('Local review, en-IN');
    expect(within(row).getByRole('button', { name: `Approve ${india.id}` })).toBeEnabled();
    expect(within(row).getByRole('button', { name: `Request changes ${india.id}` })).toBeEnabled();

    cleanup();
    mountAs(LocalizationPage, `/localization?tab=review&task=${india.id}`, RML);
    const panel = await screen.findByTestId('review-panel');
    expect(within(panel).getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(within(panel).getByRole('button', { name: 'Request changes' })).toBeEnabled();
    expect(screen.getByTestId('role-note')).toHaveTextContent('You review India adaptations (en-IN, hi-IN) before they go live.');
  });
});

describe('LOC-003: role note and glossary text in plain roles', () => {
  it('names Meridian roles and drops the B2B wording', async () => {
    const models = db.brands.map((b) => businessModelOf(b.id, edb));
    expect(glossaryReading(null, models)).toBe("Each brand's glossary and tone rules apply per market.");
    expect(localizationRoleNote('Campaign Manager', {
      managerName: CL.name, legalTitle: 'Claims Counsel', regionalReview: true, ownLocales: [],
    })).toBe('Read only. Content Lead, Enterprise Marketing manages localization; local review by the regional marketing lead; local legal by Claims Counsel.');
    mountAs(LocalizationPage, '/localization', CL);
    expect((await screen.findByTestId('role-note')).textContent)
      .toContain('Content Lead, Enterprise Marketing manages localization; local review by the regional marketing lead; local legal by Claims Counsel.');
    expect(screen.getByTestId('model-reading')).toHaveTextContent("Each brand's glossary and tone rules apply per market.");
  });
});
