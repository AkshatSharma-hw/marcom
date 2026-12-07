/**
 * WF-004 on Meridian: the asset lifecycle, upload → catalogue → approval → in use →
 * expiry → retirement, walked across /assets and /dam as the people the chain names.
 *
 * The entry's Check, step by step:
 *   - as Graphic Designer, submit a Silk Hair asset with no claim: no checklist; the
 *     Brand Manager, Beauty & Personal Care is told and sees it in Approvals; it reads
 *     "Pending approval" on /dam and on /assets;
 *   - as Content Lead, AST-009 offers no Archive;
 *   - as Head of Brand, Archive is disabled with "On legal hold (CRI-002, LT-2026-006)".
 * And the hand-offs of the chain table between them: the decision reaches the uploader,
 * a placement reaches the Brand Manager, rights running out reach the owners of the live
 * campaigns, and a retirement tells each campaign owner what to replace and by when,
 * then closes when they confirm.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { reviewDecisionNotices, rightsExpiryNotices } from '@/data/enterprise/assetNotices';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, missingAssetMetadata } from '@/data/enterprise/channelCreative';
import {
  BRAND_APPROVER_REFUSAL, DAM_COLLECTIONS, assetCheckInput, assetFromDraft, brandApproverOf, emptyAssetDraft, getDamSeed,
  requestRetirement, retirementNotices, reviewDecisionBlock, submitAsset,
  type AssetReview, type DamAsset, type RetirementRecord,
} from '@/data/enterprise/dam';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { incidentLeadIdOf } from '@/data/enterprise/crisis';
import { getPackDB } from '@/data/seed';
import type { AppRole, Asset, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import { AssetRightsWatcher } from '@/components/dam/AssetRightsWatcher';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AssetLibrary from '@/pages/AssetLibrary';
import DamPage from '@/pages/DamPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 90_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const register = getChannelCreativeSeed(PACK).assets as DamAsset[];
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const market = getBrandMarketSeed(PACK);

const SILK_HAIR = 'BRD-005';
const HEARTH_TEA = 'BRD-003';
const DESIGNER = 'STK-O19';
const BM_BPC = 'STK-G08';
const CONTENT_LEAD = 'STK-002';
const HEAD_OF_BRAND = 'STK-006';
const HOLD = 'On legal hold (CRI-002, LT-2026-006)';

/* Step 1. What the Graphic Designer uploads: Silk Hair, every field, and no claim. */
const NEW_ID = 'AST-021';
const FILE = 'silk-hair-shine-serum-flatlay.jpg';
const draft = {
  ...emptyAssetDraft(SILK_HAIR),
  name: FILE,
  markets: ['REG-IN'],
  channelKinds: register.find((a) => a.id === 'AST-019')?.channelKinds.slice(0, 1) ?? [],
  noClaim: true,
  usageRights: 'Worldwide, all media',
  expiryDate: '2028-03-14',
};
const uploaded: DamAsset = { ...assetFromDraft(draft, DESIGNER, '2026-10-31T09:00:00.000Z'), id: NEW_ID };
const card: Asset = {
  id: NEW_ID, filename: FILE, mediaType: 'image', brandId: SILK_HAIR, status: 'Cataloged', rightsExpiry: draft.expiryDate,
  createdAt: '2026-10-31T09:00:00.000Z', updatedAt: '2026-10-31T09:00:00.000Z',
} as Asset;
const REQUEST = `${FILE} (Silk Hair) from Graphic Designer, Enterprise Marketing is waiting on your approval, due Nov 2.`;
const AWAITING = 'In review · awaiting Brand approval · Brand Manager, Beauty & Personal Care · due Nov 2';

beforeAll(() => installPageStubs());
afterEach(() => cleanup());

const mountAs = async (Page: typeof AssetLibrary, path: string, userId: string, brandId?: string, extra?: ReactElement) => {
  localStorage.setItem('marcomm-scope', JSON.stringify(brandId ? { brandId } : {}));
  localStorage.setItem('marcomm-user', userId);
  mountPage(Page, path, person(userId).role as AppRole, extra);
};
const mountLibrary = async (userId: string, brandId?: string) => {
  await mountAs(AssetLibrary, '/assets', userId, brandId);
  await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 5000 });
};
const rowOf = (filename: string): HTMLElement => {
  const row = screen.getByRole('link', { name: filename }).closest('tr');
  if (!row) throw new Error(`no row for ${filename}`);
  return row;
};
const lineOf = (row: HTMLElement) => within(row).queryByTestId('asset-register-line')?.textContent ?? '';
const bellOf = (recipient: string) => storedRows<Notification>('notifications').filter((n) => n.recipientStakeholderId === recipient);
const damCard = async (id: string): Promise<HTMLElement> =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-testid="dam-card"][data-row-id="${id}"]`);
    if (!found) throw new Error(`no /dam card for ${id}`);
    return found;
  });

describe('WF-004: the asset lifecycle on Meridian, step by step', () => {
  /* One store for the whole walk: each step starts where the last one left it. */
  beforeAll(() => {
    localStorage.clear();
    storeRows(CREATIVE_COLLECTIONS.assets, [uploaded, ...register]);
    storeRows('assets', [card, ...db.assets]);
  });

  it('runs on Meridian, with the people the chain names', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(person(DESIGNER)).toMatchObject({ role: 'Graphic Designer', brandIds: [SILK_HAIR] });
    expect(brandApproverOf(SILK_HAIR, people)?.id).toBe(BM_BPC);
    expect(brandApproverOf('BRD-001', people)?.id).toBe('STK-G09');
    /* A Brand Manager never approves their own upload: the next one up holds it. */
    expect(brandApproverOf(SILK_HAIR, people, BM_BPC)?.id).toBe(HEAD_OF_BRAND);
  });

  it('1. Upload: "No claim on this asset" completes the catalogue, so it can leave intake', async () => {
    expect(missingAssetMetadata(uploaded)).toEqual([]);
    expect(missingAssetMetadata({ ...uploaded, noClaim: undefined })).toEqual(['claim ID']);
    /* The /dam upload form offers it. */
    await mountAs(DamPage, '/dam', DESIGNER, SILK_HAIR);
    fireEvent.click((await screen.findAllByRole('button', { name: /Upload a master/ }))[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('No claim on this asset')).toBeInTheDocument();
  });

  it('2. As Graphic Designer: Submit for approval opens no checklist and goes to the Silk Hair Brand Manager', async () => {
    await mountLibrary(DESIGNER, SILK_HAIR);
    expect(within(rowOf(FILE)).getByText('Cataloged')).toBeInTheDocument();
    fireEvent.click(within(rowOf(FILE)).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(lineOf(rowOf(FILE))).toBe(AWAITING));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(rowOf(FILE)).getByText('Pending approval')).toBeInTheDocument();
    expect(within(rowOf(FILE)).queryByRole('button', { name: /Review for approval|Approve/ })).toBeNull();

    const [review] = storedRows<AssetReview>(DAM_COLLECTIONS.reviews);
    expect(review).toMatchObject({
      assetId: NEW_ID, route: 'Fast track', state: 'In review', submittedByStakeholderId: DESIGNER, approverStakeholderId: BM_BPC,
    });
    /* The hand-off: the Brand Manager is told, in the chain table's words. */
    expect(bellOf(BM_BPC)).toContainEqual(expect.objectContaining({ subjectId: NEW_ID, notifKind: 'approval-due', message: REQUEST }));
    /* Nobody else may decide it, the designer least of all. */
    const asset = { claimIds: [] };
    expect(reviewDecisionBlock(review, asset, { id: DESIGNER, role: 'Graphic Designer' as AppRole })).toMatch(/someone else must decide/);
    expect(reviewDecisionBlock(review, asset, { id: HEAD_OF_BRAND, role: 'Brand Manager' })).toBe(BRAND_APPROVER_REFUSAL);
    expect(reviewDecisionBlock(review, asset, { id: 'STK-O17', role: 'Creative Lead' as AppRole })).toBe(BRAND_APPROVER_REFUSAL);
    expect(reviewDecisionBlock(review, asset, { id: BM_BPC, role: 'Brand Manager' })).toBeNull();
  });

  it('2. It reads "Pending approval" on /dam too, with the same line', async () => {
    await mountAs(DamPage, '/dam', DESIGNER, SILK_HAIR);
    const tile = await damCard(NEW_ID);
    expect(within(tile).getByText('Pending approval')).toBeInTheDocument();
    expect(within(tile).getByTestId('dam-register-line')).toHaveTextContent(AWAITING);
  });

  it('2. As Brand Manager, Beauty & Personal Care: it is in Approvals, and not in the Head of Brand queue', async () => {
    await mountAs(ApprovalsInbox, '/approvals', BM_BPC, SILK_HAIR);
    const waiting = await screen.findByTestId('asset-reviews-waiting');
    expect(waiting).toHaveTextContent(FILE);
    expect(waiting).toHaveTextContent('From Graphic Designer, Enterprise Marketing · due Nov 2');
    expect(within(waiting).getByRole('link', { name: `Decide ${NEW_ID} in Asset operations` })).toHaveAttribute('href', '/dam?tab=approval');

    /* Head of Brand holds every brand, but this one is not theirs to decide. */
    cleanup();
    await mountAs(ApprovalsInbox, '/approvals', HEAD_OF_BRAND);
    await screen.findByRole('heading', { name: /Approvals/ });
    expect(screen.queryByTestId('asset-reviews-waiting')).toBeNull();
  });

  it('3. The Brand Manager approves on /dam; the uploader is told', async () => {
    await mountAs(DamPage, '/dam?tab=approval', BM_BPC, SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: `Decide ${NEW_ID}` }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(storedRows<AssetReview>(DAM_COLLECTIONS.reviews).find((r) => r.assetId === NEW_ID)).toMatchObject({
        state: 'Approved', decidedByStakeholderId: BM_BPC,
      }),
    );
    expect(storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === NEW_ID)?.status).toBe('Approved');
    expect(bellOf(DESIGNER)).toContainEqual(
      expect.objectContaining({ subjectId: NEW_ID, message: `${NEW_ID} approved by Brand Manager, Beauty & Personal Care.` }),
    );
  });

  it('3. A request for changes reads as the chain table has it, to the uploader and the brand owner', () => {
    const notices = reviewDecisionNotices({
      reviewId: 'REV-T', assetId: NEW_ID, decision: 'Sent back', deciderId: 'STK-O17', deciderName: person('STK-O17').name,
      note: 'Logo clear space is too tight; widen it', uploaderIds: [DESIGNER], brandOwnerId: BM_BPC, at: '2026-10-31T10:00:00.000Z',
    });
    expect(notices.map((n) => n.recipientStakeholderId)).toEqual([DESIGNER, BM_BPC]);
    expect(notices[0].message).toBe(`${NEW_ID} needs changes from Creative Lead, Enterprise Marketing: Logo clear space is too tight; widen it.`);

    /* On a claim, the first signature hands it to the second signer. */
    const claimAsset: DamAsset = { ...uploaded, noClaim: undefined, claimIds: ['CLM-007'] };
    const made = submitAsset(claimAsset, assetCheckInput(claimAsset), { rules: market.rules, claims: market.claims }, DESIGNER, undefined, {
      brandApproverId: BM_BPC,
    }).review;
    expect(made).toMatchObject({ route: 'Full review', state: 'In review' });
    expect(made.approverStakeholderId).toBeUndefined();
  });

  it('4. Approved and on /assets: Mark in use tells the Brand Manager', async () => {
    await mountLibrary(DESIGNER, SILK_HAIR);
    expect(within(rowOf(FILE)).getByText('Approved')).toBeInTheDocument();
    fireEvent.click(within(rowOf(FILE)).getByRole('button', { name: 'Mark in use' }));
    /* XC-004: nothing moves until the placement is confirmed in the shared dialog. */
    const confirm = screen.getByTestId('decision-confirm');
    expect(confirm).toHaveTextContent(`Mark ${FILE} in use?`);
    expect(confirm).toHaveTextContent('Brand Manager, Beauty & Personal Care is told.');
    expect(storedRows<Asset>('assets').find((a) => a.id === NEW_ID)?.status).not.toBe('In Use');
    fireEvent.change(within(confirm).getByLabelText(/Note/), { target: { value: 'For the salon window kits' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Mark in use' }));
    await waitFor(() => expect(within(rowOf(FILE)).getByText('In Use')).toBeInTheDocument());
    expect(bellOf(BM_BPC)).toContainEqual(
      expect.objectContaining({
        subjectId: NEW_ID,
        message: `${FILE} was marked in use by Graphic Designer, Enterprise Marketing. Note: For the salon window kits`,
      }),
    );
    expect(storedRows<Asset>('assets').find((a) => a.id === NEW_ID)).toMatchObject({
      status: 'In Use', placedBy: DESIGNER, placementNote: 'For the salon window kits',
    });
  });

  it('5. Rights running out: the owners of the live campaigns using AST-010 are warned, once', async () => {
    /* The Brand Manager was told already (the seeded renewal note), so is not told twice. */
    expect(bellOf(BM_BPC).filter((n) => n.subjectId === 'AST-010' && n.notifKind === 'asset-expiry')).toHaveLength(1);
    await mountAs(DamPage, '/dam?tab=retirement', CONTENT_LEAD, SILK_HAIR, <AssetRightsWatcher />);
    const message = 'AST-010 rights expire Dec 15, 2026; used on 2 live items.';
    /* CAMP-007: both live campaigns using AST-010 (CMP-006, CMP-007) are owned by this Brand
       Manager, who holds the seeded note, so the watcher sends nobody a second one. */
    await screen.findAllByText(/Due to retire/);
    expect(storedRows<Notification>('notifications').filter((n) => n.message === message)).toEqual([]);
    expect(bellOf(BM_BPC).filter((n) => n.subjectId === 'AST-010' && n.notifKind === 'asset-expiry')).toHaveLength(1);
    /* A second run raises nothing new. */
    const before = storedRows<Notification>('notifications').length;
    cleanup();
    await mountAs(DamPage, '/dam?tab=retirement', CONTENT_LEAD, SILK_HAIR, <AssetRightsWatcher />);
    await screen.findAllByText(/Due to retire/);
    expect(storedRows<Notification>('notifications')).toHaveLength(before);
    /* The rule: a date inside sixty days, not one past or further out. */
    const base = { retired: false, brandOwnerId: BM_BPC, liveCampaignOwnerIds: [], liveCampaignCount: 0 };
    expect(rightsExpiryNotices([{ ...base, assetId: 'A', expiryDate: '2027-06-01' }], '2026-10-31', 'x')).toEqual([]);
    expect(rightsExpiryNotices([{ ...base, assetId: 'A', expiryDate: '2026-10-01' }], '2026-10-31', 'x')).toEqual([]);
  });

  it('6. As Content Lead: Archive on an in-use Silk Hair asset starts a retirement and tells each campaign owner what to replace by when', async () => {
    const PACKSHOT = 'silk-hair-repair-duo-packshot.png';
    await mountLibrary(CONTENT_LEAD, SILK_HAIR);
    fireEvent.click(within(rowOf(PACKSHOT)).getByRole('button', { name: 'Archive' }));
    const confirm = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Pack redesign replaces the duo shot' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements).some((r) => r.assetId === 'AST-011')).toBe(true));
    const made = storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements).find((r) => r.assetId === 'AST-011') as RetirementRecord;
    expect(made.state).toBe('Waiting on owner');
    const owners = made.confirmations.map((c) => c.ownerStakeholderId);
    expect(owners.length).toBeGreaterThan(0);
    for (const c of made.confirmations) {
      const campaign = db.campaigns.find((x) => x.id === c.campaignId)?.name;
      expect(bellOf(c.ownerStakeholderId)).toContainEqual(
        expect.objectContaining({ message: `${PACKSHOT} is being retired; replace it on ${campaign} by Nov 7, 2026.` }),
      );
    }

    /* Each owner confirms on /dam > Retirement; the last confirmation closes it. */
    for (const c of made.confirmations) {
      cleanup();
      await mountAs(DamPage, '/dam?tab=retirement', c.ownerStakeholderId);
      fireEvent.click(await screen.findByRole('button', { name: `Confirm AST-011 for ${c.campaignId}` }));
    }
    await waitFor(() => expect(storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements).find((r) => r.id === made.id)?.state).toBe('Retired'));
    expect(storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === 'AST-011')?.status).toBe('Retired');
    /* XC-007 / ASSET-006: the library takes /dam's filter, so the Head of Brand no longer
       lists a retired asset on either page; a role that sees lapsed assets reads it Archived. */
    cleanup();
    await mountLibrary(HEAD_OF_BRAND, SILK_HAIR);
    expect(screen.queryByText(PACKSHOT)).toBeNull();
    expect(screen.getByTestId('assets-hidden-note').textContent).toMatch(/expired or retired assets? hidden/);
    cleanup();
    await mountLibrary(people.find((p) => p.role === 'CMO')!.id, SILK_HAIR);
    expect(within(rowOf(PACKSHOT)).getByText('Archived')).toBeInTheDocument();
  });

  it('6. An asset tied to an incident is news to the incident lead when it retires', () => {
    const record = { ...requestRetirement({ id: 'AST-009' }, [], { reason: 'Manual', detail: 'Hold lifted', actorId: HEAD_OF_BRAND }), id: 'RET-T' };
    const led = db.crisisIncidents.map((i) => ({ ...i, leadStakeholderId: incidentLeadIdOf(i, people) }));
    const notices = retirementNotices(record, 'hearth-tea-zero-sugar-label-closeup.jpg', (id) => id, led);
    /* CRI-002 names no lead, so it is the Corporate Communications Lead of Hearth Tea. */
    expect(led.find((i) => i.id === 'CRI-002')?.leadStakeholderId).toBe('STK-004');
    expect(notices).toContainEqual(
      expect.objectContaining({
        recipientStakeholderId: 'STK-004',
        message: 'hearth-tea-zero-sugar-label-closeup.jpg is being retired; it is linked to CRI-002.',
      }),
    );
  });

  it('Legal hold: as Content Lead, AST-009 offers no Archive', async () => {
    await mountLibrary(CONTENT_LEAD);
    expect(screen.queryByRole('link', { name: 'hearth-tea-zero-sugar-label-closeup.jpg' })).toBeNull();
    expect(getDamSeed(PACK).retirements.some((r) => r.assetId === 'AST-009')).toBe(false);
  });

  it('Legal hold: as Head of Brand, Archive is disabled with "On legal hold (CRI-002, LT-2026-006)"', async () => {
    await mountLibrary(HEAD_OF_BRAND, HEARTH_TEA);
    const row = rowOf('hearth-tea-zero-sugar-label-closeup.jpg');
    expect(within(row).getByTestId('asset-legal-hold')).toHaveTextContent(HOLD);
    const archive = within(row).getByRole('button', { name: 'Archive' });
    expect(archive).toBeDisabled();
    expect(archive).toHaveAttribute('title', HOLD);
  });
});
