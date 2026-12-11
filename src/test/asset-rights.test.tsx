/**
 * ASSET-004: expired usage rights block approval and use.
 *
 * The rules are proved on Meridian's own clock (cpg, Oct 31, 2026). The page is
 * mounted on the default pack, where Jan 1, 2020 is just as far in the past, and
 * the check from the fix list is walked through the real upload dialog: an upload
 * with that expiry lands as Expired, with no Approve and no Mark in use.
 */

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { routablePeople } from '@/data/enterprise/access';
import { CREATIVE_COLLECTIONS, registerRecordOfLibraryAsset } from '@/data/enterprise/channelCreative';
import { DAM_COLLECTIONS } from '@/data/enterprise/dam';
import { getPackDB, getSeedDB } from '@/data/seed';
import type { AppRole, Asset } from '@/data/types';
import {
  RIGHTS_VALID_RULE_ID,
  approvalBlock,
  assetMoveBlock,
  placementBlock,
  rightsExpiredReason,
  rightsValidFinding,
  statusOnUpload,
  withRightsCheck,
} from '@/lib/assetRights';
import { packClock } from '@/lib/demoClock';
import AssetLibrary from '@/pages/AssetLibrary';
import { installPageStubs, mountPage, storeRows, storedRows } from './sweep/orgMount';

const MERIDIAN_TODAY = packClock('cpg');
const EXPIRED_MESSAGE = 'Rights expiry Jan 1, 2020 is in the past: the asset cannot be used';

describe('ASSET-004 rules on the Meridian clock', () => {
  it('runs Meridian on Oct 31, 2026', () => {
    expect(MERIDIAN_TODAY).toBe('2026-10-31');
  });

  it('saves an upload with a past rights expiry as Expired, and says why', () => {
    expect(statusOnUpload('2020-01-01', MERIDIAN_TODAY)).toBe('Expired');
    expect(rightsExpiredReason({ rightsExpiry: '2020-01-01' }, MERIDIAN_TODAY)).toBe(EXPIRED_MESSAGE);
  });

  it('keeps an upload in date, or with no expiry, on the normal path', () => {
    expect(statusOnUpload('2026-10-31', MERIDIAN_TODAY)).toBe('Uploaded');
    expect(statusOnUpload('2027-06-30', MERIDIAN_TODAY)).toBe('Uploaded');
    expect(statusOnUpload(undefined, MERIDIAN_TODAY)).toBe('Uploaded');
  });

  it('refuses approval and placement once rights have lapsed', () => {
    const lapsed = { rightsExpiry: '2020-01-01' };
    expect(approvalBlock(lapsed, MERIDIAN_TODAY)).toBe(EXPIRED_MESSAGE);
    expect(placementBlock(lapsed, MERIDIAN_TODAY)).toBe(EXPIRED_MESSAGE);
    expect(assetMoveBlock(lapsed, 'Approved', MERIDIAN_TODAY)).toBe(EXPIRED_MESSAGE);
    expect(assetMoveBlock(lapsed, 'In Use', MERIDIAN_TODAY)).toBe(EXPIRED_MESSAGE);
  });

  it('still lets a lapsed asset be taken out of circulation', () => {
    const lapsed = { rightsExpiry: '2020-01-01' };
    for (const to of ['Expired', 'Archived', 'Rejected', 'Cataloged'] as const) {
      expect(assetMoveBlock(lapsed, to, MERIDIAN_TODAY)).toBeNull();
    }
  });

  it('allows approval and placement while rights hold', () => {
    expect(approvalBlock({ rightsExpiry: '2026-10-31' }, MERIDIAN_TODAY)).toBeNull();
    expect(placementBlock({ rightsExpiry: '2027-01-01' }, MERIDIAN_TODAY)).toBeNull();
    expect(placementBlock({}, MERIDIAN_TODAY)).toBeNull();
  });

  it('blocks the "Rights valid" brand check when expiry is before Oct 31, 2026', () => {
    const blocked = rightsValidFinding({ rightsExpiry: '2026-10-30' }, MERIDIAN_TODAY);
    expect(blocked.ruleId).toBe(RIGHTS_VALID_RULE_ID);
    expect(blocked.severity).toBe('block');
    expect(blocked.message).toMatch(/^Rights valid: /);
    expect(rightsValidFinding({ rightsExpiry: '2026-10-31' }, MERIDIAN_TODAY).severity).toBe('pass');
    expect(rightsValidFinding({}, MERIDIAN_TODAY).severity).toBe('pass');
  });

  it('turns an all-pass guardrail run into a block when rights have lapsed', () => {
    const pass = { ruleId: 'tone', severity: 'pass' as const, message: 'ok', confidence: 1 };
    const lapsed = withRightsCheck([pass, pass, pass, pass, pass], { rightsExpiry: '2020-01-01' }, MERIDIAN_TODAY);
    expect(lapsed.overallSeverity).toBe('block');
    expect(lapsed.findings).toHaveLength(6);
    expect(lapsed.findings.filter((f) => f.severity === 'block')).toHaveLength(1);
    const inDate = withRightsCheck([pass], { rightsExpiry: '2027-01-01' }, MERIDIAN_TODAY);
    expect(inDate.overallSeverity).toBe('pass');
  });

  it('refuses to approve or place any Meridian seed asset whose rights have lapsed', () => {
    const assets = getPackDB('cpg').assets;
    const lapsed = assets.filter((a) => a.rightsExpiry && a.rightsExpiry < MERIDIAN_TODAY);
    expect(lapsed.length).toBeGreaterThan(0);
    for (const a of lapsed) {
      expect(approvalBlock(a, MERIDIAN_TODAY)).not.toBeNull();
      expect(placementBlock(a, MERIDIAN_TODAY)).not.toBeNull();
    }
    for (const a of assets.filter((x) => !x.rightsExpiry || x.rightsExpiry >= MERIDIAN_TODAY)) {
      expect(placementBlock(a, MERIDIAN_TODAY)).toBeNull();
    }
  });
});

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

/* ASSET-002 changed this: the Platform Admin reads the library only (XC-020), so the
   lifecycle and brand-check buttons are walked as the DAM manager (Content Manager), on
   a brand that person holds. */
const ROLE = 'Content Manager';
const brandId = getSeedDB().brands[1].id;

function asset(id: string, patch: Partial<Asset>): Asset {
  return {
    id,
    filename: `${id.toLowerCase()}.png`,
    mediaType: 'image',
    brandId,
    status: 'Cataloged',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  } as Asset;
}

async function mountLibrary(rows: readonly Asset[], role: AppRole = ROLE, scopeBrandId: string = brandId) {
  localStorage.setItem('marcomm-scope', JSON.stringify({ brandId: scopeBrandId }));
  storeRows('assets', rows);
  mountPage(AssetLibrary, '/assets', role);
  await screen.findByRole('heading', { name: 'Asset library' }, { timeout: 2000 });
}

const rowOf = (filename: string): HTMLElement => {
  const link = screen.getByRole('link', { name: filename });
  const row = link.closest('tr');
  if (!row) throw new Error(`no row for ${filename}`);
  return row;
};

beforeAll(() => installPageStubs());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('ASSET-004 in the asset library', () => {
  it('uploads an asset with rights expiry Jan 1, 2020 as Expired, with no Approve or Mark in use', async () => {
    await mountLibrary([]);
    fireEvent.click(screen.getAllByRole('button', { name: /Upload asset/ })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Filename'), { target: { value: 'lapsed-hero.png' } });
    fireEvent.change(within(dialog).getByLabelText('Rights expiry (optional)'), { target: { value: '2020-01-01' } });
    /* DAM-005: the asset type is chosen on upload, never defaulted. */
    fireEvent.keyDown(within(dialog).getByRole('combobox', { name: 'Asset type' }), { key: 'ArrowDown' });
    fireEvent.click(screen.getAllByRole('option')[0]);
    expect(within(dialog).getByText(`${EXPIRED_MESSAGE}. It will be saved as Expired.`)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Upload asset' }));

    await waitFor(() => expect(screen.getByRole('link', { name: 'lapsed-hero.png' })).toBeInTheDocument());
    const stored = storedRows<Asset>('assets').find((a) => a.filename === 'lapsed-hero.png');
    expect(stored?.status).toBe('Expired');

    const row = rowOf('lapsed-hero.png');
    expect(within(row).getByText('Expired')).toBeInTheDocument();
    for (const name of [/Approve/, /Submit for approval/, /Mark in use/, /Catalog/, /Mark expired/]) {
      expect(within(row).queryByRole('button', { name })).toBeNull();
    }
  });

  /* ASSET-006 changed this one. The library used to keep its own status, so an
     approved asset past its rights expiry stayed "Approved" with Mark in use
     disabled and Mark expired offered. The status is now the shared register's,
     and the register counts an asset past its expiry as expired (as /dam always
     did), so the row says Expired and offers no placement at all. */
  it('reads an approved asset whose rights lapsed as Expired, with no Mark in use', async () => {
    await mountLibrary([asset('AST-T1', { status: 'Approved', rightsExpiry: '2020-01-01' })]);
    const row = rowOf('ast-t1.png');
    expect(within(row).getByText('Expired')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Mark in use' })).toBeNull();
    expect(within(row).queryByRole('button', { name: 'Archive' })).toBeNull();
  });

  it('keeps Mark in use open for an approved asset in date', async () => {
    await mountLibrary([asset('AST-T2', { status: 'Approved', rightsExpiry: '2099-01-01' })]);
    expect(within(rowOf('ast-t2.png')).getByRole('button', { name: 'Mark in use' })).toBeEnabled();
  });

  /* ASSET-001 changed this one: "Submit for approval" no longer opens the checklist
     for whoever pressed it. The checklist is the assigned approver's, on an asset in
     review, so the lapsed asset here is one whose rights ran out while in review. */
  it('disables checklist Approve on a lapsed asset even with every box ticked, and says why', async () => {
    /* The Creative Lead holds only some brands, so the asset is one of theirs. */
    const leadBrand = routablePeople().find((p) => p.role === 'Creative Lead')?.brandIds[0] ?? brandId;
    const card = asset('AST-T3', { status: 'Cataloged', rightsExpiry: '2020-01-01', brandId: leadBrand });
    const record = {
      ...registerRecordOfLibraryAsset(card),
      expiryDate: '2020-01-01',
      status: 'Intake' as const,
    };
    storeRows(CREATIVE_COLLECTIONS.assets, [record]);
    storeRows(DAM_COLLECTIONS.reviews, [{
      id: 'REV-T3', assetId: 'AST-T3', version: record.version, route: 'Full review', reason: 'A claim needs review.',
      conflicts: [], state: 'In review', submittedOn: '2019-12-01T09:00:00Z', submittedByStakeholderId: 'STK-NOBODY',
      decidedOn: '', decidedByStakeholderId: '', note: '',
    }]);
    await mountLibrary([card], 'Creative Lead' as AppRole, leadBrand);
    fireEvent.click(within(rowOf('ast-t3.png')).getByRole('button', { name: 'Review for approval' }));
    const dialog = await screen.findByRole('dialog');
    for (const box of within(dialog).getAllByRole('checkbox')) fireEvent.click(box);
    expect(within(dialog).getByTestId('asset-approve-block')).toHaveTextContent(EXPIRED_MESSAGE);
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('adds a blocking "Rights valid" check to Run brand check on a lapsed asset', async () => {
    await mountLibrary([asset('AST-T4', { status: 'Expired', rightsExpiry: '2020-01-01' })]);
    const row = rowOf('ast-t4.png');
    await act(async () => {
      fireEvent.click(within(row).getByRole('button', { name: /Run brand check/ }));
    });
    await waitFor(() => expect(within(row).getByText('Blocked by policy')).toBeInTheDocument());
    expect(within(row).queryByText('All checks passed')).toBeNull();
    expect(within(row).getByText(/^[1-9]\d* block ·/)).toBeInTheDocument();
  });
});
