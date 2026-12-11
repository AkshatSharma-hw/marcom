/**
 * ASSET-002, ASSET-003, ASSET-009 and DAM-002 on Meridian.
 *
 * - ASSET-002: the library's lifecycle buttons are for the roles that edit assets, on
 *   the brands and markets they hold. Executives and finance read it only; another
 *   brand's shared asset offers only the brand check.
 * - ASSET-003: archiving goes through Retirement, confirmed with a reason, and the
 *   campaign owner is told to replace the asset.
 * - ASSET-009: the Hearth Tea label close-up is on legal hold for CRI-002 and
 *   LT-2026-006, so nobody archives it, and it is shared with no other brand, until the
 *   Claims Counsel lifts the hold.
 * - DAM-002: approving over an open conflict asks why; the reviewer sees the asset's
 *   claims, rights, markets and expiry, and the row names who has signed.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  ARCHIVE_REFUSAL, OTHER_BRAND_REFUSAL, OTHER_REGION_REFUSAL, READ_ONLY_LIBRARY, archiveConsequence, libraryActionRefusal,
  runsBrandCheck, type LibraryActor,
} from '@/data/enterprise/assetRegister';
import {
  HOLD_RELEASE_REFUSAL, heldAssetIdsOf, holdReleaseNotices, legalHoldOf, releaseHold, sharedAcrossBrands,
} from '@/data/enterprise/assetHold';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from '@/data/enterprise/channelCreative';
import {
  DAM_COLLECTIONS, assetCheckInput, decideAssetReview, getDamSeed, retireBlock, retirementNotices, requestRetirement,
  signedLine, submitAsset, type AssetReview, type DamAsset, type RetirementRecord,
} from '@/data/enterprise/dam';
import { getPackDB } from '@/data/seed';
import type { AppRole, CrisisIncident, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import AssetLibrary from '@/pages/AssetLibrary';
import DamPage from '@/pages/DamPage';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const register = getChannelCreativeSeed(PACK).assets;
const people = routablePeople(PACK);
const record = (id: string) => register.find((a) => a.id === id) as ManagedAsset;
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];

const SPARKLE_DISH = 'BRD-001';
const HEARTH_TEA = 'BRD-003';
const SILK_HAIR = 'BRD-005';
const HOLD = 'On legal hold (CRI-002, LT-2026-006)';
const LABEL = 'hearth-tea-zero-sugar-label-closeup.jpg';
const FESTIVE = 'sparkle-dish-festive-kitchen.jpg';
const REFILL = 'meridian-statement-letterhead.pdf'; // DAM-007: the one asset shared across brands
const LIFECYCLE = /^(Archive|Catalog|Mark in use|Mark expired|Submit for approval|Resubmit for approval)$/;

const actorOf = (id: string, brandIds: string[] | null = null, regionIds: string[] | null = null): LibraryActor => ({
  id, role: person(id).role as AppRole, brandIds, regionIds,
});

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** Mounts a page as one person, with the top bar on a brand or on all of theirs. */
const mountAs = async (Page: typeof AssetLibrary, path: string, userId: string, brandId?: string) => {
  localStorage.setItem('marcomm-scope', JSON.stringify(brandId ? { brandId } : {}));
  localStorage.setItem('marcomm-user', userId);
  mountPage(Page, path, person(userId).role as AppRole);
};
const mountLibrary = async (userId: string, brandId?: string) => {
  await mountAs(AssetLibrary, '/assets', userId, brandId);
  await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 3000 });
};
const rowOf = (filename: string): HTMLElement => {
  const row = screen.getByRole('link', { name: filename }).closest('tr');
  if (!row) throw new Error(`no row for ${filename}`);
  return row;
};
const buttonsIn = (row: HTMLElement) => within(row).queryAllByRole('button').map((b) => b.textContent?.trim());
const tableButtons = () => within(screen.getByRole('table')).queryAllByRole('button').map((b) => b.textContent?.trim() ?? '');

/* ------------------------------------------------------------------ */
/* ASSET-002                                                           */
/* ------------------------------------------------------------------ */

describe('ASSET-002: lifecycle buttons only for the asset\'s brand owners', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
  });

  it('gives the finance analyst, the VPs, the CMO and the platform admin the library read-only', () => {
    for (const id of ['STK-G06', 'STK-O01', 'STK-O02', 'STK-001', 'STK-011', 'STK-G07', 'STK-G05', 'STK-O17']) {
      for (const action of ['Catalog', 'Submit', 'Mark in use', 'Mark expired', 'Archive'] as const) {
        expect(libraryActionRefusal(action, actorOf(id), record('AST-020')), `${id} ${action}`).toBe(READ_ONLY_LIBRARY);
      }
    }
    expect(runsBrandCheck('Finance Analyst')).toBe(false);
    expect(runsBrandCheck('VP of Brand' as AppRole)).toBe(false);
    expect(runsBrandCheck('Brand Manager')).toBe(true);
  });

  it('refuses another brand\'s asset and an asset outside the person\'s markets', () => {
    const bpc = actorOf('STK-G08', [SILK_HAIR]);
    expect(libraryActionRefusal('Mark in use', bpc, record('AST-020'))).toBe(OTHER_BRAND_REFUSAL);
    expect(libraryActionRefusal('Archive', bpc, record('AST-009'))).toBe(OTHER_BRAND_REFUSAL);
    expect(libraryActionRefusal('Mark in use', bpc, record('AST-011'))).toBeNull();
    const contentLead = actorOf('STK-002', ['BRD-001', 'BRD-002', 'BRD-004', SILK_HAIR]);
    expect(libraryActionRefusal('Archive', contentLead, record('AST-009'))).toBe(OTHER_BRAND_REFUSAL);
    const merchandiser = actorOf('STK-O07', null, ['REG-GB']);
    expect(libraryActionRefusal('Mark in use', merchandiser, record('AST-020'))).toBe(OTHER_REGION_REFUSAL);
  });

  it('as Finance Analyst, VP of Retail or VP of Brand: no lifecycle buttons and no brand check', async () => {
    for (const id of ['STK-G06', 'STK-O01', 'STK-O02']) {
      await mountLibrary(id);
      expect(screen.getByRole('link', { name: FESTIVE })).toBeInTheDocument();
      expect(tableButtons().filter((name) => LIFECYCLE.test(name) || name === 'Run brand check'), id).toEqual([]);
      cleanup();
    }
  });

  it('as Brand Manager, Beauty & Personal Care: AST-020 shows only Run brand check and AST-009 is not listed', async () => {
    await mountLibrary('STK-G08');
    expect(buttonsIn(rowOf(REFILL))).toEqual(['Run brand check']);
    expect(screen.queryByRole('link', { name: LABEL })).toBeNull();
    /* Its own brand's assets keep their buttons. */
    expect(buttonsIn(rowOf('silk-hair-repair-duo-packshot.png'))).toContain('Archive');
  });

  it('offers a read-only role no move and writes nothing', async () => {
    await mountLibrary('STK-G06');
    expect(within(rowOf(REFILL)).queryByRole('button', { name: 'Mark in use' })).toBeNull();
    expect(storedRows('assets')).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* ASSET-003                                                           */
/* ------------------------------------------------------------------ */

describe('ASSET-003: archiving an in-use asset goes through Retirement, with confirmation', () => {
  /* CAMP-007 gave CMP-001 to Brand Manager, Home Care, so the seed's RET-001 (an asset whose
     live campaigns are all the Campaign Manager's) is no longer on AST-001. The tests seat an
     earlier request on AST-001 themselves, and decline it where the asset must be free. */
  const CMP_001_OWNER = 'STK-G09';
  const earlier = { ...requestRetirement({ id: 'AST-001' }, db.campaigns.filter((c) => c.id === 'CMP-001'), {
    reason: 'Manual', detail: 'Replaced by a newer master.', actorId: 'STK-002',
  }), id: 'RET-001' };
  const seededRetirements = [earlier, ...getDamSeed(PACK).retirements.filter((r) => r.id !== 'RET-001')];
  const declined = seededRetirements.map((r) => (r.id === 'RET-001' ? { ...r, state: 'Declined' as const } : r));

  it('names the live campaign and the open approval, and asks for Retirement', () => {
    expect(archiveConsequence({ liveCampaignNames: ['Sparkle Dish Multi-buy Season — India'], pendingApprovals: 1 })).toBe(
      'It is in use in 1 live campaign (Sparkle Dish Multi-buy Season — India) and has 1 pending approval. Use Retirement instead: archiving starts a retirement that each campaign owner confirms, and the asset stays in place until then.',
    );
  });

  it('archives only for the DAM manager and the brand owner', () => {
    expect(libraryActionRefusal('Archive', actorOf('STK-002', [SPARKLE_DISH]), record('AST-001'))).toBeNull();
    expect(libraryActionRefusal('Archive', actorOf('STK-006'), record('AST-001'))).toBeNull();
    for (const id of ['STK-O07', 'STK-O13', 'STK-O15', 'STK-O19', 'STK-O20']) {
      expect(libraryActionRefusal('Archive', actorOf(id), record('AST-010')), id).toBe(ARCHIVE_REFUSAL);
    }
  });

  it('tells each campaign owner to replace the asset', () => {
    const made = requestRetirement({ id: 'AST-001' }, db.campaigns.filter((c) => c.id === 'CMP-001'), {
      reason: 'Manual', detail: 'Replaced', actorId: 'STK-002',
    });
    const notices = retirementNotices({ ...made, id: 'RET-002' }, FESTIVE, (id) => db.campaigns.find((c) => c.id === id)?.name ?? id);
    expect(notices).toEqual([
      expect.objectContaining({
        recipientStakeholderId: CMP_001_OWNER,
        subjectEntity: 'Asset',
        subjectId: 'AST-001',
        message: 'sparkle-dish-festive-kitchen.jpg is being retired; replace it on Sparkle Dish Multi-buy Season — India by Nov 7, 2026.',
      }),
    ]);
  });

  it('does not open a second retirement on an asset already waiting on its owner', async () => {
    expect(retireBlock(record('AST-001'), seededRetirements)).toBe('This asset is already waiting on a campaign owner (RET-001).');
    storeRows(DAM_COLLECTIONS.retirements, seededRetirements);
    await mountLibrary('STK-002', SPARKLE_DISH);
    const archive = within(rowOf(FESTIVE)).getByRole('button', { name: 'Archive' });
    expect(archive).toBeDisabled();
    expect(within(rowOf(FESTIVE)).getByTestId('asset-archive-block')).toHaveTextContent('already waiting on a campaign owner (RET-001)');
  });

  it('as Content Lead, Archive on AST-001 opens the dialog and creates a retirement item', async () => {
    storeRows(DAM_COLLECTIONS.retirements, declined);
    await mountLibrary('STK-002', SPARKLE_DISH);
    fireEvent.click(within(rowOf(FESTIVE)).getByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByTestId('decision-confirm');
    expect(within(dialog).getByText(`Archive ${FESTIVE}?`)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      'It is in use in 1 live campaign (Sparkle Dish Multi-buy Season — India) and has 1 pending approval. Use Retirement instead',
    );

    /* A reason is required. */
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));
    expect(within(dialog).getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements)).toHaveLength(declined.length);

    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Superseded by the new festive master' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() => expect(storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements)).toHaveLength(declined.length + 1));
    const made = storedRows<RetirementRecord>(DAM_COLLECTIONS.retirements)[0];
    expect(made).toMatchObject({
      assetId: 'AST-001',
      reason: 'Manual',
      detail: 'Superseded by the new festive master',
      state: 'Waiting on owner',
      requestedByStakeholderId: 'STK-002',
      confirmations: [expect.objectContaining({ campaignId: 'CMP-001', ownerStakeholderId: CMP_001_OWNER, decision: 'Waiting' })],
    });
    /* The asset stays where it is until the owner confirms, and the owner is told. */
    const stored = storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets).find((a) => a.id === 'AST-001');
    expect(stored?.status ?? 'Approved').toBe('Approved');
    expect(within(rowOf(FESTIVE)).getByText('In Use')).toBeInTheDocument();
    expect(storedRows<Notification>('notifications')).toContainEqual(
      expect.objectContaining({
        recipientStakeholderId: CMP_001_OWNER,
        message: 'sparkle-dish-festive-kitchen.jpg is being retired; replace it on Sparkle Dish Multi-buy Season — India by Nov 7, 2026.',
      }),
    );
  });

  it('as Visual Merchandiser: no Archive on In Use assets', async () => {
    await mountLibrary('STK-O07');
    const inUse = screen.getAllByText('In Use').map((el) => el.closest('tr')).filter((row): row is HTMLTableRowElement => Boolean(row));
    expect(inUse.length).toBeGreaterThan(0);
    for (const row of inUse) expect(within(row).queryByRole('button', { name: 'Archive' })).toBeNull();
  });
});

/* ------------------------------------------------------------------ */
/* ASSET-009                                                           */
/* ------------------------------------------------------------------ */

describe('ASSET-009: assets tied to a live incident or legal matter are on legal hold', () => {
  const incidents = db.crisisIncidents;

  it('holds AST-009 for CRI-002 and LT-2026-006, and nothing else', () => {
    expect(legalHoldOf('AST-009', incidents)).toEqual({
      assetId: 'AST-009', incidentIds: ['CRI-002'], matterIds: ['LT-2026-006'], label: HOLD,
    });
    expect([...heldAssetIdsOf(incidents)]).toEqual(['AST-009']);
    expect(legalHoldOf('AST-005', incidents)).toBeNull();
  });

  it('disables Archive, Mark expired and Retire with the hold, for the brand owners too', () => {
    const headOfBrand = actorOf('STK-006');
    expect(libraryActionRefusal('Archive', headOfBrand, record('AST-009'), HOLD)).toBe(HOLD);
    expect(libraryActionRefusal('Mark expired', headOfBrand, record('AST-009'), HOLD)).toBe(HOLD);
    expect(libraryActionRefusal('Mark in use', headOfBrand, record('AST-009'), HOLD)).toBeNull();
    expect(retireBlock(record('AST-009'), [], HOLD)).toBe(HOLD);
  });

  it('shares a held asset with no other brand, except the incident\'s war room', () => {
    expect(sharedAcrossBrands(record('AST-009'), incidents, 'STK-G08')).toBe(false);
    expect(sharedAcrossBrands(record('AST-009'), incidents, 'STK-003')).toBe(true);
    expect(sharedAcrossBrands(record('AST-020'), incidents, 'STK-G08')).toBe(true);
  });

  it('lets only the Claims Counsel lift the hold, and tells the war room and the brand owners', () => {
    expect(releaseHold('AST-009', incidents, { id: 'STK-006', role: 'Brand Manager' }, 'Cleared', '2026-10-31T09:00:00.000Z'))
      .toEqual({ ok: false, error: HOLD_RELEASE_REFUSAL });
    const lifted = releaseHold('AST-009', incidents, { id: 'STK-003', role: 'Legal/Compliance Reviewer' }, 'Matter settled', '2026-10-31T09:00:00.000Z');
    expect(lifted.ok).toBe(true);
    if (lifted.ok === false) return;
    const after = incidents.map((i) => {
      const patch = lifted.patches.find((p) => p.incidentId === i.id);
      return patch ? { ...i, releasedHolds: patch.releasedHolds } : i;
    });
    expect(legalHoldOf('AST-009', after)).toBeNull();
    const hold = legalHoldOf('AST-009', incidents);
    if (!hold) throw new Error('no hold');
    const notices = holdReleaseNotices({
      hold, filename: LABEL, incidents, brandOwnerIds: ['STK-006'], reason: 'Matter settled', at: '2026-10-31T09:00:00.000Z',
    });
    // WF-006 seats the Campaign Manager (STK-007) in the CRI-002 war room.
    expect(notices.map((n) => n.recipientStakeholderId).sort()).toEqual(['STK-001', 'STK-003', 'STK-004', 'STK-006', 'STK-007', 'STK-008', 'STK-009']);
    expect(notices[0].message).toBe(`Legal hold lifted on ${LABEL} (CRI-002, LT-2026-006): Matter settled`);
  });

  it('as Content Lead: AST-009 is not listed, so there is no Archive on it', async () => {
    await mountLibrary('STK-002');
    expect(screen.queryByRole('link', { name: LABEL })).toBeNull();
  });

  it('as Head of Brand: Archive is disabled with "On legal hold (CRI-002, LT-2026-006)"', async () => {
    await mountLibrary('STK-006', HEARTH_TEA);
    const row = rowOf(LABEL);
    expect(within(row).getByTestId('asset-legal-hold')).toHaveTextContent(HOLD);
    const archive = within(row).getByRole('button', { name: 'Archive' });
    expect(archive).toBeDisabled();
    expect(archive).toHaveAttribute('title', HOLD);
    expect(within(row).getByTestId('asset-archive-block')).toHaveTextContent(`${HOLD}.`);
    expect(within(row).queryByRole('button', { name: 'Lift legal hold' })).toBeNull();
  });

  it('as Claims Counsel: lifting the hold frees Archive for the Head of Brand', async () => {
    await mountLibrary('STK-003', HEARTH_TEA);
    fireEvent.click(within(rowOf(LABEL)).getByRole('button', { name: 'Lift legal hold' }));
    const dialog = await screen.findByTestId('decision-confirm');
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Matter LT-2026-006 settled; label cleared' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lift legal hold on' }));
    await waitFor(() =>
      expect(storedRows<CrisisIncident>('crisisIncidents').find((i) => i.id === 'CRI-002')?.releasedHolds).toEqual([
        expect.objectContaining({ assetId: 'AST-009', releasedByStakeholderId: 'STK-003' }),
      ]),
    );
    expect(storedRows<Notification>('notifications').filter((n) => n.subjectId === 'AST-009').length).toBeGreaterThan(0);

    cleanup();
    await mountLibrary('STK-006', HEARTH_TEA);
    expect(within(rowOf(LABEL)).queryByTestId('asset-legal-hold')).toBeNull();
    expect(within(rowOf(LABEL)).getByRole('button', { name: 'Archive' })).toBeEnabled();
  });
});

/* ------------------------------------------------------------------ */
/* DAM-002                                                             */
/* ------------------------------------------------------------------ */

describe('DAM-002: approve with an open conflict asks for a reason; reviewers see what they approve', () => {
  const market = getBrandMarketSeed(PACK);
  /* AST-021 as the fix list's tester uploaded it: Silk Hair, claim CLM-007, a persona the claim does not cover.
     It runs where Silk Hair is sold (GRD-004), so the persona is its one open conflict. */
  const clm7Markets = market.claims.find((c) => c.id === 'CLM-007')?.markets ?? [];
  const ast21: DamAsset = { ...(record('AST-019') as DamAsset), id: 'AST-021', name: 'silk-hair-persona-test.jpg', personaIds: ['PER-002'], markets: [...clm7Markets] };
  const designer = 'STK-O19';
  const review: AssetReview = {
    ...submitAsset(ast21, assetCheckInput(ast21), { rules: market.rules, claims: market.claims }, designer).review,
    id: 'REV-021',
  };

  it('has the persona conflict on CLM-007', () => {
    expect(review).toMatchObject({ state: 'In review' });
    expect(review.conflicts).toEqual([expect.objectContaining({ kind: 'Persona', message: 'CLM-007 does not apply to PER-002.' })]);
  });

  it('refuses an approval over the conflict with no reason, and keeps the reason with the signature', () => {
    const lead = { id: 'STK-O17', role: 'Creative Lead' as AppRole };
    const refused = decideAssetReview(review, ast21, 'Approved', lead, '');
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error).toMatch(/^Approve with 1 open conflict\? State why\./);
    const signed = decideAssetReview(review, ast21, 'Approved', lead, 'Persona fit confirmed with Legal', '2026-10-31T10:00:00.000Z');
    /* Report R06: a claim conflict waits on Claims Counsel too. */
    expect(signed).toMatchObject({ ok: true, released: false, waitingOn: ['VP of Brand', 'Legal/Compliance Reviewer'] });
    if (signed.ok === false) return;
    expect(signed.patch.signOffs).toEqual([
      { role: 'Creative Lead', stakeholderId: 'STK-O17', on: '2026-10-31T10:00:00.000Z', note: 'Persona fit confirmed with Legal' },
    ]);
    expect(signedLine({ ...review, ...signed.patch }, (id) => person(id).name)).toBe(
      'Signed by Creative Lead, Enterprise Marketing, Oct 31 · waiting on VP of Brand and Claims Counsel',
    );
    /* Sending back needs no conflict reason: it already needs its own note. */
    expect(decideAssetReview(review, ast21, 'Sent back', lead, 'Wrong persona').ok).toBe(true);
  });

  it('decide AST-021 with its conflict: reason required; after the first signature the row names the signer', async () => {
    storeRows(CREATIVE_COLLECTIONS.assets, [ast21, ...register]);
    storeRows(DAM_COLLECTIONS.reviews, [review, ...getDamSeed(PACK).reviews]);
    await mountAs(DamPage, '/dam?tab=approval', 'STK-O17', SILK_HAIR);
    fireEvent.click(await screen.findByRole('button', { name: 'Decide AST-021' }));
    const dialog = await screen.findByRole('dialog');
    const subject = within(dialog).getByTestId('dam-review-subject');
    expect(subject).toHaveTextContent('CLM-007');
    expect(subject).toHaveTextContent('Worldwide, all media');
    expect(subject).toHaveTextContent('India');
    expect(subject).toHaveTextContent('Mar 14, 2028');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    const confirm = await screen.findByTestId('decision-confirm');
    expect(within(confirm).getByText('Approve with 1 open conflict?')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    expect(within(confirm).getByText(/Give a reason/)).toBeInTheDocument();
    expect(storedRows<AssetReview>(DAM_COLLECTIONS.reviews).find((r) => r.id === 'REV-021')?.signOffs).toBeUndefined();

    fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'Persona fit confirmed with Legal' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(storedRows<AssetReview>(DAM_COLLECTIONS.reviews).find((r) => r.id === 'REV-021')?.signOffs).toEqual([
        expect.objectContaining({ stakeholderId: 'STK-O17', note: 'Persona fit confirmed with Legal' }),
      ]),
    );
    expect(await screen.findByText('Signed by Creative Lead, Enterprise Marketing, Oct 31 · waiting on VP of Brand and Claims Counsel')).toBeInTheDocument();
  });
});
