/**
 * ASSET-006, ASSET-005 and ASSET-001 on Meridian.
 *
 * - One asset register: the asset library (/assets) and asset operations (/dam) read
 *   the same records, so an upload on either page gets the one next id and shows on
 *   the other, with the same status.
 * - The library's status follows the approval engine: an asset with an approval still
 *   open on it (legal rework, a renewal) says so and cannot be placed.
 * - "Submit for approval" routes to the brand's approvers on /dam's route, and only the
 *   approver it waits on gets the checklist.
 */

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import {
  checklistBlock, libraryStatusOf, nextAssetId, placementRefusal, registerStatusOf, type RegisterContext,
} from '@/data/enterprise/assetRegister';
import { CREATIVE_COLLECTIONS, getChannelCreativeSeed, type ManagedAsset } from '@/data/enterprise/channelCreative';
import { DAM_COLLECTIONS, assetStage, getDamSeed, submitAsset, assetCheckInput, type AssetReview, type DamAsset } from '@/data/enterprise/dam';
import { getExecutionSeed } from '@/data/enterprise/execution';
import { getBrandMarketSeed } from '@/data/enterprise/brandMarket';
import { OWN_DECISION_REFUSAL } from '@/data/enterprise/orgApproval';
import { getPackDB } from '@/data/seed';
import type { AppRole, Asset } from '@/data/types';
import { activeDemoPackId } from '@/lib/demoPack';
import AssetLibrary from '@/pages/AssetLibrary';
import DamPage from '@/pages/DamPage';
import { installPageStubs, mountPage, storedRows } from './sweep/orgMount';

/* The store picks its key when it loads, so Meridian must be running before any import. */
vi.hoisted(() => vi.stubEnv('VITE_DEMO_PACK', 'cpg'));
vi.setConfig({ testTimeout: 60_000 });

const PACK = 'cpg';
const db = getPackDB(PACK);
const register = getChannelCreativeSeed(PACK).assets;
const reviews = getDamSeed(PACK).reviews;
const people = routablePeople(PACK);
const ctx: RegisterContext = {
  reviews,
  executionApprovals: getExecutionSeed(PACK).approvals,
  approvals: db.approvals,
  people,
};
const card = (id: string) => db.assets.find((a) => a.id === id) as Asset;
const record = (id: string) => register.find((a) => a.id === id) as ManagedAsset;
const statusOf = (id: string) => registerStatusOf(record(id), card(id).status === 'In Use', ctx);
const personOf = (role: string) => people.find((p) => p.role === role) as (typeof people)[number];

const SILK_HAIR = 'BRD-005';
const designer = personOf('Graphic Designer');
const lead = personOf('Creative Lead');
const vp = personOf('VP of Brand');

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

const mountAs = async (Page: typeof AssetLibrary, path: string, role: string, brandId = SILK_HAIR) => {
  localStorage.setItem('marcomm-scope', JSON.stringify({ brandId }));
  mountPage(Page, path, role as AppRole);
};
const mountLibrary = async (role: string, brandId?: string) => {
  await mountAs(AssetLibrary, '/assets', role, brandId);
  await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 3000 });
};
const remountLibrary = async (role: string, brandId?: string) => {
  cleanup();
  await mountLibrary(role, brandId);
};
/* AST-019 runs in the UK, where CLM-007 is not valid since GRD-004, so DAM-002 asks each approver why. */
const confirmOverConflict = async () => {
  /* R52: a claim asset is now seeded inside its claim's markets, so there may be no conflict to confirm. */
  const confirm = screen.queryByTestId('decision-confirm');
  if (!confirm) return;
  fireEvent.change(within(confirm).getByLabelText(/Reason/), { target: { value: 'UK placement is not using the claim line.' } });
  fireEvent.click(within(confirm).getByRole('button', { name: /^Approve/ }));
};
const rowOf = (filename: string): HTMLElement => {
  const row = screen.getByRole('link', { name: filename }).closest('tr');
  if (!row) throw new Error(`no row for ${filename}`);
  return row;
};
const lineOf = (row: HTMLElement) => within(row).queryByTestId('asset-register-line')?.textContent ?? '';
const storedReviews = () => storedRows<AssetReview>(DAM_COLLECTIONS.reviews);
const storedRegister = () => storedRows<DamAsset>(CREATIVE_COLLECTIONS.assets);
/* A register row nobody has written yet is still its seed. */
const registerNow = (id: string) => (storedRegister().find((a) => a.id === id) ?? record(id)).status;

/* ------------------------------------------------------------------ */
/* ASSET-006                                                           */
/* ------------------------------------------------------------------ */

describe('ASSET-006: one asset register on Meridian', () => {
  it('runs on Meridian', () => {
    expect(activeDemoPackId()).toBe(PACK);
    expect(register.map((a) => a.id)).toEqual(db.assets.map((a) => a.id));
  });

  it('gives AST-001, 004, 010, 011 and 018 one status on both pages', () => {
    const both = (id: string) => [assetStage(record(id), reviews), statusOf(id).status];
    expect(both('AST-001')).toEqual(['Approved', 'In Use']);
    expect(both('AST-004')).toEqual(['Ready for approval', 'Cataloged']);
    expect(both('AST-010')).toEqual(['Approved', 'In Use']);
    expect(both('AST-011')).toEqual(['Approved', 'In Use']);
    expect(both('AST-018')).toEqual(['Approved', 'Approved']);
  });

  it('starts the register from the library, so every asset reads as the library seeded it', () => {
    const differ = db.assets
      .filter((a) => libraryStatusOf(assetStage(record(a.id), reviews), a.status === 'In Use') !== a.status)
      .map((a) => a.id);
    /* The one demo state the register keeps on every pack: the second asset is held in
       intake for want of an expiry date. Both pages now show it held. */
    expect(differ).toEqual(['AST-002']);
    expect(statusOf('AST-002')).toMatchObject({ stage: 'Held in intake', status: 'Uploaded' });
    /* The rejected before-and-after was sent back on the register's route, not approved. */
    expect(statusOf('AST-017')).toMatchObject({ stage: 'Sent back', status: 'Rejected' });
    expect(statusOf('AST-007')).toMatchObject({ stage: 'Retired', status: 'Archived' });
  });

  it('takes one id sequence over both collections', () => {
    expect(nextAssetId(db.assets, register)).toBe('AST-021');
    expect(nextAssetId(db.assets, [...register, { id: 'AST-021' }])).toBe('AST-022');
    expect(nextAssetId([...db.assets, { id: 'AST-030' } as Asset], register)).toBe('AST-031');
  });

  it('an upload on /assets is AST-021 in the register and in /dam intake', async () => {
    await mountLibrary('Content Manager');
    fireEvent.click(screen.getAllByRole('button', { name: /Upload asset/ })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: 'g4-silk-one-wash-key-visual.jpg' } });
    /* DAM-005: the asset type is chosen on upload, never defaulted. */
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload asset' }));

    const row = await waitFor(() => rowOf('g4-silk-one-wash-key-visual.jpg'));
    expect(within(row).getByText('AST-021')).toBeInTheDocument();
    expect(within(row).getByText('Uploaded')).toBeInTheDocument();
    expect(lineOf(row)).toContain('Held in intake');
    await waitFor(() => expect(storedRegister().find((a) => a.id === 'AST-021')).toMatchObject({ name: 'g4-silk-one-wash-key-visual.jpg', status: 'Intake' }));

    cleanup();
    await mountAs(DamPage, '/dam?tab=intake', 'Content Manager');
    const intake = await screen.findAllByTestId('dam-intake-row');
    const dam = intake.find((r) => r.getAttribute('data-row-id') === 'AST-021') as HTMLElement;
    expect(dam).toBeDefined();
    expect(within(dam).getByText('Held in intake')).toBeInTheDocument();
  });

  it('an upload on /dam shows on /assets with the same id and status', async () => {
    await mountAs(DamPage, '/dam?tab=intake', 'Graphic Designer');
    fireEvent.click(await screen.findByRole('button', { name: /Upload a master/ }));
    fireEvent.change(screen.getByLabelText('File name'), { target: { value: 'g4-silk-hair-promo-banner.jpg' } });
    /* DAM-005: the asset type is required. */
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getByRole('option', { name: 'Social asset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload to intake' }));
    await waitFor(() => expect(storedRegister().find((a) => a.id === 'AST-021')).toMatchObject({ name: 'g4-silk-hair-promo-banner.jpg' }));
    expect(storedRows<Asset>('assets').find((a) => a.id === 'AST-021')).toMatchObject({ filename: 'g4-silk-hair-promo-banner.jpg', brandId: SILK_HAIR });

    await remountLibrary('Graphic Designer');
    const row = rowOf('g4-silk-hair-promo-banner.jpg');
    expect(within(row).getByText('AST-021')).toBeInTheDocument();
    expect(within(row).getByText('Uploaded')).toBeInTheDocument();
    expect(lineOf(row)).toContain('Held in intake');
  });
});

/* ------------------------------------------------------------------ */
/* ASSET-005                                                           */
/* ------------------------------------------------------------------ */

describe('ASSET-005: the library follows the approval engine', () => {
  it('holds AST-003 for Claims Counsel, overdue since Oct 30', () => {
    const status = statusOf('AST-003');
    expect(status.status).toBe('Approved');
    expect(status.line).toBe('Awaiting Legal · Claims Counsel, Enterprise Legal · overdue since Oct 30');
    expect(status.hold).toBe('Blocked: legal approval pending (EXA-002)');
    expect(placementRefusal(status, card('AST-003'))).toBe('Blocked: legal approval pending (EXA-002)');
  });

  it('says an in-use asset awaiting re-approval is held, and by whom', () => {
    const status = statusOf('AST-010');
    expect(status.status).toBe('In Use');
    expect(status.line).toBe('In use · re-approval pending (Brand Manager, Beauty & Personal Care, due Nov 3)');
    expect(status.hold).toBe('Blocked: brand approval pending (APR-028)');
  });

  it('leaves an approved asset with nothing open on it free to place', () => {
    expect(statusOf('AST-018')).toMatchObject({ status: 'Approved', line: null, hold: null });
    expect(placementRefusal(statusOf('AST-018'), card('AST-018'))).toBeNull();
  });

  it('shows AST-003 with the legal status and a disabled Mark in use, with the reason', async () => {
    /* DAM-008: the Visual Merchandiser now sees store-display pieces only, so the DAM manager reads AST-003. */
    await mountLibrary('Content Manager', 'BRD-002');
    const row = rowOf('glow-pure-serum-30ml-render.png');
    expect(lineOf(row)).toBe('Awaiting Legal · Claims Counsel, Enterprise Legal · overdue since Oct 30');
    const markInUse = within(row).getByRole('button', { name: 'Mark in use' });
    expect(markInUse).toBeDisabled();
    expect(within(row).getByTestId('asset-placement-block')).toHaveTextContent('Blocked: legal approval pending (EXA-002).');
    fireEvent.click(markInUse);
    expect(screen.queryByText(/is now in use/)).toBeNull();
    expect(storedRows<Asset>('assets').find((a) => a.id === 'AST-003')?.status ?? 'Approved').toBe('Approved');
  });

  it('shows the Silk Hair salon film as in use with its re-approval pending', async () => {
    await mountLibrary('Regional Marketing Lead');
    expect(lineOf(rowOf('silk-hair-salon-routine.mp4'))).toBe(
      'In use · re-approval pending (Brand Manager, Beauty & Personal Care, due Nov 3)',
    );
  });
});

/* ------------------------------------------------------------------ */
/* ASSET-001                                                           */
/* ------------------------------------------------------------------ */

describe('ASSET-001: Submit for approval routes to the brand approver', () => {
  const asset19 = 'silk-hair-salao-parceiro-sao-paulo.jpg';
  const AWAITING_BOTH = 'In review · awaiting Brand approval · Creative Lead, Enterprise Marketing, then VP of Brand, Meridian · due Nov 2';

  /* A review of AST-019 as the Graphic Designer would raise it, for the pure checks. */
  const market = getBrandMarketSeed(PACK);
  const submitted = (by: string): AssetReview => ({
    ...submitAsset(record('AST-019'), assetCheckInput(record('AST-019')), { rules: market.rules, claims: market.claims }, by).review,
    id: 'REV-T1',
  });

  it('finds the people the route names on Meridian', () => {
    expect(designer).toMatchObject({ id: 'STK-O19', brandIds: [SILK_HAIR] });
    expect(lead.brandIds).toContain(SILK_HAIR);
    expect(vp.brandIds).toContain(SILK_HAIR);
  });

  it('gives the checklist to the Creative Lead and the VP of Brand only', () => {
    const review = submitted(designer.id);
    expect(review).toMatchObject({ route: 'Full review', state: 'In review' });
    expect(checklistBlock(review, record('AST-019'), { id: lead.id, role: 'Creative Lead' })).toBeNull();
    /* N4: the VP of Brand signs after the Creative Lead, never first. */
    expect(checklistBlock(review, record('AST-019'), { id: vp.id, role: 'VP of Brand' })).toBe('Waiting on Creative Lead.');
    /* The Graphic Designer raised it, so is refused on that ground first. */
    expect(checklistBlock(review, record('AST-019'), { id: designer.id, role: 'Graphic Designer' as AppRole })).toBe(OWN_DECISION_REFUSAL);
    const others = [
      'Multimedia Specialist', 'Visual Merchandiser', 'Regional Marketing Lead', 'Field and Store Team',
      'Finance Analyst', 'Platform Admin', 'Product Marketing Associate', 'Brand Manager',
    ];
    for (const role of others) {
      expect(checklistBlock(review, record('AST-019'), { id: personOf(role).id, role: role as AppRole }), role).toBe(
        'This needs the Creative Lead and the VP of Brand.',
      );
    }
  });

  it('never gives the checklist to whoever submitted it', () => {
    const own = submitted(lead.id);
    expect(checklistBlock(own, record('AST-019'), { id: lead.id, role: 'Creative Lead' })).toBe(OWN_DECISION_REFUSAL);
  });

  it('as Graphic Designer: Submit for approval shows "In review · awaiting … Creative Lead" and no checklist', async () => {
    await mountLibrary('Graphic Designer');
    fireEvent.click(within(rowOf(asset19)).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(lineOf(rowOf(asset19))).toBe(AWAITING_BOTH));
    const row = rowOf(asset19);
    expect(within(row).getByText('Pending approval')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /Review for approval|Approve|Submit for approval/ })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(storedReviews()[0]).toMatchObject({ assetId: 'AST-019', state: 'In review', submittedByStakeholderId: designer.id }));
    expect(registerNow('AST-019')).toBe('Intake');

    /* The Creative Lead sees it in Approvals on /dam, with the decision. */
    cleanup();
    await mountAs(DamPage, '/dam?tab=approval', 'Creative Lead');
    expect(await screen.findByRole('button', { name: 'Decide AST-019' })).toBeInTheDocument();

    /* And in the library, where the checklist is theirs. It signs; the VP of Brand releases. */
    await remountLibrary('Creative Lead');
    expect(lineOf(rowOf(asset19))).toBe(AWAITING_BOTH);
    fireEvent.click(within(rowOf(asset19)).getByRole('button', { name: 'Review for approval' }));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Brand approval checklist')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled();
    for (const box of within(dialog).getAllByRole('checkbox')) fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await confirmOverConflict();
    await waitFor(() => expect(lineOf(rowOf(asset19))).toBe('In review · awaiting Brand approval · VP of Brand, Meridian · due Nov 2'));
    expect(registerNow('AST-019')).toBe('Intake');

    await remountLibrary('VP of Brand');
    fireEvent.click(within(rowOf(asset19)).getByRole('button', { name: 'Review for approval' }));
    dialog = await screen.findByRole('dialog');
    for (const box of within(dialog).getAllByRole('checkbox')) fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await confirmOverConflict();
    await waitFor(() => expect(within(rowOf(asset19)).getByText('Approved')).toBeInTheDocument());
    expect(registerNow('AST-019')).toBe('Approved');
  });

  it('a request for fixes reads Rejected, never Rejected and awaiting approval at once', async () => {
    await mountLibrary('Graphic Designer');
    fireEvent.click(within(rowOf(asset19)).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(lineOf(rowOf(asset19))).toBe(AWAITING_BOTH));

    await remountLibrary('Creative Lead');
    fireEvent.click(within(rowOf(asset19)).getByRole('button', { name: 'Review for approval' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason (required to request fixes)'), { target: { value: 'Logo clear space too small' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request fixes' }));

    await waitFor(() => expect(within(rowOf(asset19)).getByText('Rejected')).toBeInTheDocument());
    const row = rowOf(asset19);
    expect(lineOf(row)).toBe('Fixes requested: Logo clear space too small');
    expect(row.textContent).not.toMatch(/awaiting/i);
    /* ASSET-002 changed this: the Creative Lead approves but does not edit assets, so
       Resubmit is the designer's. The version that was sent back cannot go round again unchanged. */
    expect(within(row).queryByRole('button', { name: 'Resubmit for approval' })).toBeNull();
    await remountLibrary('Graphic Designer');
    const designerRow = rowOf(asset19);
    expect(within(designerRow).getByRole('button', { name: 'Resubmit for approval' })).toBeDisabled();
    expect(within(designerRow).getByTestId('asset-submit-block')).toHaveTextContent('This version was sent back.');
  });

  it('refuses the checklist to a role that cannot approve, however the row is reached', async () => {
    await mountLibrary('Graphic Designer');
    fireEvent.click(within(rowOf(asset19)).getByRole('button', { name: 'Submit for approval' }));
    await waitFor(() => expect(lineOf(rowOf(asset19))).toBe(AWAITING_BOTH));
    for (const role of ['Regional Marketing Lead', 'Field and Store Team', 'Platform Admin', 'Product Marketing Associate']) {
      await remountLibrary(role);
      const row = rowOf(asset19);
      expect(lineOf(row), role).toBe(AWAITING_BOTH);
      expect(within(row).queryByRole('button', { name: /Review for approval|Approve|Request fixes/ }), role).toBeNull();
    }
  });
});
