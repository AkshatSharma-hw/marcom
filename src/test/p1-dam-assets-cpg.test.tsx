/**
 * P1/P2 batch on Meridian: Asset operations (/dam) and the Asset library (/assets).
 *
 * DAM-003 "No claim on this asset" leaves intake, DAM-004 the reviewer texts, DAM-005 the
 * CPG upload form, DAM-006 designers generate variants, DAM-007 the register facts and the
 * retirement texts, DAM-008 the DAM manager's note, DAM-009 submit from the Intake row,
 * ASSET-007 media type from the extension, ASSET-008 the brand check resolves every brand,
 * ASSET-010 tone changes from brand owners reach the CMO.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { TONE_CHANGE_ROLES, canProposeToneChange, mediaTypeOfFilename, toneChanged } from '@/data/enterprise/assetRegister';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { getChannelCreativeSeed, missingAssetMetadata, type ManagedAsset } from '@/data/enterprise/channelCreative';
import {
  ASSET_KINDS, DAM_COLLECTIONS, FULL_REVIEW_TILE_DEFINITION, assetKindsFor, canGenerateVariants, damRoleNote, getDamSeed,
  retirementCandidates, type AssetReview, type AssetVariant,
} from '@/data/enterprise/dam';
import { assetRoute } from '@/data/enterprise/guardrails';
import { DEMO_NOW_ISO, TODAY } from '@/data/selectors/campaignSelectors';
import type { AppRole, Approval, Notification } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import ApprovalsInbox from '@/pages/ApprovalsInbox';
import AssetLibrary from '@/pages/AssetLibrary';
import DamPage from '@/pages/DamPage';
import { rolesInSource } from './sweep/moduleRules';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const register = getChannelCreativeSeed(PACK).assets;
const people = routablePeople(PACK);
const person = (id: string) => people.find((p) => p.id === id) as (typeof people)[number];
const record = (id: string) => register.find((a) => a.id === id) as ManagedAsset & { kind?: string };

const CONTENT_LEAD = 'STK-002';
const CLAIMS_COUNSEL = 'STK-003';
const CMO = 'STK-001';
const BM_BPC = 'STK-G08';
const VISUAL_MERCHANDISER = 'STK-O07';
const GRAPHIC_DESIGNER = 'STK-O19';
const LETTERHEAD = 'meridian-statement-letterhead.pdf';

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const mountAs = (Page: typeof DamPage, path: string, userId: string) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({}));
  localStorage.setItem('marcomm-user', userId);
  mountPage(Page, path, person(userId).role as AppRole);
};
const pick = (label: string, option: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole('combobox', { name: label }), { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: option }));
};
const openTab = async (name: string) => {
  const tab = await screen.findByRole('tab', { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
};

it('runs on Meridian', () => {
  expect(activeDemoPackId()).toBe(PACK);
});

describe('DAM-003: an asset with no claim is not forced to full review', () => {
  it('"No claim on this asset" completes the claim field, and a clean no-claim asset is not blocked from the fast track', () => {
    const base = { markets: ['REG-IN'], channelKinds: ['social'], claimIds: [], usageRights: 'Paid social', expiryDate: '2027-06-30' };
    expect(missingAssetMetadata(base)).toContain('claim ID');
    expect(missingAssetMetadata({ ...base, noClaim: true })).not.toContain('claim ID');
    expect(assetRoute([], []).fastTrackBlocked).toBe(false);
    expect(assetRoute([], ['CLM-003']).fastTrackBlocked).toBe(true);
  });
});

describe('DAM-004 and DAM-008: the notes name the real reviewers and the DAM manager', () => {
  it('the full review tile names Creative Lead, VP of Brand and Claims Counsel', () => {
    expect(FULL_REVIEW_TILE_DEFINITION).toContain(
      'Assets in full review, waiting on Creative Lead and VP of Brand (claims) or Claims Counsel (conflicts only)',
    );
  });

  it('as Claims Counsel and as Content Lead, the role note on /dam says who they are in the flow', async () => {
    mountAs(DamPage, '/dam', CLAIMS_COUNSEL);
    expect(await screen.findByTestId('role-note')).toHaveTextContent(
      'Claims Counsel decides assets with a conflict and no claim, and may co-sign claims.',
    );
    cleanup();
    mountAs(DamPage, '/dam', CONTENT_LEAD);
    expect(await screen.findByTestId('role-note')).toHaveTextContent(
      'Content Lead, Enterprise Marketing is the DAM manager: edits the library, uploads masters and retires assets.',
    );
    expect(damRoleNote('Content Manager')).toBe('Content Manager is the DAM manager: edits the library, uploads masters and retires assets.');
  });
});

describe('DAM-005: the upload form fits CPG assets', () => {
  it('offers point-of-sale types, reads seeded packs and films as Pack shot and Video, and sizes POS templates', () => {
    expect(assetKindsFor('B2C', 'cpg')).toEqual([...ASSET_KINDS.CPG]);
    expect(assetKindsFor('B2C', 'cpg')).toEqual(expect.arrayContaining(['Shelf talker', 'Wobbler', 'POS kit', 'Video']));
    expect(assetKindsFor('B2C', 'default')).toEqual([...ASSET_KINDS.B2C]);
    const tpl = getDamSeed(PACK).templates.find((t) => t.id === 'TPL-003');
    expect(tpl?.sizes.map((s) => s.label)).toEqual(['Shelf talker 100 x 150 mm', 'Wobbler 80 mm round']);
  });

  it('as Graphic Designer on Silk Hair: types include Shelf talker, persona tags by name and only the brand\'s personas', async () => {
    mountAs(DamPage, '/dam?tab=intake', GRAPHIC_DESIGNER);
    fireEvent.click(await screen.findByRole('button', { name: /Upload a master/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Shelf talker' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'White paper' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Shelf talker' }));
    /* PER-001 serves Sparkle Dish and Hearth Tea, never a Silk Hair asset; no "(B2C)" suffixes. */
    expect(within(dialog).queryByRole('checkbox', { name: /Time-pressed household cook/ })).toBeNull();
    expect(within(dialog).queryByText(/\(B2C\)/)).toBeNull();
  });
});

describe('DAM-006: designers generate variants of their brand\'s masters', () => {
  it('gives the Graphic Designer and the Multimedia Specialist the generator', () => {
    expect(canGenerateVariants('Graphic Designer' as AppRole)).toBe(true);
    expect(canGenerateVariants('Multimedia Specialist' as AppRole)).toBe(true);
    expect(canGenerateVariants('Visual Merchandiser' as AppRole)).toBe(false);
  });

  it('as Graphic Designer, Generate variants on a Silk Hair master produces the set; no other brand\'s master is offered', async () => {
    mountAs(DamPage, '/dam?tab=variants', GRAPHIC_DESIGNER);
    await screen.findByText('Generate variants from a master');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Master asset' }), { key: 'ArrowDown' });
    const masters = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    expect(masters.some((m) => m.startsWith('AST-011 '))).toBe(true);
    expect(masters.every((m) => /^AST-01[019] /.test(m))).toBe(true);
    fireEvent.click(screen.getByRole('option', { name: /^AST-011 / }));
    pick('Template', 'Corporate social set');
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Salon shine' } });
    fireEvent.change(screen.getByLabelText('Supporting line'), { target: { value: 'Short line.' } });
    fireEvent.change(screen.getByLabelText('Call to action'), { target: { value: 'Go' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate variants' }));
    await waitFor(() => {
      const made = storedRows<AssetVariant>(DAM_COLLECTIONS.variants).filter((v) => v.texts.headline === 'Salon shine');
      expect(made).toHaveLength(3);
    });
  });
});

describe('DAM-007: the register\'s facts and the retirement texts', () => {
  it('shares only the corporate letterhead; packs on social and retail media; the salon film\'s talent release', () => {
    expect(register.filter((a) => a.shared).map((a) => a.id)).toEqual(['AST-009', 'AST-020']);
    expect(record('AST-018').shared).toBe(false);
    expect(record('AST-002')).toMatchObject({ kind: 'Pack shot', channelKinds: ['social', 'retail-media'] });
    expect(record('AST-010')).toMatchObject({
      channelKinds: ['social'],
      usageRights: 'Paid social and salon screens, India, until Dec 15, 2026 (talent release)',
    });
    expect(record('AST-011').channelKinds).toEqual(['social', 'retail-media']);
  });

  it('a claim not yet past its date reads "Claim … expires …", never "expired on" a future day', () => {
    const claims = getBrandMarketSeed(PACK).claims;
    const clm7 = claims.find((c) => c.id === 'CLM-007');
    expect(clm7?.expiresOn).toBe('2027-06-18');
    /* The Retirement tab's simulated clock, moved past the claim's date. */
    const found = retirementCandidates(register, { claims, campaignsOf: () => [], records: [] }, '2027-07-01')
      .filter((c) => c.reason === 'Claim expired' && c.detail.includes('CLM-007'));
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) expect(c.detail).toBe('Claim CLM-007 expires Jun 18, 2027.');
    /* A claim already past its date on the demo clock still reads "expired on". */
    const lapsed = claims.map((c) => (c.id === 'CLM-007' ? { ...c, expiresOn: '2026-01-15' } : c));
    const old = retirementCandidates(register, { claims: lapsed, campaignsOf: () => [], records: [] }, TODAY)
      .find((c) => c.detail.includes('CLM-007'));
    expect(old?.detail).toBe('CLM-007 expired on Jan 15, 2026.');
  });
});

describe('DAM-009: Submit for approval on the Intake row', () => {
  it('a ready asset shows "Submit for approval" on its row; pressing it routes it to full review', async () => {
    mountAs(DamPage, '/dam?tab=intake', GRAPHIC_DESIGNER);
    const rows = await screen.findAllByTestId('dam-intake-row');
    const ready = rows.find((r) => within(r).queryByText('Ready for approval'));
    expect(ready, 'a Silk Hair asset ready for approval').toBeDefined();
    const id = (ready as HTMLElement).getAttribute('data-row-id') as string;
    fireEvent.click(within(ready as HTMLElement).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() =>
      expect(storedRows<AssetReview>(DAM_COLLECTIONS.reviews).find((r) => r.assetId === id)).toMatchObject({ state: 'In review' }),
    );
    /* Rows not yet ready offer no submit. */
    for (const r of rows.filter((x) => !within(x).queryByText('Ready for approval'))) {
      expect(within(r).queryByRole('button', { name: 'Submit for approval' })).toBeNull();
    }
  });
});

describe('ASSET-007: the media type follows the file extension', () => {
  it('reads .mp4 as video and .pdf as document', () => {
    expect(mediaTypeOfFilename('silk-hair-promo-teaser.mp4')).toBe('video');
    expect(mediaTypeOfFilename(LETTERHEAD)).toBe('document');
    expect(mediaTypeOfFilename('no-extension')).toBeUndefined();
  });

  it('on /assets, typing an .mp4 file name sets Media type to video', async () => {
    mountAs(AssetLibrary, '/assets', CONTENT_LEAD);
    await screen.findByRole('heading', { name: 'Asset library' });
    fireEvent.click(screen.getAllByRole('button', { name: /Upload asset/ })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: 'silk-hair-promo-teaser.mp4' } });
    expect(within(dialog).getAllByRole('combobox').some((c) => c.textContent?.trim() === 'video')).toBe(true);
  });
});

describe('ASSET-008: the brand check resolves every brand', () => {
  it('as Content Lead, Run brand check on the Hearth Tea letterhead returns results, not the missing-brand error', async () => {
    mountAs(AssetLibrary, '/assets', CONTENT_LEAD);
    await screen.findByRole('heading', { name: 'Asset library' });
    const row = screen.getByRole('link', { name: LETTERHEAD }).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Run brand check' }));
    await waitFor(() => expect(within(row).queryByText(/running/)).toBeNull(), { timeout: 10_000 });
    expect(within(row).queryByText(/No Brand record/)).toBeNull();
    expect(within(row).queryByText(/failed/)).toBeNull();
  });
});

describe('ASSET-010: tone changes come from brand owners and reach the CMO', () => {
  it('the rule: the brand\'s Brand Manager, the VP of Brand and the CMO; a change must differ', () => {
    expect(canProposeToneChange({ role: 'Brand Manager', brandIds: ['BRD-005'] }, 'BRD-005')).toBe(true);
    expect(canProposeToneChange({ role: 'Brand Manager', brandIds: ['BRD-005'] }, 'BRD-001')).toBe(false);
    expect(canProposeToneChange({ role: 'VP of Brand' as AppRole, brandIds: [] }, 'BRD-001')).toBe(true);
    for (const role of ['Visual Merchandiser', 'POS Material Designer', 'Graphic Designer', 'Multimedia Specialist', 'Platform Admin', 'Product Marketing Associate']) {
      expect(canProposeToneChange({ role: role as AppRole, brandIds: ['BRD-005'] }, 'BRD-005'), role).toBe(false);
    }
    expect(toneChanged('Warm and expert.', 'Warm and expert.')).toBe(false);
    expect(toneChanged('Warm and expert.', 'Warm, expert and salon-led.')).toBe(true);
  });

  it('as Visual Merchandiser, Brand center has no "Edit guidelines"', async () => {
    mountAs(AssetLibrary, '/assets', VISUAL_MERCHANDISER);
    await openTab('Brand center');
    await screen.findAllByText(/Silk Hair/);
    expect(screen.queryByRole('button', { name: /Edit guidelines/ })).toBeNull();
  });

  it('as Brand Manager, a tone change appears on the CMO\'s Approvals page and bell', async () => {
    mountAs(AssetLibrary, '/assets', BM_BPC);
    await openTab('Brand center');
    const edits = await screen.findAllByRole('button', { name: /Edit guidelines/ });
    expect(edits).toHaveLength(1);
    fireEvent.click(edits[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Edit guidelines — Silk Hair/)).toBeInTheDocument();
    const submit = within(dialog).getByRole('button', { name: 'Submit for approval' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Tone'), { target: { value: 'Salon-led, warm and exact.' } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    const approval = await waitFor(() => {
      const found = storedRows<Approval>('approvals').find((a) => a.subjectEntity === 'Brand' && a.subjectId === 'BRD-005');
      expect(found).toBeDefined();
      return found as Approval;
    });
    expect(approval).toMatchObject({ approverStakeholderId: CMO, requestedByStakeholderId: BM_BPC, createdAt: DEMO_NOW_ISO });
    const notice = storedRows<Notification>('notifications').find((n) => n.subjectId === approval.id);
    expect(notice).toMatchObject({ recipientStakeholderId: CMO, subjectEntity: 'Approval' });
    expect(notice?.message).toMatch(/^Brand Manager, Beauty & Personal Care proposed a tone change for Silk Hair; your decision is due /);
    cleanup();

    mountAs(ApprovalsInbox, '/approvals', CMO);
    expect((await screen.findAllByText('Brand tone change: Silk Hair')).length).toBeGreaterThan(0);
  });

  it('the page\'s list, which the access sweep reads, is the rule\'s list', () => {
    expect([...rolesInSource('pages/AssetLibrary.tsx', 'GUIDELINE_EDIT_ROLES')].sort()).toEqual([...TONE_CHANGE_ROLES].sort());
  });
});
